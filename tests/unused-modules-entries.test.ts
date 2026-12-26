/**
 * Tests of the entry points `npm run lint:unused-modules` walks from
 * (`scripts/unused-modules/entries.ts`): the file each npm script runs
 * with tsx or node, and the files `knip.json`'s globs match, the tests
 * left out. They also hold this repository's own entry points to what
 * its npm scripts run.
 *
 * @module
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  entryFiles,
  scriptRuns,
  scriptTargets,
} from "../scripts/unused-modules/entries.ts";
import {
  knipEntries,
  npmScripts,
  repositoryList,
} from "./helpers/scripts-repository.ts";

describe("the file an npm script runs", () => {
  test("is the first word after tsx or node that is not a flag", () => {
    assert.deepEqual(scriptTargets("tsx scripts/spec/index.ts"), [
      "scripts/spec/index.ts",
    ]);
    assert.deepEqual(
      scriptTargets(
        "node --import tsx scripts/build-page/index.ts --no-logo --launcher",
      ),
      ["scripts/build-page/index.ts"],
    );
    assert.deepEqual(scriptTargets("  tsx   scripts/a.ts  staking "), [
      "scripts/a.ts",
    ]);
  });

  test("is never the module a flag has node load first", () => {
    assert.deepEqual(scriptTargets("node -r ./setup.js scripts/x.js"), [
      "scripts/x.js",
    ]);
    assert.deepEqual(scriptTargets("node --require ./setup.js scripts/x.mjs"), [
      "scripts/x.mjs",
    ]);
    assert.deepEqual(scriptTargets("node --import tsx"), []);
  });

  test("is read from each command of the script, with its quotes taken off", () => {
    assert.deepEqual(
      scriptTargets("tsx scripts/a.mts; node b.js | tsx c.ts || node d.js"),
      ["scripts/a.mts", "b.js", "c.ts", "d.js"],
    );
    assert.deepEqual(
      scriptTargets('npm run build && node "app/a/server/index.ts"'),
      ["app/a/server/index.ts"],
    );
    assert.deepEqual(scriptTargets("tsx 'scripts/a/index.ts'"), [
      "scripts/a/index.ts",
    ]);
  });

  test("is none for a glob, for a word that is no file to run, or for another command", () => {
    for (const script of [
      'tsx --test --test-timeout=60000 "tests/**/*.test.ts"',
      'npm-run-all -s check:ci "spec -- --no-spin-run {@}" --',
      "eslint --max-warnings 0 .",
      "git config core.hooksPath .githooks 2>/dev/null || true",
      'node -e "console.log(1)"',
      "tsc -p tsconfig.json",
      "tsx",
      "",
    ]) {
      assert.deepEqual(scriptTargets(script), [], script);
    }
  });

  test("is named with the runner that starts it", () => {
    assert.deepEqual(
      scriptRuns("npm run build:a && node --import tsx app/a/server/index.ts"),
      [{ runner: "node", file: "app/a/server/index.ts" }],
    );
    assert.deepEqual(
      scriptRuns("tsx scripts/y/index.ts && node scripts/x.js"),
      [
        { runner: "tsx", file: "scripts/y/index.ts" },
        { runner: "node", file: "scripts/x.js" },
      ],
    );
  });

  test("is named too where the shell hands the command its own process", () => {
    assert.deepEqual(
      scriptRuns("exec node --import tsx app/a/server/index.ts"),
      [{ runner: "node", file: "app/a/server/index.ts" }],
    );
    assert.deepEqual(scriptRuns("executor app/a/server/index.ts"), []);
  });
});

describe("the entry points", () => {
  /** A repository's files. */
  const files = [
    "app/a/server/index.ts",
    "app/a/ui/main.ts",
    "app/a/ui/panel.ts",
    "eslint.config.ts",
    "scripts/spec/index.ts",
    "tests/a.test.ts",
    "tests/run.ts",
  ];

  test("are the files knip's globs match and the files the npm scripts run, sorted", () => {
    assert.deepEqual(
      entryFiles(
        ["eslint.config.ts", "app/*/ui/main.ts", "app/*/server/index.ts"],
        { spec: "tsx scripts/spec/index.ts", lint: "eslint ." },
        files,
      ),
      [
        "app/a/server/index.ts",
        "app/a/ui/main.ts",
        "eslint.config.ts",
        "scripts/spec/index.ts",
      ],
    );
  });

  test("name a file once, though a glob matches it and a script runs it", () => {
    assert.deepEqual(
      entryFiles(
        ["app/*/server/index.ts", "app/a/server/*.ts"],
        {
          start: "node --import tsx app/a/server/index.ts",
          again: "tsx app/a/server/index.ts",
        },
        files,
      ),
      ["app/a/server/index.ts"],
    );
  });

  test("leave out every test, whether a glob matches it or a script runs it", () => {
    assert.deepEqual(
      entryFiles(
        ["tests/*.test.ts", "app/*/ui/main.ts"],
        { check: "tsx tests/run.ts" },
        files,
      ),
      ["app/a/ui/main.ts"],
    );
  });

  test("leave out a file a script runs that the repository does not hold", () => {
    assert.deepEqual(
      entryFiles([], { gone: "tsx scripts/gone/index.ts" }, files),
      [],
    );
  });

  test("are none without a glob or a script", () => {
    assert.deepEqual(entryFiles([], {}, files), []);
  });
});

describe("this repository's entry points", () => {
  test("are its two lint configurations, the app's three, and each tool under scripts/", () => {
    const entries = entryFiles(knipEntries(), npmScripts(), repositoryList());
    const tools = entries.filter((file) => file.startsWith("scripts/"));
    assert.deepEqual(
      entries.filter((file) => !file.startsWith("scripts/")),
      [
        "app/staking/launcher/index.ts",
        "app/staking/server/index.ts",
        "app/staking/ui/main.ts",
        "eslint-security.config.ts",
        "eslint.config.ts",
      ],
    );
    assert.ok(tools.length > 0);
    for (const tool of tools) {
      assert.match(tool, /^scripts\/[a-z-]+\/index\.ts$/);
    }
  });

  test("come from patterns in knip.json that each match a file", () => {
    const files = repositoryList();
    const patterns = knipEntries();
    assert.ok(patterns.length > 0);
    for (const pattern of patterns) {
      assert.ok(
        entryFiles([pattern], {}, files).length > 0,
        `knip.json's entry ${pattern} matches no file`,
      );
    }
  });

  test("hold every file an npm script runs, and each such file is there", () => {
    const files = repositoryList();
    const entries = entryFiles(knipEntries(), npmScripts(), files);
    const run = Object.entries(npmScripts()).flatMap(([name, script]) =>
      scriptTargets(script).map((file) => [name, file] as const),
    );
    assert.ok(run.length > 0);
    for (const [name, file] of run) {
      assert.ok(
        files.includes(file),
        `npm run ${name} runs ${file}, which is not there`,
      );
      assert.ok(
        entries.includes(file),
        `npm run ${name} runs ${file}, no entry point`,
      );
    }
  });

  test("each tool under scripts/ is run by an npm script, and npm start runs the server", () => {
    const run = new Set(Object.values(npmScripts()).flatMap(scriptTargets));
    const tools = repositoryList().filter((file) =>
      /^scripts\/[^/]+\/index\.ts$/.test(file),
    );
    assert.ok(tools.length > 0);
    for (const tool of tools) {
      assert.ok(run.has(tool), `no npm script runs ${tool}`);
    }
    assert.deepEqual(scriptTargets(npmScripts().start ?? ""), [
      "app/staking/server/index.ts",
    ]);
  });
});
