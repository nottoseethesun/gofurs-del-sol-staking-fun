/**
 * Tests of how `package.json`'s scripts start the programs that shut
 * down in order on Ctrl+C. Those are the programs whose entry point
 * reaches `lib/shutdown.ts`: the app's server, `npm run build:watch`,
 * `npm run build-and-start`, which starts the server, `npm run spec` and
 * `npm run test-install`. Each is started by `node` itself, with tsx
 * loaded into it, so the program is one process. The `tsx` command would
 * put its launcher in front: a second process, which can end before the
 * program does.
 *
 * npm runs a script in a shell, and passes each signal on to it. Some
 * shells end on a SIGTERM and leave the program running, with no window
 * and no one to stop it. So each script says `exec`: the shell hands the
 * program its own process, and what is sent to npm reaches the program.
 * The program takes npm's copy of a Ctrl+C for the one that it has.
 *
 * The tests read `package.json` and the entry points from this
 * repository as text. They load no entry point, and start nothing.
 *
 * @module
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { repositoryFiles } from "../lib/storage/repository-files.ts";
import { scriptRuns } from "../scripts/unused-modules/entries.ts";
import { reachedFrom, type WalkDeps } from "../scripts/unused-modules/walk.ts";
import {
  npmScripts,
  repositoryList,
  repositoryRoot,
  repositoryText,
} from "./helpers/scripts-repository.ts";

/** The module a program that shuts down in order takes. */
const SHUTDOWN = "lib/shutdown.ts";

/** npm scripts: each one's command line, by its name. */
type Scripts = Readonly<Record<string, string>>;

/** An npm script, and the program it starts. */
interface Start {
  /** The script's name. */
  readonly script: string;
  /** The program's entry point, from the repository's root. */
  readonly file: string;
}

/** How the npm scripts start the programs that shut down in order. */
interface Starts {
  /** The scripts that start one with `node` itself. */
  readonly byNode: Array<Start>;
  /** The scripts that start one through the `tsx` command. */
  readonly throughTheLauncher: Array<Start>;
}

/**
 * Reads this repository's files, as the walk reads them.
 *
 * @returns What the walk needs of them.
 */
function repository(): WalkDeps {
  const files = repositoryFiles(repositoryRoot());
  return {
    text: (file) => new TextDecoder().decode(files.read(file)),
    isFile: files.isFile,
  };
}

/**
 * Holds a project in memory.
 *
 * @param files - Each file's text, by its path.
 * @returns What the walk needs of them.
 */
function memory(files: Readonly<Record<string, string>>): WalkDeps {
  return {
    text: (file) => files[file] ?? "",
    isFile: (file) => Object.hasOwn(files, file),
  };
}

/**
 * Sorts the npm scripts that start a program that shuts down in order,
 * by how they start it. Such a program is one whose entry point reaches
 * `lib/shutdown.ts`, by its own import or through a module it imports.
 *
 * @param scripts - The npm scripts.
 * @param deps - Reads the project's files.
 * @returns The scripts that start one with `node` itself, and those
 *   that start one through the `tsx` command.
 */
function startsOf(scripts: Scripts, deps: WalkDeps): Starts {
  const known = new Map<string, boolean>();
  const shutsDownInOrder = (file: string): boolean => {
    const before = known.get(file);
    if (before !== undefined) {
      return before;
    }
    const found = deps.isFile(file) && reachedFrom([file], deps).has(SHUTDOWN);
    known.set(file, found);
    return found;
  };
  const starts: Starts = { byNode: [], throughTheLauncher: [] };
  for (const [name, script] of Object.entries(scripts)) {
    for (const run of scriptRuns(script)) {
      if (!shutsDownInOrder(run.file)) {
        continue;
      }
      const start: Start = { script: name, file: run.file };
      (run.runner === "node" ? starts.byNode : starts.throughTheLauncher).push(
        start,
      );
    }
  }
  return starts;
}

describe("the npm scripts", () => {
  test("start every program that shuts down in order with node itself, as one process", () => {
    const { byNode, throughTheLauncher } = startsOf(npmScripts(), repository());
    assert.deepEqual(throughTheLauncher, []);
    assert.deepEqual(byNode, [
      { script: "start", file: "app/staking/server/index.ts" },
      { script: "build:watch", file: "scripts/build-watch/index.ts" },
      { script: "build-and-start", file: "scripts/build-and-start/index.ts" },
      { script: "test-install", file: "scripts/test-install/index.ts" },
      { script: "spec", file: "scripts/spec/index.ts" },
    ]);
  });

  test("have the shell hand each such program its own process, so that what is sent to npm reaches it", () => {
    const scripts = npmScripts();
    const { byNode } = startsOf(scripts, repository());
    for (const { script, file } of byNode) {
      assert.equal(scripts[script], `exec node --import tsx ${file}`, script);
    }
  });

  test("would be named, were one to start such a program through the tsx command", () => {
    const scripts: Scripts = {
      "through-the-launcher": "tsx app/staking/server/index.ts",
      "after-a-build": "npm run build && tsx scripts/spec/index.ts --model x",
      "by-node": "exec node --import tsx scripts/spec/index.ts",
      "runs-to-its-end": "tsx scripts/unused-modules/index.ts",
      "no-such-file": "tsx scripts/no-such-tool/index.ts",
      "no-file-at-all": "eslint --max-warnings 0 .",
    };
    assert.deepEqual(startsOf(scripts, repository()), {
      byNode: [{ script: "by-node", file: "scripts/spec/index.ts" }],
      throughTheLauncher: [
        { script: "through-the-launcher", file: "app/staking/server/index.ts" },
        { script: "after-a-build", file: "scripts/spec/index.ts" },
      ],
    });
  });

  test("would be named, were the program's entry point to leave its shutdown to a module it imports", () => {
    const project = memory({
      "app/demo/server/index.ts": 'import { run } from "../../../lib/run.ts";',
      "lib/run.ts": 'import { watchForShutdown } from "./shutdown.ts";',
      "lib/shutdown.ts": "export const watchForShutdown = 1;",
      "scripts/tool/index.ts": 'import { other } from "../../lib/other.ts";',
      "lib/other.ts": "export const other = 1;",
    });
    assert.deepEqual(
      startsOf(
        {
          serve: "tsx app/demo/server/index.ts",
          tool: "tsx scripts/tool/index.ts",
        },
        project,
      ),
      {
        byNode: [],
        throughTheLauncher: [
          { script: "serve", file: "app/demo/server/index.ts" },
        ],
      },
    );
  });

  test("run in the shell each system has: naming one would stop them all where it is missing", () => {
    const naming = repositoryList().filter(
      (file) =>
        file.endsWith(".npmrc") &&
        repositoryText(file).includes("script-shell"),
    );
    assert.deepEqual(naming, []);
  });
});
