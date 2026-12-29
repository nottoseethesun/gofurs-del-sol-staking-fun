/**
 * Tests of the command that builds the app and then starts it
 * (`scripts/build-and-start/`): which program each option goes to, what
 * stops the command, and what it says then. The watch that runs beside the
 * app is tested in `start-watched.test.ts` and `build-watch.test.ts`.
 *
 * The first tests give the command steps that only record their calls.
 * The last ones run its entry point as a program of its own. Each of
 * those stops before anything is built: at a copy of the app that runs,
 * which is a stand-in here, or at a setting that is wrong.
 *
 * @module
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, test } from "node:test";
import type { Option } from "commander";
import { startOptions } from "../app/staking/server/cli.ts";
import { APP_NAME } from "../lib/app-name.ts";
import { json } from "../lib/http/respond.ts";
import type { RunningCopy } from "../lib/launcher/one-copy.ts";
import { RUN_RECORD_FILE, runRecordFile } from "../lib/storage/run-record.ts";
import { UserError } from "../lib/user-error.ts";
import {
  NotStartedError,
  buildCommand,
} from "../scripts/build-and-start/cli.ts";
import { buildOptions } from "../scripts/build-page/cli.ts";
import {
  runProgramBeside,
  shownBy,
  type ScriptRun,
} from "./helpers/base-run-script.ts";
import { withTempFolder } from "./helpers/base-temp-folder.ts";
import { withServer } from "./helpers/http-listening.ts";
import { RUNS } from "./helpers/launcher-place.ts";
import {
  onOneLine,
  runCommand,
  type CommandRun,
} from "./helpers/scripts-command.ts";
import { tempFolder } from "./helpers/scripts-temp-folder.ts";

/** The command's entry point. */
const ENTRY = "scripts/build-and-start/index.ts";

/** A copy of the app that runs. */
const COPY: RunningCopy = { address: "http://127.0.0.1:5050", record: RUNS };

/** What one run of the command did. */
interface Ran {
  /** Each step, in order, with what it was given. */
  readonly steps: ReadonlyArray<readonly [string, unknown]>;
  /** The folder of overrides that each watch over the page goes by. */
  readonly watched: ReadonlyArray<string | null>;
  /** What the command wrote, and the exit it asked for. */
  readonly run: CommandRun;
  /** What stopped it; `null` when nothing did. */
  readonly stopped: unknown;
}

/** How the steps of a run go. */
interface Going {
  /** The copy that runs already. */
  readonly copy?: RunningCopy;
  /** The exit code of the build; 0 without one. */
  readonly built?: number;
}

/**
 * Runs the command with steps that only record their calls.
 *
 * @param args - The command's arguments.
 * @param going - How the steps go.
 * @returns What was run, in order.
 */
async function ran(
  args: ReadonlyArray<string>,
  { copy, built = 0 }: Going = {},
): Promise<Ran> {
  const steps: Array<readonly [string, unknown]> = [];
  const watched: Array<string | null> = [];
  let stopped: unknown = null;
  let run: CommandRun = { stdout: "", stderr: "", exitCode: null };
  const command = buildCommand("9.8.7", {
    findCopy: async (data) => {
      steps.push(["find", data]);
      return copy ?? null;
    },
    build: async (options) => {
      steps.push(["build", options]);
      return built;
    },
    start: async (options, overrides) => {
      steps.push(["start", options]);
      watched.push(overrides);
    },
  });
  try {
    run = await runCommand(command, args);
  } catch (error) {
    stopped = error;
  }
  return { steps, watched, run, stopped };
}

/**
 * Gives an option of every kind a value, and writes both as a person
 * types them.
 *
 * @param option - The option.
 * @returns The arguments, and the one word that hands both on.
 */
function typed(option: Option): {
  readonly args: ReadonlyArray<string>;
  readonly handed: string;
} {
  const flag = option.long ?? "";
  if (!option.required && !option.optional) {
    return { args: [flag], handed: flag };
  }
  return { args: [flag, "5050"], handed: `${flag}=5050` };
}

describe("the options of build-and-start", () => {
  test("without any, the search, the build and the start go by the settings", async () => {
    const { steps, watched, run, stopped } = await ran([]);
    assert.deepEqual(steps, [
      ["find", undefined],
      ["build", []],
      ["start", []],
    ]);
    assert.deepEqual(watched, [null], "the page is always watched");
    assert.deepEqual(run, { stdout: "", stderr: "", exitCode: null });
    assert.equal(stopped, null);
  });

  test("each one of the two programs is taken, and goes to the program that has it", async () => {
    const [build, app] = [buildOptions(), startOptions()].map(
      (options) => new Set(options.map((option) => option.long)),
    );
    const every = new Map(
      [...buildOptions(), ...startOptions()].map((option) => [
        option.long,
        option,
      ]),
    );
    assert.ok(every.size > 8, "both programs have options");
    for (const [flag, option] of every) {
      const { args, handed } = typed(option);
      const { steps, stopped } = await ran(args);
      assert.equal(stopped, null, flag);
      assert.deepEqual(
        steps.slice(1),
        [
          ["build", build?.has(flag) === true ? [handed] : []],
          ["start", app?.has(flag) === true ? [handed] : []],
        ],
        flag,
      );
    }
  });

  test("the folder of the overrides goes to both, and to the watch: the client is built from the settings that the server starts with", async () => {
    const { steps, watched } = await ran(["--overrides", "/home/me/settings"]);
    assert.deepEqual(steps, [
      ["find", undefined],
      ["build", ["--overrides=/home/me/settings"]],
      ["start", ["--overrides=/home/me/settings"]],
    ]);
    assert.deepEqual(watched, ["/home/me/settings"]);
  });

  test("several go on together, each in the order it was typed", async () => {
    const { steps } = await ran([
      "--port",
      "5050",
      "--no-logo",
      "--log-file",
      "--overrides=settings",
      "-v",
      "--launcher",
    ]);
    assert.deepEqual(steps.slice(1), [
      ["build", ["--no-logo", "--overrides=settings", "--launcher"]],
      [
        "start",
        ["--port=5050", "--log-file", "--overrides=settings", "--verbose"],
      ],
    ]);
  });

  test("a value goes on as it was typed, whatever it holds", async () => {
    for (const folder of ["my settings", "a=b", "--odd", "~/ä ö", ""]) {
      const { steps } = await ran([`--data=${folder}`]);
      assert.deepEqual(steps, [
        ["find", folder],
        ["build", []],
        ["start", [`--data=${folder}`]],
      ]);
    }
  });

  test("a wrong one is refused before anything is run, in the words of its own program", async () => {
    for (const [args, said] of [
      [["--nope"], /unknown option '--nope'/],
      [["--port", "80"], /a port is a number from 1024 to 65535/],
      [["--data"], /option '--data <folder>' argument missing/],
      [["staking"], /too many arguments/],
    ] as const) {
      const { steps, run } = await ran(args);
      assert.deepEqual(steps, [], args.join(" "));
      assert.equal(run.exitCode, 1, args.join(" "));
      assert.match(run.stderr, said);
    }
  });

  test("--help and --version run nothing", async () => {
    const help = await ran(["--help"]);
    const version = await ran(["--version"]);
    for (const { steps, run } of [help, version]) {
      assert.deepEqual(steps, []);
      assert.equal(run.exitCode, 0);
      assert.equal(run.stderr, "");
    }
    assert.equal(version.run.stdout, "9.8.7\n");
    assert.match(help.run.stdout, /^Usage: build-and-start \[options\]/);
  });

  test("the help lists every option under the program that has it", async () => {
    const { stdout } = (await ran(["--help"])).run;
    const under = (heading: string, next: string): string =>
      stdout.slice(stdout.indexOf(heading), stdout.indexOf(next));
    const ofBuild = under("For the build:", "For the app:");
    const ofApp = under("For the app:", "For both:");
    const ofBoth = under("For both:", "Options:");
    assert.match(ofBuild, /--no-logo[^]*--launcher/);
    assert.doesNotMatch(ofBuild, /--port|--overrides/);
    assert.match(ofApp, /--open[^]*--port <number>[^]*--verbose/);
    assert.doesNotMatch(ofApp, /--no-logo|--overrides/);
    assert.match(ofBoth, /--overrides <folder>/);
    const help = onOneLine(stdout);
    for (const phrase of [
      "npm run build-and-start -- --no-logo --port 5050",
      "It takes every option of the build and of the app, and hands each one to the program that has it.",
      "The app starts only once the build went well.",
      "While the app runs, all that is built for the browser is watched, as npm run build:watch does: the app's page, its script and all the code that the script imports, the stylesheet, the User Manual, the Disclosure and the icon's files.",
      "Each change builds the page again. Then reload the page in your browser: the app is not started again.",
      "The app takes a change to the server's code or to a setting from its next start on. Stop it with Ctrl+C, and run this command again.",
      "Exit codes: those of npm start. Also 1 when a copy of the app runs already, and when the build failed.",
    ]) {
      assert.ok(help.includes(phrase), `the help says: ${phrase}`);
    }
  });
});

describe("the app is not started", () => {
  test("while a copy of it runs: nothing is built either, and the person is told how to go on", async () => {
    const { steps, stopped } = await ran(["--data", "here"], { copy: COPY });
    assert.deepEqual(steps, [["find", "here"]]);
    assert.ok(stopped instanceof NotStartedError);
    assert.ok(stopped instanceof UserError);
    assert.equal(stopped.name, "NotStartedError");
    assert.equal(stopped.exitCode, 1);
    assert.equal(
      stopped.message,
      `${APP_NAME} runs already, at http://127.0.0.1:5050, as process 1234 ` +
        "since 2026-12-26T08:00:00.000Z. Nothing was built. Stop that copy " +
        "first, with Ctrl+C in its window or by closing it. Then run this " +
        "command again.",
    );
  });

  test("when the build failed, and the command ends with the build's exit code", async () => {
    for (const code of [1, 130]) {
      const { steps, stopped } = await ran(["--port", "5050"], { built: code });
      assert.deepEqual(steps, [
        ["find", undefined],
        ["build", []],
      ]);
      assert.ok(stopped instanceof NotStartedError);
      assert.equal(stopped.exitCode, code);
      assert.equal(
        stopped.message,
        "the build failed, and the lines above say why. The app was not " +
          "started.",
      );
    }
  });
});

describe("npm run build-and-start, as a program of its own", () => {
  /**
   * Runs the command's entry point.
   *
   * @param args - Its options.
   * @returns What it wrote, and its exit code.
   */
  const program = (args: ReadonlyArray<string>): Promise<ScriptRun> =>
    runProgramBeside(ENTRY, args);

  test("finds the copy that runs in the folder that --data names, and builds nothing", async () => {
    await withTempFolder("build-and-start", async (data) => {
      await withServer(
        () => async () => json(200, { name: APP_NAME }),
        async ({ listen }) => {
          runRecordFile(join(data, RUN_RECORD_FILE)).create({
            ...RUNS,
            ...listen,
          });
          const run = await program(["--data", data]);
          assert.equal(run.status, 1, shownBy(run));
          assert.equal(
            shownBy(run),
            `<time> [build-and-start] ERROR ${APP_NAME} runs already, at ` +
              `http://127.0.0.1:${listen.port}, as process ${RUNS.pid} since ` +
              "<time>. Nothing was built. Stop that copy first, with Ctrl+C " +
              "in its window or by closing it. Then run this command again.\n",
          );
        },
      );
    });
  });

  test("a wrong setting in the folder that --overrides names stops the build, and the app is not started", async () => {
    const folder = await tempFolder("build-and-start");
    try {
      await folder.write("server.json", JSON.stringify({ port: 0 }));
      await folder.write("notes.json", "of the person's own");
      const run = await program([
        "--overrides",
        folder.path,
        "--data",
        join(folder.path, "data"),
      ]);
      const shown = shownBy(run);
      assert.equal(run.status, 1, shown);
      assert.match(shown, /\[build\] config server\.json: "port" must be/);
      assert.match(shown, /\[build\] nothing is built: fix the config above/);
      assert.match(
        shown,
        /\[build-and-start\] ERROR the build failed, and the lines above say why\. The app was not started\.\n$/,
      );
      assert.doesNotMatch(shown, /notes\.json|\[staking\]/);
    } finally {
      await folder.dispose();
    }
  });
});
