/**
 * Tests of what ESLint's main pass refuses, through its own
 * configuration (`eslint.config.ts`, `npm run lint:js`): the limits on
 * a file and a function, the TypeScript rules, and the bans that hold
 * in every file. Each test lints a few lines as if they were a file at
 * a path. So a ban is shown to hold where it should. They also hold the
 * repository to the pass: no file of its own is left out, and none
 * switches a rule off in a comment.
 *
 * The bans, and where each holds, are tested in
 * `lint-config-bans.test.ts`, and what page code may reach through one
 * module alone in `lint-page-doors.test.ts`. The CSS and HTML lints are
 * tested in `lint-config-markup.test.ts`, and the security pass in
 * `lint-config-security.test.ts`.
 *
 * @module
 */
import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import type { ESLint } from "eslint";
import { passOf, reportsOf, rulesBroken } from "./helpers/scripts-lint.ts";
import {
  npmScripts,
  repositoryList,
  repositoryText,
} from "./helpers/scripts-repository.ts";

/** A file of the app's own code, which is no page and no test. */
const LIB_FILE = "lib/sample.ts";

/** A file of each kind the pass lints. */
const EVERY_KIND: ReadonlyArray<string> = [
  LIB_FILE,
  "lib/ui/sample-ui.ts",
  "app/staking/ui/sample-ui.ts",
  "app/staking/server/sample.ts",
  "scripts/sample/index.ts",
  "tests/sample.test.ts",
];

/** The word that opens a comment switching a rule off. */
const DISABLE = ["eslint", "disable"].join("-");

/**
 * Writes a function with a given number of `if`s. Its cyclomatic
 * complexity is that number and one.
 *
 * @param branches - How many `if`s.
 * @returns The function's source.
 */
function branching(branches: number): string {
  const ifs = Array.from(
    { length: branches },
    (_, at) => `  if (n === ${at}) {\n    return ${at};\n  }`,
  );
  return `export function pick(n: number): number {\n${ifs.join("\n")}\n  return -1;\n}`;
}

/**
 * Writes a file of a given number of lines of code.
 *
 * @param count - How many lines.
 * @returns The file's source.
 */
function linesOfCode(count: number): string {
  return Array.from(
    { length: count },
    (_, at) => `export const value${at} = ${at};`,
  ).join("\n");
}

describe("the main pass's limits", () => {
  let pass: ESLint;
  before(() => {
    pass = passOf("eslint.config.ts");
  });

  test("let a function reach a cyclomatic complexity of 17, and no more", async () => {
    assert.deepEqual(await rulesBroken(pass, LIB_FILE, branching(16)), []);
    for (const path of EVERY_KIND) {
      assert.deepEqual(
        await rulesBroken(pass, path, branching(17)),
        ["complexity"],
        path,
      );
    }
  });

  test("let a file reach 500 lines of code, and no more", async () => {
    assert.deepEqual(await rulesBroken(pass, LIB_FILE, linesOfCode(500)), []);
    for (const path of EVERY_KIND) {
      assert.deepEqual(
        await rulesBroken(pass, path, linesOfCode(501)),
        ["max-lines"],
        path,
      );
    }
  });

  test("count no blank line and no comment among a file's lines", async () => {
    const code = linesOfCode(500).split("\n");
    const padded = [
      ...code.slice(0, 250),
      "",
      "",
      "// A comment.",
      "",
      "/*- Another,",
      " *  of two lines. */",
      ...code.slice(250),
    ];
    assert.equal(padded.length, 506);
    assert.deepEqual(await rulesBroken(pass, LIB_FILE, padded.join("\n")), []);
  });

  test("let no line of code run past 80 columns", async () => {
    const sum = Array.from({ length: 12 }, () => "value").join(" + ");
    const long = `export const total = (value: number): number => ${sum};`;
    assert.ok(long.length > 80);
    for (const path of EVERY_KIND) {
      assert.deepEqual(await rulesBroken(pass, path, long), ["max-len"], path);
    }
  });

  test("let a string, a template literal, a regular expression and a comment run past 80 columns", async () => {
    const words = "a word and ".repeat(9);
    for (const code of [
      `export const text = "${words}";`,
      `export const text = \`${words}\`;`,
      `export const pattern = /${"word ".repeat(18)}/;`,
      `// ${words}\nexport const short = 1;`,
      `/** See https://example.invalid/${"path/".repeat(16)} */\nexport const short = 1;`,
    ]) {
      assert.ok((code.split("\n")[0] ?? "").length > 80);
      assert.deepEqual(await rulesBroken(pass, LIB_FILE, code), [], code);
    }
  });
});

describe("the main pass's TypeScript rules", () => {
  let pass: ESLint;
  before(() => {
    pass = passOf("eslint.config.ts");
  });

  test("refuse any, a non-null assertion, and an array written T[]", async () => {
    for (const [code, rule] of [
      ["export const x: any = 1;", "@typescript-eslint/no-explicit-any"],
      [
        "export function text(x: string | null): string {\n  return x!;\n}",
        "@typescript-eslint/no-non-null-assertion",
      ],
      ["export const x: string[] = [];", "@typescript-eslint/array-type"],
      [
        "export const x: readonly string[] = [];",
        "@typescript-eslint/array-type",
      ],
    ] as const) {
      for (const path of EVERY_KIND) {
        assert.deepEqual(await rulesBroken(pass, path, code), [rule], path);
      }
    }
  });

  test("pass a guard, and an array written Array<T> or ReadonlyArray<T>", async () => {
    const code = [
      "export const x: Array<string> = [];",
      "export const y: ReadonlyArray<string> = [];",
      "export function text(z: string | null): string {",
      '  return z ?? "";',
      "}",
    ].join("\n");
    assert.deepEqual(await rulesBroken(pass, LIB_FILE, code), []);
  });

  test("refuse ==, var, a let that never changes, and a change to a built-in's prototype", async () => {
    for (const [code, rule] of [
      [
        "export const same = (a: number, b: number): boolean => a == b;",
        "eqeqeq",
      ],
      [
        "export const differ = (a: number, b: number): boolean => a != b;",
        "eqeqeq",
      ],
      ["var x = 1;\nexport { x };", "no-var"],
      ["let x = 1;\nexport { x };", "prefer-const"],
      [
        "Array.prototype.first = function first() {\n  return this[0];\n};",
        "no-extend-native",
      ],
    ] as const) {
      assert.deepEqual(await rulesBroken(pass, LIB_FILE, code), [rule], code);
    }
  });

  test("refuse what is declared and never used", async () => {
    assert.deepEqual(await rulesBroken(pass, LIB_FILE, "const unused = 1;"), [
      "@typescript-eslint/no-unused-vars",
    ]);
    assert.deepEqual(
      await rulesBroken(
        pass,
        LIB_FILE,
        "export const first = (_skipped: number, kept: number): number => kept;",
      ),
      [],
    );
  });

  test("refuse an import of a file that is not there, and pass one that is", async () => {
    assert.deepEqual(
      await rulesBroken(
        pass,
        LIB_FILE,
        'import { gone } from "./no-such-module.ts";\nexport const kept = gone;',
      ),
      ["n/no-missing-import"],
    );
    assert.deepEqual(
      await rulesBroken(
        pass,
        LIB_FILE,
        'import { messageOf } from "./error-message.ts";\nexport const kept = messageOf;',
      ),
      [],
    );
  });

  test("warn of a console call that writes no line at a level, outside the tests", async () => {
    const reports = await reportsOf(pass, LIB_FILE, "console.table(1);");
    assert.deepEqual(
      reports.map(({ rule, error }) => ({ rule, error })),
      [{ rule: "no-console", error: false }],
    );
    for (const call of ["log", "warn", "error", "info", "debug"]) {
      assert.deepEqual(
        await rulesBroken(pass, LIB_FILE, `console.${call}(1);`),
        [],
        call,
      );
    }
    assert.deepEqual(
      await rulesBroken(pass, "tests/sample.test.ts", "console.table(1);"),
      [],
    );
  });
});

describe("the main pass's comments", () => {
  let pass: ESLint;
  before(() => {
    pass = passOf("eslint.config.ts");
  });

  test("refuse one that tells the formatter to skip code", async () => {
    const word = ["prettier", "ignore"].join("-");
    for (const code of [
      `// ${word}\nexport const x = 1;`,
      `/* ${word} */\nexport const x = 1;`,
    ]) {
      for (const path of [LIB_FILE, "tests/sample.test.ts"]) {
        assert.deepEqual(
          await rulesBroken(pass, path, code),
          ["no-warning-comments"],
          path,
        );
      }
    }
  });

  test("refuse one that switches off a rule nothing broke, as an error", async () => {
    const code = `// ${DISABLE}-next-line eqeqeq\nexport const x = 1;`;
    for (const path of [LIB_FILE, "tests/sample.test.ts"]) {
      const [report, ...rest] = await reportsOf(pass, path, code);
      assert.deepEqual(rest, []);
      assert.equal(report?.rule, null);
      assert.equal(report?.error, true);
      assert.match(report?.message ?? "", /^Unused eslint-disable directive/);
    }
  });
});

describe("this repository, under the two passes", () => {
  test("has every one of its TypeScript files linted by both", async () => {
    const files = repositoryList().filter((file) => file.endsWith(".ts"));
    assert.ok(files.includes("lib/shutdown.ts"));
    assert.ok(files.includes("scripts/build-page/index.ts"));
    for (const config of [
      "eslint.config.ts",
      "eslint-security.config.ts",
    ] as const) {
      const pass = passOf(config);
      const ignored: Array<string> = [];
      for (const file of files) {
        if (await pass.isPathIgnored(file)) {
          ignored.push(file);
        }
      }
      assert.deepEqual(ignored, [], `${config} leaves out a file`);
    }
  });

  test("has only what a build or a tool writes left out", async () => {
    for (const config of [
      "eslint.config.ts",
      "eslint-security.config.ts",
    ] as const) {
      const pass = passOf(config);
      for (const path of [
        "node_modules/commander/index.js",
        "app/staking/dist/app-0123456789abcdef.js",
        "coverage/lcov-report/sorter.js",
        "tmp/notes.ts",
      ]) {
        assert.equal(await pass.isPathIgnored(path), true, path);
      }
    }
  });

  test("switches no rule off in a comment of a TypeScript file", () => {
    const directive = /\/[/*]+\s*eslint(?:-disable|-enable|\s)/;
    const found = repositoryList()
      .filter((file) => file.endsWith(".ts"))
      .flatMap((file) =>
        repositoryText(file)
          .split("\n")
          .flatMap((line, at) =>
            directive.test(line) ? [`${file}:${at + 1}`] : [],
          ),
      );
    assert.deepEqual(found, []);
  });

  test("counts a warning as a failure, in both passes", () => {
    const scripts = npmScripts();
    assert.equal(scripts["lint:js"], "eslint --max-warnings 0 .");
    assert.equal(
      scripts["audit:security"],
      "eslint --config eslint-security.config.ts --max-warnings 0 .",
    );
    assert.ok((scripts.lint ?? "").split(" ").includes("lint:js"));
    assert.ok((scripts.audit ?? "").split(" ").includes("audit:security"));
  });
});
