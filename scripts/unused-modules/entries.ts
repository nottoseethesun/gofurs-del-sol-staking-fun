/**
 * The project's entry points, for `npm run lint:unused-modules`. They
 * are the files `knip.json`'s `entry` globs match. They are also each
 * file an npm script runs with tsx or node. Every test is left out.
 * The entry points are those knip starts from, less the tests. knip
 * must count the tests, and this check must not. Some files are
 * started by their path rather than imported. The installed command
 * starts the app's `server/index.ts` that way, and the build bundles
 * the page's `main.ts`. Such a file belongs in `knip.json`'s list,
 * where both checks find it.
 *
 * @module
 */
import { posix } from "node:path";

/** The folder every test and test helper lives in. */
const TESTS = "tests/";

/** The runners an npm script starts a file with. */
const RUNNERS: ReadonlySet<string> = new Set(["tsx", "node"]);

/**
 * A runner's flags whose value is the next word. Each names a module
 * the runner loads before the file, as in `node --import tsx <file>`.
 */
const FLAGS_WITH_A_VALUE: ReadonlySet<string> = new Set([
  "--import",
  "--require",
  "-r",
]);

/** The word by which the shell hands a command its own process. */
const EXEC = /^exec\s+/;

/** The files a runner can start. */
const RUNNABLE = /\.(?:ts|js|mts|mjs)$/;

/** The quotes around a word of a command line. */
const QUOTES = /^["']|["']$/g;

/** A file an npm script runs, and the runner that starts it. */
export interface ScriptRun {
  /** The runner: `tsx`, the command, or `node` itself. */
  readonly runner: string;
  /** The file, as written. */
  readonly file: string;
}

/**
 * Finds the first word that is neither a flag nor a flag's value.
 *
 * @param words - A command's words, after its runner.
 * @returns The word; `undefined` when every word is a flag's.
 */
function firstPlainWord(words: ReadonlyArray<string>): string | undefined {
  let valueNext = false;
  for (const word of words) {
    if (valueNext) {
      valueNext = false;
    } else if (FLAGS_WITH_A_VALUE.has(word)) {
      valueNext = true;
    } else if (!word.startsWith("-")) {
      return word;
    }
  }
  return undefined;
}

/**
 * Finds the files an npm script runs with tsx or node, each with its
 * runner. It reads each command of the script, also one that the shell
 * hands its own process to (`exec`). The file is the first word after
 * the runner and its flags. That word counts only when it names one
 * runnable file. A glob, as the test runner's, names none.
 *
 * @param script - An npm script's command line.
 * @returns Each file, as written, with the runner that starts it.
 */
export function scriptRuns(script: string): Array<ScriptRun> {
  const runs: Array<ScriptRun> = [];
  for (const command of script.split(/&&|\|\||;|\|/)) {
    const words = command
      .trim()
      .replace(EXEC, "")
      .split(/\s+/)
      .map((word) => word.replace(QUOTES, ""));
    const runner = words[0] ?? "";
    if (!RUNNERS.has(runner)) {
      continue;
    }
    const file = firstPlainWord(words.slice(1));
    if (file !== undefined && RUNNABLE.test(file) && !file.includes("*")) {
      runs.push({ runner, file });
    }
  }
  return runs;
}

/**
 * Finds the files an npm script runs with tsx or node.
 *
 * @param script - An npm script's command line.
 * @returns The files, as written.
 */
export function scriptTargets(script: string): Array<string> {
  return scriptRuns(script).map((run) => run.file);
}

/**
 * Lists the project's entry points among the repository's files.
 *
 * @param knipEntries - `knip.json`'s `entry` globs.
 * @param scripts - `package.json`'s scripts.
 * @param files - The repository's files.
 * @returns The entry points, sorted, each a repository file, no test.
 */
export function entryFiles(
  knipEntries: ReadonlyArray<string>,
  scripts: Readonly<Record<string, string>>,
  files: ReadonlyArray<string>,
): Array<string> {
  const known = new Set(files);
  const matched = files.filter((file) =>
    knipEntries.some((glob) => posix.matchesGlob(file, glob)),
  );
  const run = Object.values(scripts)
    .flatMap(scriptTargets)
    .filter((file) => known.has(file));
  return [...new Set([...matched, ...run])]
    .filter((file) => !file.startsWith(TESTS))
    .sort();
}
