/**
 * Tests of the check behind `npm run lint:unused-modules`
 * (`scripts/unused-modules/`): that the app's entry points reach every
 * module of its own code. They cover the imports TypeScript's scanner
 * reads, how a relative one resolves, the walk, and a module only its
 * tests load, named as unused. Most projects here are held in memory.
 * One is a small tree of files in a temp folder. The entry points have
 * tests of their own (`unused-modules-entries.test.ts`).
 *
 * @module
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { repositoryFiles } from "../lib/storage/repository-files.ts";
import { EXIT, buildCommand } from "../scripts/unused-modules/cli.ts";
import {
  MODULE_ROOTS,
  isAppModule,
  unusedModules,
} from "../scripts/unused-modules/unused.ts";
import {
  reachedFrom,
  resolvedSpecifier,
  specifiersOf,
  type WalkDeps,
} from "../scripts/unused-modules/walk.ts";
import { onOneLine, runCommand } from "./helpers/scripts-command.ts";
import { tempFolder } from "./helpers/scripts-temp-folder.ts";

/**
 * A project held in memory.
 *
 * @param files - Each file's text, by its path.
 * @returns What the walk reads of it, and each file it read.
 */
function memoryFiles(
  files: Readonly<Record<string, string>>,
): WalkDeps & { readonly read: Array<string> } {
  const read: Array<string> = [];
  return {
    read,
    text: (file) => {
      read.push(file);
      return files[file] ?? "";
    },
    isFile: (file) => Object.hasOwn(files, file),
  };
}

describe("the imports of a file", () => {
  test("are its imports, type imports, exports from another file, and imports made while it runs", () => {
    const found = specifiersOf(
      [
        'import { a } from "./a.ts";',
        'import type { B } from "../b.ts";',
        'export { c } from "./c.ts";',
        'export * from "./star.ts";',
        'const d = await import("./d.ts");',
        'import "./side-effect.ts";',
        'import { readFile } from "node:fs";',
        'import { Command } from "commander";',
      ].join("\n"),
    );
    assert.deepEqual(found, [
      "./a.ts",
      "../b.ts",
      "./c.ts",
      "./star.ts",
      "./d.ts",
      "./side-effect.ts",
      "node:fs",
      "commander",
    ]);
  });

  test("are not what a comment or a string only mentions, nor a path worked out while it runs", () => {
    const found = specifiersOf(
      [
        '// import { no } from "./in-a-comment.ts";',
        "/* export * from './in-a-block.ts'; */",
        'const text = "see ./in-a-string.ts";',
        "const later = await import(name);",
      ].join("\n"),
    );
    assert.deepEqual(found, []);
  });

  test("are none in a file that imports nothing", () => {
    assert.deepEqual(specifiersOf("export const n = 1;"), []);
    assert.deepEqual(specifiersOf(""), []);
  });
});

describe("the file a relative import names", () => {
  const { isFile } = memoryFiles({
    "lib/x/z.ts": "",
    "lib/w.ts": "",
    "lib/v/index.ts": "",
    "lib/both.ts": "",
    "lib/both/index.ts": "",
    "lib/data.json": "",
  });

  test("is found from the importing file's folder", () => {
    assert.equal(
      resolvedSpecifier("lib/x/y.ts", "./z.ts", isFile),
      "lib/x/z.ts",
    );
    assert.equal(
      resolvedSpecifier("lib/x/y.ts", "../w.ts", isFile),
      "lib/w.ts",
    );
    assert.equal(
      resolvedSpecifier("lib/x/y.ts", "./../x/./z.ts", isFile),
      "lib/x/z.ts",
    );
    assert.equal(
      resolvedSpecifier("lib/a.ts", "./data.json", isFile),
      "lib/data.json",
    );
  });

  test("is the path, then the path with .ts, then its index.ts", () => {
    assert.equal(resolvedSpecifier("lib/x/y.ts", "../w", isFile), "lib/w.ts");
    assert.equal(
      resolvedSpecifier("lib/x/y.ts", "../v", isFile),
      "lib/v/index.ts",
    );
    assert.equal(
      resolvedSpecifier("lib/x/y.ts", "../both", isFile),
      "lib/both.ts",
    );
  });

  test("is nothing for a package, or a built-in module", () => {
    assert.equal(resolvedSpecifier("lib/x/y.ts", "commander", isFile), null);
    assert.equal(resolvedSpecifier("lib/x/y.ts", "node:fs", isFile), null);
    assert.equal(resolvedSpecifier("lib/x/y.ts", "lib/w.ts", isFile), null);
  });

  test("is nothing for a path that names no file, in the repository or above it", () => {
    assert.equal(resolvedSpecifier("lib/x/y.ts", "./gone.ts", isFile), null);
    assert.equal(resolvedSpecifier("lib/w.ts", "../../w.ts", isFile), null);
  });
});

describe("the walk from the entry points", () => {
  test("reaches every file an entry point imports, at any remove, and no other", () => {
    const deps = memoryFiles({
      "app/a/server/index.ts": 'import { m } from "../../../lib/m.ts";',
      "lib/m.ts": 'import { n } from "./n.ts";',
      "lib/n.ts": "export const n = 1;",
      "lib/o.ts": 'import { m } from "./m.ts";',
    });
    assert.deepEqual([...reachedFrom(["app/a/server/index.ts"], deps)].sort(), [
      "app/a/server/index.ts",
      "lib/m.ts",
      "lib/n.ts",
    ]);
  });

  test("ends, though two files import each other, and reads each file once", () => {
    const deps = memoryFiles({
      "lib/a.ts": 'import "./b.ts"; import "./c.ts";',
      "lib/b.ts": 'import "./a.ts"; import "./c.ts";',
      "lib/c.ts": 'import "./a.ts";',
    });
    const reached = reachedFrom(["lib/a.ts", "lib/a.ts"], deps);
    assert.deepEqual([...reached].sort(), ["lib/a.ts", "lib/b.ts", "lib/c.ts"]);
    assert.deepEqual([...deps.read].sort(), [
      "lib/a.ts",
      "lib/b.ts",
      "lib/c.ts",
    ]);
  });

  test("reaches a file that is no TypeScript, and does not read it for imports", () => {
    const deps = memoryFiles({
      "lib/a.ts": 'import data from "./data.json"; import "./old.js";',
      "lib/data.json": '{ "import": "./never.ts" }',
      "lib/old.js": 'import "./never.ts";',
      "lib/never.ts": "",
    });
    const reached = reachedFrom(["lib/a.ts"], deps);
    assert.deepEqual([...reached].sort(), [
      "lib/a.ts",
      "lib/data.json",
      "lib/old.js",
    ]);
    assert.deepEqual(deps.read, ["lib/a.ts"]);
  });

  test("passes over a package, and an import of a file that is not there", () => {
    const deps = memoryFiles({
      "lib/a.ts": 'import "commander"; import "./gone.ts"; import "./b.ts";',
      "lib/b.ts": "",
    });
    assert.deepEqual([...reachedFrom(["lib/a.ts"], deps)].sort(), [
      "lib/a.ts",
      "lib/b.ts",
    ]);
  });

  test("reaches nothing from no entry point", () => {
    assert.equal(reachedFrom([], memoryFiles({ "lib/a.ts": "" })).size, 0);
  });
});

describe("a module of the app's own code", () => {
  test("is a TypeScript file under lib/, app/ or scripts/", () => {
    assert.deepEqual(MODULE_ROOTS, ["lib", "app", "scripts"]);
    for (const file of [
      "lib/x.ts",
      "lib/deep/down/x.ts",
      "app/a/ui/main.ts",
      "app/a/ui/view.tsx",
      "scripts/spec/index.ts",
      "scripts/tool/load.mts",
    ]) {
      assert.equal(isAppModule(file), true, file);
    }
  });

  test("is no declaration file, no test, no file at the root, and no other kind of file", () => {
    for (const file of [
      "lib/x.d.ts",
      "types/package.d.ts",
      "tests/helpers/x.ts",
      "tests/x.test.ts",
      "eslint.config.ts",
      "library/x.ts",
      "lib/x.js",
      "lib/data.json",
      "app/a/ui/index.html",
    ]) {
      assert.equal(isAppModule(file), false, file);
    }
  });
});

describe("the modules no entry point reaches", () => {
  test("are named: one only its tests load, and one nothing loads", () => {
    const files: Record<string, string> = {
      "app/a/server/index.ts": 'import { used } from "../../../lib/used.ts";',
      "lib/used.ts": "export const used = 1;",
      "lib/only-tested.ts": "export const tested = 1;",
      "lib/alone.ts": "export const alone = 1;",
      "tests/only-tested.test.ts":
        'import { tested } from "../lib/only-tested.ts";',
      "types/package.d.ts": "declare module 'x';",
    };
    const { checked, unused } = unusedModules({
      files: Object.keys(files).sort(),
      knipEntries: ["app/*/server/index.ts", "tests/*.test.ts"],
      scripts: {},
      ...memoryFiles(files),
    });
    assert.deepEqual(checked, [
      "app/a/server/index.ts",
      "lib/alone.ts",
      "lib/only-tested.ts",
      "lib/used.ts",
    ]);
    assert.deepEqual(unused, ["lib/alone.ts", "lib/only-tested.ts"]);
  });

  test("are none when the entry points reach every module", () => {
    const files: Record<string, string> = {
      "scripts/tool/index.ts": 'import "./cli.ts";',
      "scripts/tool/cli.ts": 'import type { T } from "../../lib/t.ts";',
      "lib/t.ts": "export type T = 1;",
    };
    const { checked, unused } = unusedModules({
      files: Object.keys(files).sort(),
      knipEntries: [],
      scripts: { tool: "tsx scripts/tool/index.ts" },
      ...memoryFiles(files),
    });
    assert.equal(checked.length, 3);
    assert.deepEqual(unused, []);
  });

  test("are found in a tree of files on the disk, as the check reads the repository", async () => {
    const folder = await tempFolder("unused-modules");
    try {
      const tree: Readonly<Record<string, string>> = {
        "app/demo/server/index.ts":
          'import { Command } from "commander";\nimport { used } from "../../../lib/used.ts";\n',
        "app/demo/ui/main.ts":
          'import type { Shape } from "../../../lib/shape.ts";\nexport const panel = import("./panel.ts");\n',
        "app/demo/ui/panel.ts": 'export { deep } from "../../../lib/deep";\n',
        "lib/used.ts": 'import "./chain-a.ts";\nexport const used = 1;\n',
        "lib/chain-a.ts": 'import "./chain-b.ts";\n',
        "lib/chain-b.ts": 'import "./chain-a.ts";\n',
        "lib/shape.ts": "export type Shape = 1;\n",
        "lib/deep/index.ts": "export const deep = 1;\n",
        "lib/only-tested.ts": "export const tested = 1;\n",
        "lib/orphan/alone.ts": 'import "../used.ts";\n',
        "lib/types.d.ts": "declare module 'x';\n",
        "scripts/tool/index.ts": 'import "./cli.ts";\n',
        "scripts/tool/cli.ts": "export const cli = 1;\n",
        "scripts/stray/index.ts": 'import "../tool/cli.ts";\n',
        "tests/only-tested.test.ts": 'import "../lib/only-tested.ts";\n',
        "README.md": "# A small project\n",
      };
      for (const [file, text] of Object.entries(tree)) {
        await folder.write(file, text);
      }
      const repository = repositoryFiles(folder.path);
      const files = folder.files();
      assert.deepEqual(files, Object.keys(tree).sort());
      const { checked, unused } = unusedModules({
        files,
        knipEntries: ["app/*/server/index.ts", "app/*/ui/main.ts"],
        scripts: {
          tool: "tsx scripts/tool/index.ts",
          test: 'tsx --test "tests/**/*.test.ts"',
        },
        text: (file) => new TextDecoder().decode(repository.read(file)),
        isFile: repository.isFile,
      });
      assert.deepEqual(checked, [
        "app/demo/server/index.ts",
        "app/demo/ui/main.ts",
        "app/demo/ui/panel.ts",
        "lib/chain-a.ts",
        "lib/chain-b.ts",
        "lib/deep/index.ts",
        "lib/only-tested.ts",
        "lib/orphan/alone.ts",
        "lib/shape.ts",
        "lib/used.ts",
        "scripts/stray/index.ts",
        "scripts/tool/cli.ts",
        "scripts/tool/index.ts",
      ]);
      assert.deepEqual(unused, [
        "lib/only-tested.ts",
        "lib/orphan/alone.ts",
        "scripts/stray/index.ts",
      ]);
    } finally {
      await folder.dispose();
    }
  });
});

describe("the command of npm run lint:unused-modules", () => {
  test("has an exit code for every module reached, for bad arguments, and for a module not reached", () => {
    assert.deepEqual(EXIT, { ok: 0, usage: 1, unused: 2 });
  });

  test("its help says what it walks, what to do about a module it names, and its exit codes", async () => {
    const run = await runCommand(buildCommand(), ["--help"]);
    assert.equal(run.exitCode, 0);
    assert.equal(run.stderr, "");
    const help = onOneLine(run.stdout);
    for (const phrase of [
      "Usage: unused-modules [options]",
      "Name each module of the app's code no entry point reaches.",
      "names each module under lib/, app/ or scripts/ the walk does not reach",
      "Wire such a module in, or delete it.",
      "A file the app starts by its path belongs in knip.json's entry list.",
      "npm run lint:unused-modules",
      "Exit codes: 0 every module reached, 1 bad arguments or an unreadable knip.json or package.json, 2 a module no entry point reaches.",
    ]) {
      assert.ok(help.includes(phrase), `the help says: ${phrase}`);
    }
  });

  test("takes no option and no argument of its own", async () => {
    for (const args of [["--fix"], ["lib"]]) {
      let checked = 0;
      const command = buildCommand().action(() => {
        checked += 1;
      });
      const run = await runCommand(command, args);
      assert.equal(run.exitCode, EXIT.usage, args.join(" "));
      assert.equal(checked, 0);
      assert.match(run.stderr, /^error: /);
    }
  });
});
