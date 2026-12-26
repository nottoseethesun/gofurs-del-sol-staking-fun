/**
 * Tests of the logs of the app itself (`app/staking/server/index.ts`),
 * run as a program of its own: what a start writes first, and a start
 * that fails, whose reason is in the window and in both files.
 *
 * Every start here fails at its settings. So nothing is served, and no
 * request leaves the computer. The files are in a folder of the test's
 * own, never in the project's `logs/`.
 *
 * @module
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, test } from "node:test";
import manifest from "../package.json" with { type: "json" };
import { APP_NAME } from "../lib/app-name.ts";
import { namesIn, textAt } from "./helpers/base-disk.ts";
import {
  runProgram,
  shownBy,
  withoutTimes,
  type ScriptRun,
} from "./helpers/base-run-script.ts";
import { tempFolder, type TempFolder } from "./helpers/scripts-temp-folder.ts";

/** The app's entry point. */
const SERVER = "app/staking/server/index.ts";

/** What stops every start here: a setting that breaks its schema. */
const REASON =
  '<time> [staking] ERROR config rpc.json: "failover.ratePercentage" must ' +
  "be a whole number from 1 to 100\n";

/**
 * Runs a test's work in a folder that holds a wrong setting.
 *
 * @param use - The work.
 */
async function withWrongSetting(
  use: (folder: TempFolder) => Promise<void>,
): Promise<void> {
  const folder = await tempFolder("server-logs");
  try {
    await folder.write(
      "overrides/rpc.json",
      JSON.stringify({ failover: { ratePercentage: 900 } }),
    );
    await use(folder);
  } finally {
    await folder.dispose();
  }
}

/**
 * Starts the app, which stops at its wrong setting.
 *
 * @param folder - The test's folder.
 * @param more - Any further options.
 * @returns What it wrote.
 */
function start(folder: TempFolder, ...more: Array<string>): ScriptRun {
  return runProgram(SERVER, [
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
 * Reads one of the logs.
 *
 * @param folder - The test's folder.
 * @param name - The log's name.
 * @returns Its text, with `<time>` for each time.
 */
async function logOf(folder: TempFolder, name: string): Promise<string> {
  return withoutTimes(await textAt(join(folder.path, "logs", name)));
}

describe("the app's start", () => {
  test("says first what starts and where its logs are, then why it stops", async () => {
    await withWrongSetting(async (folder) => {
      const run = start(folder);
      assert.equal(run.status, 1);
      const shown = shownBy(run);
      const [first = "", ...rest] = shown.split("\n");
      assert.ok(
        first.startsWith(
          `<time> [staking] ${APP_NAME} ${manifest.version} starts: Node ` +
            `${process.version}, `,
        ),
        first,
      );
      assert.match(first, /, process \d+$/);
      assert.equal(
        rest.join("\n"),
        `<time> [staking] log= ${join(folder.path, "logs", "app.log")}\n` +
          "<time> [staking] error log= " +
          `${join(folder.path, "logs", "error.log")}\n${REASON}`,
      );
      assert.equal(await logOf(folder, "app.log"), shown);
      assert.equal(await logOf(folder, "error.log"), `\n\n\n\n${REASON}`);
    });
  });

  test("that failed leaves the errors before it in place, and the log grows", async () => {
    await withWrongSetting(async (folder) => {
      start(folder);
      start(folder);
      assert.equal(
        await logOf(folder, "error.log"),
        `\n\n\n\n${REASON}`.repeat(2),
      );
      const log = await logOf(folder, "app.log");
      assert.equal(log.split(REASON).length - 1, 2);
    });
  });

  test("that failed deletes no earlier log, also with --delete-pre-existing-log-file", async () => {
    await withWrongSetting(async (folder) => {
      await folder.write("logs/app.log", "from an earlier run\n");
      const run = start(folder, "--delete-pre-existing-log-file");
      assert.equal(run.status, 1);
      assert.equal(
        await logOf(folder, "app.log"),
        `from an earlier run\n${shownBy(run)}`,
      );
    });
  });

  test("refuses a log file named like the error log, and makes neither", async () => {
    await withWrongSetting(async (folder) => {
      const run = start(
        folder,
        "--log-file",
        join(folder.path, "logs", "error.log"),
      );
      assert.equal(run.status, 1);
      assert.equal(
        shownBy(run),
        "<time> [staking] ERROR The app keeps its errors in a file named " +
          "error.log. Give --log-file another name.\n",
      );
      assert.deepEqual(await namesIn(folder.path), ["overrides"]);
    });
  });

  test("says in the window alone that the logs' own settings are wrong", async () => {
    await withWrongSetting(async (folder) => {
      await folder.write("overrides/logging.json", '{ "maxMegabytes": 0 }');
      const run = start(folder);
      assert.equal(run.status, 1);
      assert.equal(
        shownBy(run),
        '<time> [staking] ERROR config logging.json: "maxMegabytes" must be ' +
          "a whole number from 1 to 1024\n",
      );
      assert.deepEqual(await namesIn(folder.path), ["overrides"]);
    });
  });
});
