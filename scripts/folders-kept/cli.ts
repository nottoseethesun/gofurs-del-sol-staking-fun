/**
 * The command behind `npm run test:folders-kept`. Here are the paths it
 * holds the tests to, its help, and its exit codes.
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
  /** The tests passed, and left every kept path as it was. */
  ok: 0,
  /** Bad arguments. */
  usage: 1,
  /** A test failed, or the tests ran too little of the code. */
  failed: 2,
  /** The tests passed, but changed a kept path; each change is named. */
  changed: 3,
} as const;

/** A path no test may change. */
export interface KeptPath {
  /** The path, from the repository's root. */
  readonly path: string;
  /** The entries within it that are left out of the comparison. */
  readonly skip: ReadonlyArray<string>;
}

/**
 * The paths no test may change. `config/` is the shipped defaults, with
 * this machine's overrides.
 */
export const KEPT: ReadonlyArray<KeptPath> = [{ path: "config", skip: [] }];

/** The npm script that runs the tests. */
export const TESTS = "test:coverage";

/** Text shown after the generated help. */
const HELP_AFTER = `
Runs the tests, npm run ${TESTS}, then compares what config/ held
before them with what it holds after. A test points the code at a temp
folder of its own, and never writes config/, even to put it back: such a
write fails the run, naming each file made, removed or written.

Run it through npm, alone or as part of npm run check:
  npm run test:folders-kept

Exit codes: 0 the tests passed and changed nothing kept, 1 bad
arguments, 2 a test failed or the tests ran too little of the code, 3 the
tests passed but changed what is kept.`;

/**
 * Declares the command. It takes no arguments.
 *
 * @returns A fresh command.
 */
export function buildCommand(): Command {
  return new Command("folders-kept")
    .description("Run the tests, and fail when they change config/.")
    .addHelpText("after", HELP_AFTER);
}
