/**
 * Tests of a start of the app while a copy of it runs, with the app's
 * own entry point (`app/staking/server/index.ts`) run as a program of
 * its own: it ends by itself, says so in its window and in the main log,
 * and takes nothing from the logs of the copy that runs.
 *
 * The copy that runs is a stand-in: a server of the test's that names
 * the app, and a record of it. Every start here also has a setting that
 * is wrong. So one that wrongly went on would stop at that setting:
 * nothing is served, and no request leaves the computer. The files are
 * in a folder of the test's own.
 *
 * How a copy is found, and what becomes of two starts at one moment, is
 * tested in `one-copy.test.ts`.
 *
 * @module
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, test } from "node:test";
import { APP_NAME } from "../lib/app-name.ts";
import type { ServerSettings } from "../lib/config/settings.ts";
import { json } from "../lib/http/respond.ts";
import {
  RUN_RECORD_FILE,
  runRecordFile,
  type RunRecordFile,
} from "../lib/storage/run-record.ts";
import { textAt } from "./helpers/base-disk.ts";
import {
  runProgramBeside,
  shownBy,
  withoutTimes,
  type ScriptRun,
} from "./helpers/base-run-script.ts";
import { withServer } from "./helpers/http-listening.ts";
import { tempFolder, type TempFolder } from "./helpers/scripts-temp-folder.ts";

/** The app's entry point. */
const SERVER = "app/staking/server/index.ts";

/** When the copy that runs began. */
const SINCE = "2026-12-26T08:00:00.000Z";

/**
 * The process of the copy that runs. No system gives a process so high a
 * number, so none here has it once that copy is gone.
 */
const PID = 2 ** 22 + 1;

/** What stops a start that finds no copy running. */
const WRONG_SETTING = /ERROR config rpc\.json: "failover\.ratePercentage"/;

/**
 * Runs a test's work in a folder with a wrong setting, and the logs of a
 * copy that runs.
 *
 * @param use - The work.
 */
async function withLogs(
  use: (folder: TempFolder) => Promise<void>,
): Promise<void> {
  const folder = await tempFolder("server-one-copy");
  try {
    await folder.write(
      "overrides/rpc.json",
      JSON.stringify({ failover: { ratePercentage: 900 } }),
    );
    await folder.write("logs/app.log", "of the copy that runs\n");
    await folder.write("logs/error.log", "an error of that copy\n");
    await use(folder);
  } finally {
    await folder.dispose();
  }
}

/**
 * The record of the copy that runs.
 *
 * @param folder - The test's folder.
 * @returns Its file, in the folder that every start here is given.
 */
function recordIn(folder: TempFolder): RunRecordFile {
  return runRecordFile(join(folder.path, "data", RUN_RECORD_FILE));
}

/**
 * Starts the app.
 *
 * @param folder - The test's folder.
 * @param more - Any further options.
 * @returns What it wrote.
 */
async function start(
  folder: TempFolder,
  ...more: ReadonlyArray<string>
): Promise<ScriptRun> {
  return runProgramBeside(SERVER, [
    "--overrides",
    join(folder.path, "overrides"),
    "--data",
    join(folder.path, "data"),
    "--log-file",
    join(folder.path, "logs", "app.log"),
    ...more,
  ]);
}

/**
 * Serves what a copy of the app answers, and records it.
 *
 * @param folder - The test's folder.
 * @param use - The work, given where that copy listens.
 */
async function withCopy(
  folder: TempFolder,
  use: (listen: ServerSettings) => Promise<void>,
): Promise<void> {
  await withServer(
    () => async () => json(200, { name: APP_NAME }),
    async ({ listen }) => {
      recordIn(folder).create({ pid: PID, ...listen, since: SINCE });
      await use(listen);
    },
  );
}

describe("a start of the app while a copy of it runs", () => {
  test("ends by itself, and says why in its window and in the main log, also with another port", async () => {
    await withLogs(async (folder) => {
      await withCopy(folder, async ({ port }) => {
        let log = "of the copy that runs\n";
        for (const more of [[], ["--port", "5050"]]) {
          const run = await start(folder, ...more);
          const shown = shownBy(run);
          assert.equal(run.status, 0, shown);
          const address = `http://127.0.0.1:${port}`;
          assert.ok(
            shown.includes(
              `\n<time> [staking] ${APP_NAME} runs already, at ${address}, ` +
                `as process ${PID} since <time>. One copy runs at a time, so ` +
                "this start, process ",
            ),
            shown,
          );
          assert.ok(
            shown.endsWith(
              ", ends here.\n" +
                `<time> [staking] open ${address} in your browser to see the ` +
                "app\n",
            ),
            shown,
          );
          log += shown;
          assert.equal(
            withoutTimes(await textAt(join(folder.path, "logs", "app.log"))),
            log,
          );
        }
      });
    });
  });

  test("takes nothing from that copy: its logs and its record stay, whatever the start was asked for", async () => {
    await withLogs(async (folder) => {
      await withCopy(folder, async () => {
        const before = recordIn(folder).read();
        const run = await start(folder, "--delete-pre-existing-log-file");
        assert.equal(run.status, 0);
        const log = await textAt(join(folder.path, "logs", "app.log"));
        assert.ok(log.startsWith("of the copy that runs\n"));
        assert.equal(
          await textAt(join(folder.path, "logs", "error.log")),
          "an error of that copy\n",
        );
        assert.deepEqual(recordIn(folder).read(), before);
      });
    });
  });
});

describe("a start of the app after a copy was killed", () => {
  test("goes on, whatever record that copy left", async () => {
    await withLogs(async (folder) => {
      /*- The server is gone once its work is over. */
      await withCopy(folder, async () => undefined);
      const run = await start(folder);
      assert.equal(run.status, 1);
      assert.match(shownBy(run), WRONG_SETTING);
      assert.doesNotMatch(shownBy(run), /runs already/);
    });
  });
});
