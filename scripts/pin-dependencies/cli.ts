/**
 * The command behind `prepublishOnly`, which npm runs by itself before
 * it packs the app to publish it. Here are its help and its exit codes.
 *
 * `buildCommand` declares the command inside a function. So tests can
 * build it afresh and read its help. `index.ts` attaches the files.
 *
 * @module
 */
import { Command } from "commander";

/** Exit codes. */
export const EXIT = {
  /** `package.json` names the exact versions. */
  ok: 0,
  /** Bad arguments. */
  usage: 1,
  /** What is installed is not what the lock file has. */
  notAsLocked: 2,
} as const;

/** Text shown after the generated help. */
const HELP_AFTER = `
A person who installs the app from npm gets the exact version of every
package that it was tested with: those of package-lock.json. npm puts no
such file into a package, so package.json has to name them. npm runs this
by itself before npm publish and npm stage publish.

It changes package.json, and that is for publishing alone: never commit
it. To bring the ranges back:
  git checkout package.json

Exit codes: 0 package.json names the exact versions, 1 bad arguments, 2
node_modules holds other versions than package-lock.json has; npm ci puts
that right.`;

/**
 * Declares the command. It takes no arguments.
 *
 * @returns A fresh command.
 */
export function buildCommand(): Command {
  return new Command("pin-dependencies")
    .description(
      "Write the exact versions of package-lock.json into package.json.",
    )
    .addHelpText("after", HELP_AFTER);
}
