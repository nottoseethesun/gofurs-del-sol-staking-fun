/**
 * The command behind `npm run lint:unused-modules`: what it is for, its
 * help, and its exit codes.
 *
 * `buildCommand` declares the command inside a function. So tests can
 * build it afresh and read its help. `index.ts` attaches the check.
 *
 * @module
 */
import { Command } from "commander";

/** Exit codes. */
export const EXIT = {
  /** The entry points reach every module of the project's own code. */
  ok: 0,
  /** Bad arguments, or a project file that cannot be read. */
  usage: 1,
  /** A module is reached by no entry point; each one is named. */
  unused: 2,
} as const;

/** Text shown after the generated help. */
const HELP_AFTER = `
Walks the imports from the app's entry points, the files knip.json's
entry list matches and those the npm scripts run with tsx or node, the
tests left out, and names each module under lib/, app/ or
scripts/ the walk does not reach. knip counts the tests as entry points,
so a module only its own tests load passes knip, though no part of the
app can run it. Wire such a module in, or delete it. A file the app
starts by its path belongs in knip.json's entry list.

Run it through npm, alone or as part of npm run lint:
  npm run lint:unused-modules

Exit codes: 0 every module reached, 1 bad arguments or an unreadable
knip.json or package.json, 2 a module no entry point reaches.`;

/**
 * Declares the command. It takes no arguments.
 *
 * @returns A fresh command.
 */
export function buildCommand(): Command {
  return new Command("unused-modules")
    .description("Name each module of the app's code no entry point reaches.")
    .addHelpText("after", HELP_AFTER);
}
