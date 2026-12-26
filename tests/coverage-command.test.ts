/**
 * Tests of what `npm run test:coverage` says and holds to
 * (`scripts/test-coverage/`): the figure against its floor, the
 * report's words, which files are counted, the command's help and exit
 * codes, and that the gate runs it. What the figure is worked out from
 * is in `coverage-measure.test.ts`.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { transformSync } from "esbuild";
import { TESTS } from "../scripts/folders-kept/cli.ts";
import {
  COUNTED,
  EXIT,
  FLOOR,
  TYPES_ALONE,
  buildCommand,
  isCounted,
} from "../scripts/test-coverage/cli.ts";
import {
  linesText,
  percentText,
  reaches,
  reportText,
  wholeText,
  type Figures,
} from "../scripts/test-coverage/report.ts";
import { onOneLine, runCommand } from "./helpers/scripts-command.ts";
import {
  npmScripts,
  repositoryList,
  repositoryText,
} from "./helpers/scripts-repository.ts";

/** Made-up figures: 8 of 10 lines, in three files. */
const FIGURES: Figures = {
  lines: { total: 1_000, ran: 800 },
  branches: { total: 30, ran: 20 },
  files: [
    {
      file: "app/one.ts",
      lines: { total: 400, ran: 200 },
      neverRan: [3, 4, 5, 9],
      branches: { total: 2, ran: 1 },
      notTaken: [7],
    },
    {
      file: "lib/two.ts",
      lines: { total: 300, ran: 300 },
      neverRan: [],
      branches: { total: 1, ran: 0 },
      notTaken: [12, 13],
    },
    {
      file: "lib/three.ts",
      lines: { total: 300, ran: 300 },
      neverRan: [],
      branches: { total: 1, ran: 1 },
      notTaken: [],
    },
  ],
};

describe("a share against its floor", () => {
  test("reaches it when it is on it, and not a line below", () => {
    assert.equal(reaches({ total: 100_000, ran: 80_000 }, 80), true);
    assert.equal(reaches({ total: 100_000, ran: 79_999 }, 80), false);
    assert.equal(reaches({ total: 0, ran: 0 }, 80), true);
  });

  test("is rounded down, so one below it is not written as it", () => {
    assert.equal(percentText({ total: 100_000, ran: 79_999 }), "79.99%");
    assert.equal(percentText({ total: 3, ran: 2 }), "66.66%");
    assert.equal(percentText({ total: 7, ran: 7 }), "100.00%");
    assert.equal(percentText({ total: 0, ran: 0 }), "100.00%");
  });
});

describe("the report", () => {
  test("writes runs of lines as one", () => {
    assert.equal(linesText([]), "");
    assert.equal(linesText([12]), "12");
    assert.equal(linesText([3, 4, 5, 9, 11, 12]), "3-5, 9, 11-12");
  });

  test("gives the whole in one line, and says when it is under the least", () => {
    assert.equal(
      wholeText(FIGURES, 80),
      "the tests ran 80.00% of the lines (800 of 1,000, in 3 files), the " +
        "least is 80%; and took 66.66% of the branches",
    );
    assert.match(wholeText(FIGURES, 81), /, UNDER THE LEAST, 81%; /);
  });

  test("names each file with something left, and counts the others", () => {
    assert.equal(
      reportText(FIGURES, 80),
      [
        `As a whole, ${wholeText(FIGURES, 80)}.`,
        "Of 3 files, 1 ran whole. The rest are below, the one with the " +
          "most lines that never ran first.",
        "",
        "app/one.ts: 50.00% of its 400 lines",
        "  never ran: 3-5, 9",
        "  a branch not taken, at: 7",
        "",
        "lib/two.ts: 100.00% of its 300 lines",
        "  a branch not taken, at: 12-13",
        "",
      ].join("\n"),
    );
  });
});

describe("the code that is counted", () => {
  test("is the app's, the library's and the scripts' TypeScript", () => {
    assert.deepEqual(COUNTED, ["app", "lib", "scripts"]);
    const yes = ["app/staking/ui/main.ts", "lib/shutdown.ts"];
    const no = [
      "tests/shutdown.test.ts",
      "types/v8-coverage.d.ts",
      "eslint.config.ts",
      "lib/made-up.d.ts",
      "app/staking/ui/index.html",
      ...TYPES_ALONE,
    ];
    assert.deepEqual([...yes, ...no].filter(isCounted), yes);
  });

  test("leaves out the files that hold types alone, and no other", () => {
    const typesAlone = repositoryList()
      .filter(
        (file) =>
          COUNTED.some((folder) => file.startsWith(`${folder}/`)) &&
          file.endsWith(".ts") &&
          !file.endsWith(".d.ts"),
      )
      .filter(
        (file) =>
          transformSync(repositoryText(file), { loader: "ts" }).code.trim() ===
          "",
      );
    assert.deepEqual([...typesAlone].sort(), [...TYPES_ALONE].sort());
  });
});

describe("the command of npm run test:coverage", () => {
  test("asks for four lines in five, and has an exit code for each end", () => {
    assert.equal(FLOOR, 80);
    assert.deepEqual(EXIT, { ok: 0, usage: 1, failed: 2, low: 3 });
  });

  test("is what the gate runs the tests by", () => {
    const scripts = npmScripts();
    assert.equal(TESTS, "test:coverage");
    assert.equal(scripts[TESTS], "tsx scripts/test-coverage/index.ts");
    assert.match(scripts["check:ci"] ?? "", / test:folders-kept /);
  });

  test("its help says what is counted, the least, and its exit codes", async () => {
    const run = await runCommand(buildCommand(), ["--help"]);
    assert.equal(run.exitCode, 0);
    const help = onOneLine(run.stdout);
    for (const phrase of [
      "Usage: test-coverage [options]",
      "how many of the lines of app/, lib/ and scripts/ they ran",
      "A file that no test loads counts, with none of its lines run.",
      "A run under 80% fails.",
      "coverage/report.txt",
      "Exit codes: 0 the tests passed and ran enough, 1 bad arguments, 2 a test failed, 3 the tests passed and ran too little.",
    ]) {
      assert.ok(help.includes(phrase), `the help says: ${phrase}`);
    }
  });

  test("takes no option and no argument of its own", async () => {
    for (const args of [["--watch"], ["app"]]) {
      const run = await runCommand(buildCommand(), args);
      assert.equal(run.exitCode, EXIT.usage, args.join(" "));
      assert.match(run.stderr, /^error: /);
    }
  });
});
