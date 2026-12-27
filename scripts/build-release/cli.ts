/**
 * The command behind `npm run build:release`, with its argument, its
 * help and its exit codes.
 *
 * `buildCommand` declares the command inside a function. So tests can
 * build it afresh and parse several argument lists. `index.ts` attaches
 * the work.
 *
 * @module
 */
import { Command } from "commander";

/** Exit codes. */
export const EXIT = {
  /** Both files are made. */
  ok: 0,
  /** Bad arguments. */
  usage: 1,
  /** The tarball could not be made. */
  failed: 2,
} as const;

/** Text shown after the generated help. */
const HELP_AFTER = `
Run it through npm, which builds the app first, without the tokens' logos:
  npm run build:release -- ~/a-new-folder

The tarball holds every file of the repository and what the build made.
The second file holds the tarball's SHA-256 hash, by which a person
verifies it. The README's "From a GitHub Release" installs from the two.

.github/workflows/publish.yml runs this command for each release, and
adds both files to it. It needs GNU tar, which every Linux has. It
publishes nothing.

Exit codes: 0 both files are made, 1 bad arguments, 2 the tarball could
not be made.`;

/**
 * Declares the command.
 *
 * @returns A fresh command.
 */
export function buildCommand(): Command {
  return new Command("build-release")
    .description(
      "Make the two files of a GitHub release: the app as a tarball, and " +
        "the file with its hash.",
    )
    .argument("<folder>", "where to write them; made when it is missing")
    .addHelpText("after", HELP_AFTER);
}
