/**
 * The command behind `npm run test-install`: its argument, its options,
 * its help, and its exit codes; and which installs a run tests.
 *
 * `buildCommand` declares the command inside a function. So tests can
 * build it afresh and parse several argument lists. `index.ts` attaches
 * the test itself.
 *
 * @module
 */
import { Argument, Command, Option } from "commander";
import { SYSTEM_NAMES, SYSTEMS, type SystemName } from "./systems.ts";

/** The ways to install the app, in the README's order. */
export const WAYS = ["npm", "release", "git"] as const;

/**
 * A way to install the app: from npm, from the download of a GitHub
 * release, or from source with git.
 */
export type Way = (typeof WAYS)[number];

/** One install that a run tests, in a container of its own. */
export interface Install {
  /** The system it is done on. */
  readonly system: SystemName;
  /** The way. */
  readonly way: Way;
}

/** What the options parse to. */
export interface TestInstallOptions {
  /** The one system to install on. */
  readonly system?: SystemName;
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
 * Lists the installs that a run tests: each way on each system, or the
 * ones that were asked for.
 *
 * @param way - The one way asked for, if any.
 * @param options - What the command was given.
 * @returns The installs, in the order they are tested.
 */
export function installsOf(
  way: Way | undefined,
  { system }: TestInstallOptions,
): ReadonlyArray<Install> {
  const systems = system === undefined ? SYSTEM_NAMES : [system];
  const ways = way === undefined ? WAYS : [way];
  return systems.flatMap((one) =>
    ways.map((other) => ({ system: one, way: other })),
  );
}

/**
 * Names an install, as the test's log tells of it.
 *
 * @param install - The install.
 * @returns Its name, such as `npm on Ubuntu 24.04`.
 */
export function titleOf({ system, way }: Install): string {
  return `${way} on ${SYSTEMS[system].title}`;
}

/**
 * Names the container that an install is tested in. The test deletes only
 * containers of these names.
 *
 * @param install - The install.
 * @returns The name.
 */
export function containerFor({ system, way }: Install): string {
  return `gofurs-del-sol-install-test-${system}-${way}`;
}

/**
 * Writes the text shown after the generated help.
 *
 * @returns The text.
 */
function helpAfter(): string {
  return `
Creates a new LXD container of a stock Linux system, with nothing else on
it, and installs the app there as a person would: it types the README's
own commands for that system. Then it starts the app by its command and
by its desktop icon, asks for the page and for the pool's figures, stops
it with Ctrl+C, and looks at its logs. An app from npm or from source is
also updated, and one from npm is removed again. Each install gets a
container of its own, which is deleted at the end:
  ${installsOf(undefined, {}).map(containerFor).join("\n  ")}
With --keep they stay until the next run, which deletes them first. So
one run at a time: a second would delete the first one's containers.

The systems, by the name that --system takes:
  ${SYSTEM_NAMES.map((name) => `${name.padEnd(11)}${SYSTEMS[name].title}`).join("\n  ")}
Without --system it tries each in turn. Ubuntu is for the README's steps
with apt, and the two of Red Hat's kind are for its steps with dnf.

What is installed is this working copy, uncommitted changes included. A
stand-in for npm's registry hands it to npm, and a stand-in for GitHub to
git. The two files of a release are made from it. So the README's commands
need no change. With --published, npm and GitHub hand out what they have.

It needs Linux with LXD, set up by lxd init, for a user in the group lxd.
It needs the internet, and a few minutes. It is no part of the gate.

Examples:
  npm run test-install
  npm run test-install -- npm
  npm run test-install -- release --system ubuntu
  npm run test-install -- --system almalinux
  npm run test-install -- git --system ubuntu --keep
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
        "the way to install it; without one, each, one after the other",
      ).choices(WAYS),
    )
    .addOption(
      new Option(
        "--system <name>",
        "the system to install it on; without one, each, one after the other",
      ).choices(SYSTEM_NAMES),
    )
    .option("--keep", "keep each container, to look into it afterward")
    .option("--published", "install what npm and GitHub hand out now")
    .addHelpText("after", helpAfter());
}
