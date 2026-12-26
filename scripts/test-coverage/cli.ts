/**
 * The command behind `npm run test:coverage`: which code it counts, the
 * least the tests must run of it, its help, and its exit codes.
 *
 * `buildCommand` declares the command inside a function. So tests can
 * build it afresh and read its help. `index.ts` attaches the run of the
 * tests.
 *
 * @module
 */
import { Command } from "commander";

/** Exit codes. */
export const EXIT = {
  /** The tests passed, and ran enough of the code. */
  ok: 0,
  /** Bad arguments. */
  usage: 1,
  /** A test failed. Nothing was measured. */
  failed: 2,
  /** The tests passed, and ran too little of the code. */
  low: 3,
} as const;

/**
 * The least share of the code's lines the tests must run, in percent.
 * A developer's own run is to stay a point above it, since two
 * versions of Node.js can count a little differently
 * (docs/claude/CLAUDE-BEST-PRACTICES.md, "Coverage").
 */
export const FLOOR = 80;

/** The folders whose code is counted, from the repository's root. */
export const COUNTED: ReadonlyArray<string> = ["app", "lib", "scripts"];

/**
 * The files in them that hold types alone. Nothing in such a file can
 * run, so none of its lines is counted. A test holds the list to the
 * files.
 */
export const TYPES_ALONE: ReadonlyArray<string> = [
  "lib/staking/view-types.ts",
  "scripts/test-install/trial.ts",
];

/** Text shown after the generated help. */
const HELP_AFTER = `
Runs the tests, npm run test, and measures how many of the lines of
app/, lib/ and scripts/ they ran, in every program they start. A file
that no test loads counts, with none of its lines run. A comment or a
blank line of a loaded file counts as run, as with c8, unless it is
inside a function that never ran. A run under ${FLOOR}% fails.
coverage/report.txt then names, file by file, the lines that never ran.
While it runs, coverage/raw/ holds some hundreds of megabytes, which it
removes at its end.

Run it through npm, as part of npm run check, which runs it by
npm run test:folders-kept:
  npm run test:coverage

Exit codes: 0 the tests passed and ran enough, 1 bad arguments, 2 a test
failed, 3 the tests passed and ran too little.`;

/**
 * Says whether a file's lines are counted.
 *
 * @param file - The file's path from the repository's root.
 * @returns `true` for the project's TypeScript that can run.
 */
export function isCounted(file: string): boolean {
  return (
    COUNTED.some((folder) => file.startsWith(`${folder}/`)) &&
    file.endsWith(".ts") &&
    !file.endsWith(".d.ts") &&
    !TYPES_ALONE.includes(file)
  );
}

/**
 * Declares the command. It takes no arguments.
 *
 * @returns A fresh command.
 */
export function buildCommand(): Command {
  return new Command("test-coverage")
    .description("Run the tests, and fail when they run too little code.")
    .addHelpText("after", HELP_AFTER);
}
