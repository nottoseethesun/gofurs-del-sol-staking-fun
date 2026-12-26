/**
 * Tests of an app's logs (`lib/log/app-logs.ts`): where the log and the
 * file of errors go, by the settings and by what the person asked for,
 * and what each start does to either. The watch for a crash
 * (`lib/log/crash-watch.ts`) is tested here too, since it writes to
 * both.
 *
 * A crash is played by a stand-in for the process, and also tried for
 * real, in a process of its own. Every file is in a folder of the
 * test's own.
 *
 * @module
 */
import assert from "node:assert/strict";
import { access } from "node:fs/promises";
import { join, resolve } from "node:path";
import { describe, test } from "node:test";
import { openLogs, planLogs, type LogPlan } from "../lib/log/app-logs.ts";
import { CRASHED, watchForCrash } from "../lib/log/crash-watch.ts";
import { UserError } from "../lib/user-error.ts";
import { namesIn, putText, textAt } from "./helpers/base-disk.ts";
import { levelsInto, type KeptLine } from "./helpers/base-log.ts";
import { runScript, shownBy, withoutTimes } from "./helpers/base-run-script.ts";
import { withTempFolder } from "./helpers/base-temp-folder.ts";

/** What the settings say, none of it the shipped value. */
const NAMES = {
  enabled: true,
  file: "app.log",
  errorFile: "errors.log",
  maxBytes: 4_096,
} as const;

/** The folder of the app's logs. */
const FOLDER = join("/", "home", "me", "logs");

/**
 * Writes the lines of a script that opens an app's logs.
 *
 * @param plan - Where they go.
 * @returns The lines, which leave the logs in `logs`.
 */
function opening(plan: LogPlan): ReadonlyArray<string> {
  return [
    'import { openLogs } from "./lib/log/app-logs.ts";',
    'import { watchForCrash } from "./lib/log/crash-watch.ts";',
    `const logs = openLogs(${JSON.stringify(plan)}, "trial");`,
  ];
}

/**
 * Reads a file without the times in it.
 *
 * @param path - The file.
 * @returns Its text, with `<time>` for each time.
 */
async function textOf(path: string): Promise<string> {
  return withoutTimes(await textAt(path));
}

/**
 * Plans both logs in a folder.
 *
 * @param folder - The folder.
 * @param more - What differs from a usual start.
 * @returns The plan.
 */
function planIn(folder: string, more: Partial<LogPlan> = {}): LogPlan {
  return {
    file: join(folder, "app.log"),
    errorFile: join(folder, "errors.log"),
    maxBytes: NAMES.maxBytes,
    anew: false,
    verbose: false,
    ...more,
  };
}

describe("where the logs go", () => {
  test("is the app's folder of logs, under the names in the settings", () => {
    assert.deepEqual(planLogs(NAMES, FOLDER, {}), {
      file: join(FOLDER, "app.log"),
      errorFile: join(FOLDER, "errors.log"),
      maxBytes: 4_096,
      anew: false,
      verbose: false,
    });
  });

  test("leaves the errors their file where the settings turn the log's off", () => {
    const plan = planLogs({ ...NAMES, enabled: false }, FOLDER, {});
    assert.equal(plan.file, null);
    assert.equal(plan.errorFile, join(FOLDER, "errors.log"));
  });

  test("is the usual file for --log-file with no path, also where it is off", () => {
    for (const enabled of [true, false]) {
      const plan = planLogs({ ...NAMES, enabled }, FOLDER, { logFile: true });
      assert.equal(plan.file, join(FOLDER, "app.log"));
    }
  });

  test("is the file that --log-file names, with the errors beside it", () => {
    for (const enabled of [true, false]) {
      const plan = planLogs({ ...NAMES, enabled }, FOLDER, {
        logFile: "/srv/trial/mine.txt",
      });
      assert.equal(plan.file, resolve("/srv/trial/mine.txt"));
      assert.equal(plan.errorFile, resolve("/srv/trial/errors.log"));
    }
  });

  test("goes by where the command runs, for a path that is not whole", () => {
    const plan = planLogs(NAMES, FOLDER, { logFile: "mine.log" });
    assert.equal(plan.file, resolve("mine.log"));
    assert.equal(plan.errorFile, resolve("errors.log"));
  });

  test("cannot be one file for both, which is said with what to do", () => {
    assert.throws(
      () => planLogs(NAMES, FOLDER, { logFile: "/srv/errors.log" }),
      (error: unknown) =>
        error instanceof UserError &&
        error.message ===
          "The app keeps its errors in a file named errors.log. Give " +
            "--log-file another name.",
    );
  });

  test("takes along whether to begin anew, and whether each small step is logged", () => {
    const plan = planLogs(NAMES, FOLDER, {
      deletePreExistingLogFile: true,
      verbose: true,
    });
    assert.equal(plan.anew, true);
    assert.equal(plan.verbose, true);
  });
});

describe("the open logs", () => {
  test("show each line, keep each in the log, and keep the errors apart too", async () => {
    await withTempFolder("app-logs", async (folder) => {
      const plan = planIn(folder);
      const run = runScript([
        ...opening(plan),
        'logs.log.info("[a] done");',
        'logs.log.warn("[a] slow");',
        'logs.log.error("[a] ended", "its stack");',
        'logs.log.verbose("[a] one request");',
      ]);
      assert.equal(run.status, 0);
      const lines =
        "<time> [a] done\n<time> [a] WARN slow\n<time> [a] ERROR ended\n" +
        "    its stack\n";
      assert.equal(shownBy(run), lines);
      assert.equal(await textOf(join(folder, "app.log")), lines);
      assert.equal(
        await textOf(join(folder, "errors.log")),
        "\n\n\n\n<time> [a] ERROR ended\n    its stack\n",
      );
    });
  });

  test("have each small step as well when the person asked for them", async () => {
    await withTempFolder("app-logs", async (folder) => {
      const run = runScript([
        ...opening(planIn(folder, { verbose: true })),
        'logs.log.verbose("[a] one request");',
      ]);
      assert.equal(shownBy(run), "<time> [a] one request\n");
      assert.equal(
        await textOf(join(folder, "app.log")),
        "<time> [a] one request\n",
      );
    });
  });

  test("add to the log of the earlier runs, and empty the errors once the app has begun", async () => {
    await withTempFolder("app-logs", async (folder) => {
      const log = join(folder, "app.log");
      const errors = join(folder, "errors.log");
      await putText(log, "from an earlier run\n");
      await putText(errors, "an error of an earlier run\n");
      const logs = openLogs(planIn(folder), "trial");
      assert.equal(await textOf(errors), "an error of an earlier run\n");
      logs.begin();
      await assert.rejects(access(errors));
      logs.files.error("[a] one of this run");
      assert.equal(
        await textOf(log),
        "from an earlier run\n<time> [a] ERROR one of this run\n",
      );
      assert.equal(
        await textOf(errors),
        "\n\n\n\n<time> [a] ERROR one of this run\n",
      );
    });
  });

  test("keep the errors of a start that failed beside the earlier ones, and one before the app has begun when it then does", async () => {
    await withTempFolder("app-logs", async (folder) => {
      const errors = join(folder, "errors.log");
      await putText(errors, "a crash of an earlier run\n");
      const logs = openLogs(planIn(folder), "trial");
      logs.files.error("[a] no endpoint answers");
      const mine = "\n\n\n\n<time> [a] ERROR no endpoint answers\n";
      assert.equal(await textOf(errors), `a crash of an earlier run\n${mine}`);
      logs.begin();
      assert.equal(await textOf(errors), mine);
      logs.begin();
      assert.equal(await textOf(errors), mine);
    });
  });

  test("hold no line in memory once it is kept", async () => {
    await withTempFolder("app-logs", async (folder) => {
      const LINES = 20_000;
      const run = runScript(
        [
          ...opening(planIn(folder)),
          "logs.begin();",
          "const heap = () => { gc(); return process.memoryUsage().heapUsed; };",
          'const line = `[a] ${"x".repeat(500)}`;',
          "logs.files.info(line);",
          "const before = heap();",
          `for (let i = 0; i < ${LINES}; i += 1) { logs.files.info(line); }`,
          "console.log(heap() - before);",
        ],
        ["--expose-gc"],
      );
      assert.equal(run.status, 0, run.stderr);
      const grown = Number(run.stdout);
      assert.ok(grown < (LINES * 500) / 10, `${grown} bytes`);
    });
  });

  test("delete the log of the earlier runs when the person asked for that, once the app has begun, and keep each line of this run", async () => {
    await withTempFolder("app-logs", async (folder) => {
      const log = join(folder, "app.log");
      await putText(log, "from an earlier run\n");
      await putText(join(folder, "app.old.log"), "from before that\n");
      await putText(join(folder, "errors.log"), "an earlier error\n");
      const logs = openLogs(planIn(folder, { anew: true }), "trial");
      logs.files.info("[a] starts");
      assert.equal(
        await textOf(log),
        "from an earlier run\n<time> [a] starts\n",
      );
      logs.begin();
      assert.deepEqual(await namesIn(folder), ["app.log"]);
      logs.files.info("[a] done");
      assert.equal(await textOf(log), "<time> [a] starts\n<time> [a] done\n");
      logs.begin();
      assert.equal(await textOf(log), "<time> [a] starts\n<time> [a] done\n");
    });
  });

  test("delete nothing for a start that ends before the app has begun, as a second copy does", async () => {
    await withTempFolder("app-logs", async (folder) => {
      const log = join(folder, "app.log");
      await putText(log, "from the copy that runs\n");
      await putText(join(folder, "errors.log"), "an error of that copy\n");
      const logs = openLogs(planIn(folder, { anew: true }), "trial");
      logs.files.info("[a] runs already");
      assert.equal(
        await textOf(log),
        "from the copy that runs\n<time> [a] runs already\n",
      );
      assert.equal(
        await textOf(join(folder, "errors.log")),
        "an error of that copy\n",
      );
    });
  });

  test("keep the errors alone where the log's file is off", async () => {
    await withTempFolder("app-logs", async (folder) => {
      const logs = openLogs(
        planIn(folder, { file: null, anew: true }),
        "trial",
      );
      logs.files.info("[a] done");
      logs.begin();
      assert.deepEqual(await namesIn(folder), []);
      logs.files.error("[a] ended");
      assert.deepEqual(await namesIn(folder), ["errors.log"]);
    });
  });

  test("say once that a file cannot be written, and the app goes on", async () => {
    await withTempFolder("app-logs", async (folder) => {
      const blocked = join(folder, "a-file");
      await putText(blocked, "in the way");
      const run = runScript([
        ...opening(planIn(blocked, { errorFile: join(folder, "errors.log") })),
        'logs.log.info("[a] done");',
        'logs.log.info("[a] still here");',
      ]);
      assert.equal(run.status, 0);
      assert.equal(
        withoutTimes(run.stdout),
        "<time> [a] done\n<time> [a] still here\n",
      );
      const told = shownBy({ ...run, stdout: "" })
        .trimEnd()
        .split("\n");
      assert.equal(told.length, 1, told.join("\n"));
      const [line = ""] = told;
      assert.ok(
        line.startsWith(
          `<time> [trial] WARN the log file ${join(blocked, "app.log")} ` +
            "cannot be written: ",
        ),
        line,
      );
      assert.ok(line.endsWith(" The app goes on without it."), line);
    });
  });
});

describe("the watch for a crash", () => {
  test("logs the error, with what was thrown, and then ends the program", () => {
    const seen: Array<KeptLine | number> = [];
    const whole: Array<KeptLine> = [];
    let crash = (_error: unknown): void => undefined;
    watchForCrash({ log: levelsInto(whole), files: levelsInto([]) }, "app", {
      onCrash: (listener) => {
        crash = listener;
      },
      onWarning: () => undefined,
      exit: (code) => {
        seen.push(...whole, code);
      },
    });
    const thrown = new Error("no one caught it");
    crash(thrown);
    assert.equal(CRASHED, 1);
    assert.deepEqual(seen, [
      {
        level: "error",
        line:
          "[app] an error that nothing in the app was ready for ended it: " +
          "no one caught it",
        thrown,
      },
      CRASHED,
    ]);
  });

  test("adds a warning of Node's to the files alone: the terminal has it from Node", () => {
    const whole: Array<KeptLine> = [];
    const files: Array<KeptLine> = [];
    let warn = (_warning: Error): void => undefined;
    watchForCrash({ log: levelsInto(whole), files: levelsInto(files) }, "app", {
      onCrash: () => undefined,
      onWarning: (listener) => {
        warn = listener;
      },
      exit: () => undefined,
    });
    const warning = new Error("that function goes away");
    warning.name = "DeprecationWarning";
    warn(warning);
    assert.deepEqual(whole, []);
    assert.deepEqual(files, [
      {
        level: "warn",
        line: "[node] DeprecationWarning: that function goes away",
      },
    ]);
  });

  test("keeps a real crash in both files, whether it was thrown or a promise failed", async () => {
    for (const crash of [
      'setTimeout(() => { throw new Error("made up"); }, 1);',
      'Promise.reject(new Error("made up"));',
    ]) {
      await withTempFolder("app-logs", async (folder) => {
        const run = runScript([
          ...opening(planIn(folder)),
          'watchForCrash(logs, "trial");',
          'process.emitWarning("a feature goes away", "TrialWarning");',
          "setTimeout(() => {}, 10_000);",
          `setImmediate(() => { ${crash} });`,
        ]);
        assert.equal(run.status, CRASHED, crash);
        const line =
          "<time> [trial] ERROR an error that nothing in the app was ready " +
          "for ended it: made up\n    Error: made up\n        at ";
        const errors = await textOf(join(folder, "errors.log"));
        assert.ok(errors.startsWith(`\n\n\n\n${line}`), errors);
        const log = await textOf(join(folder, "app.log"));
        assert.ok(log.includes(line), log);
        assert.ok(
          log.includes("<time> [node] WARN TrialWarning: a feature goes away"),
          log,
        );
        assert.ok(shownBy(run).includes(line), run.stderr);
        assert.equal(shownBy(run).includes("[node]"), false);
      });
    }
  });
});
