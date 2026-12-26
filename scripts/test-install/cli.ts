/**
 * The command behind `npm run test-install`: its argument, its options,
 * its help, and its exit codes.
 *
 * `buildCommand` declares the command inside a function. So tests can
 * build it afresh and parse several argument lists. `index.ts` attaches
 * the test itself.
 *
 * @module
 */
import { Argument, Command } from "commander";

/** The two ways to install the app, in the README's order. */
export const WAYS = ["npm", "git"] as const;

/** A way to install the app: from npm, or from source with git. */
export type Way = (typeof WAYS)[number];

/** What the options parse to. */
export interface TestInstallOptions {
  /** Whether each container stays once its test is over. */
  readonly keep?: boolean;
  /** Whether what npm and GitHub hand out is installed. */
  readonly published?: boolean;
}

/** Exit codes. A run stopped by Ctrl+C exits with 130. */
export const EXIT = {
  /** Every check held. */
  ok: 0,
  /** Bad arguments, or no LXD here: nothing was tested. */
  notRun: 1,
  /** A step or a check failed, or a container could not be deleted. */
  failed: 2,
} as const;

/**
 * Names the container that a way is tested in. The test deletes only
 * containers of these names.
 *
 * @param way - The way.
 * @returns The name.
 */
export function containerFor(way: Way): string {
  return `gofurs-del-sol-install-test-${way}`;
}

/**
 * Writes the text shown after the generated help.
 *
 * @returns The text.
 */
function helpAfter(): string {
  return `
Creates a new LXD container of stock Ubuntu, with nothing else on it, and
installs the app there as a person would: it types the README's own
commands. Then it starts the app by its command and by its desktop icon,
asks for the page and for the pool's figures, stops it with Ctrl+C, looks
at its logs, and updates it. An app from npm is also removed again. Each
way gets a container of its own, which is deleted at the end:
  ${WAYS.map(containerFor).join("\n  ")}
With --keep they stay until the next run, which deletes them first. So
one run at a time: a second would delete the first one's containers.

What is installed is this working copy, uncommitted changes included. A
stand-in for npm's registry hands it to npm, and a stand-in for GitHub to
git, so the README's commands need no change. With --published, npm and
GitHub hand out what they have.

It needs Linux with LXD, set up by lxd init, for a user in the group lxd.
It needs the internet, and a few minutes. It is no part of the gate.

Examples:
  npm run test-install
  npm run test-install -- npm
  npm run test-install -- git --keep
  npm run test-install -- --published

Exit codes: ${EXIT.ok} every check held, ${EXIT.notRun} bad arguments or no LXD here, ${EXIT.failed} a step or
a check failed, or a container could not be deleted.`;
}

/**
 * Declares the command.
 *
 * @returns A fresh command.
 */
export function buildCommand(): Command {
  return new Command("test-install")
    .description(
      "Install the app on a new computer, as the README says, and check " +
        "that it works.",
    )
    .addArgument(
      new Argument(
        "[way]",
        "the way to install it; without one, both, one after the other",
      ).choices(WAYS),
    )
    .option("--keep", "keep each container, to look into it afterward")
    .option("--published", "install what npm and GitHub hand out now")
    .addHelpText("after", helpAfter());
}
