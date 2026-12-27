/**
 * The command that starts Gofurs del Sol Staking Fun: its options, its
 * help and its version.
 *
 * `buildCommand` declares the command inside a function. So tests can
 * build it afresh and parse several argument lists. `index.ts` runs
 * it.
 *
 * @module
 */
import { Command, InvalidArgumentError, Option } from "commander";
import { APP_PACKAGE } from "../../../lib/app-name.ts";

/** What the options parse to. */
export interface StartOptions {
  /** The port to listen on, in place of `server.json`'s. */
  readonly port?: number;
  /** A folder of override files, in place of `config/overrides/`. */
  readonly overrides?: string;
  /**
   * The folder for all that the app writes, in place of its usual ones
   * (`lib/storage/app-folders.ts`).
   */
  readonly data?: string;
  /**
   * Whether the app is opened in the computer's default browser. The
   * desktop icon asks for it.
   */
  readonly open?: boolean;
  /**
   * The file that every line of the log is kept in, in place of its
   * usual one. `true`, when no path was given, asks for the usual one,
   * also where the settings turn it off. The errors are kept beside a
   * file that is named here.
   */
  readonly logFile?: string | true;
  /** Whether the log of the earlier runs is deleted. */
  readonly deletePreExistingLogFile?: boolean;
  /** Whether the log has each small step as well. */
  readonly verbose?: boolean;
}

/** Text shown after the generated help. */
const HELP_AFTER = `
Starts the app on this computer and prints the address to open in your
browser. The app listens on this computer only; no other machine can
reach it. Ctrl+C, or closing its window, stops it.

One copy of the app runs at a time. A start that finds one running says
so, here and in the log, and ends.

With --open, the app opens by itself in your default browser, whether
or not a copy runs already. The icon on your desktop starts it this way.

Settings come from the app's config/defaults/ folder. To change one,
put a file of the same name, holding only what you change, in a folder
of your own and name the folder with --overrides. The User Manual, under
Help in the app, names the main ones, and the project's document
docs/configuration.md every one.

What you set in the app's own Settings menu takes precedence over those.
Your web browser keeps it, and nothing else on this computer does.

What the app writes in its window is also kept in a log file, and the
errors alone in a second one, error.log. The first lines of each start
say where both are. The first file is added to at each start. The second
has the errors since the app last started well. --log-file names another
place for them. With --delete-pre-existing-log-file, the first is begun
anew, once the app runs. With --verbose, it also has each request of the
browser and each request to the chain.

--data names one folder for all that the app writes: the note that it
runs and, in logs, its log files. A copy that has a folder and a port of
its own can run beside another.

Examples:
  gofurs-del-sol-staking-fun
  gofurs-del-sol-staking-fun --open
  gofurs-del-sol-staking-fun --port 5050
  gofurs-del-sol-staking-fun --overrides ~/gofurs-settings
  gofurs-del-sol-staking-fun --data ~/gofurs-data --port 5050
  gofurs-del-sol-staking-fun --log-file ~/gofurs.log --verbose`;

/**
 * Parses `--port`.
 *
 * @param value - The option's value.
 * @returns The port.
 * @throws {InvalidArgumentError} When it is not a port a program may use.
 */
function parsePort(value: string): number {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1024 || port > 65_535) {
    throw new InvalidArgumentError("a port is a number from 1024 to 65535");
  }
  return port;
}

/**
 * Declares the options. `npm run build-and-start` takes them as well
 * (`scripts/build-and-start/cli.ts`).
 *
 * @returns Fresh options, in the order the help lists them.
 */
export function startOptions(): ReadonlyArray<Option> {
  return [
    new Option("--open", "open the app in your default browser"),
    new Option("--port <number>", "listen on this port").argParser(parsePort),
    new Option(
      "--overrides <folder>",
      "read setting overrides from this folder",
    ),
    new Option(
      "--data <folder>",
      "keep all that the app writes in this folder",
    ),
    new Option("--log-file [path]", "keep the log in this file"),
    new Option(
      "--delete-pre-existing-log-file",
      "delete the log of the earlier runs",
    ),
    new Option("-v, --verbose", "log each small step too, such as a request"),
  ];
}

/**
 * Declares the command.
 *
 * @param version - The app's version, for `--version`.
 * @returns A fresh command.
 */
export function buildCommand(version: string): Command {
  const command = new Command(APP_PACKAGE)
    .description(
      "Gofurs del Sol Staking Fun: stake GOFURS, claim rewards and " +
        "unstake, in your web browser.",
    )
    .version(version);
  for (const option of startOptions()) {
    command.addOption(option);
  }
  return command.addHelpText("after", HELP_AFTER);
}
