/**
 * The command that starts Gofurs del Sol Staking: its options, its
 * help and its version.
 *
 * `buildCommand` declares the command inside a function. So tests can
 * build it afresh and parse several argument lists. `index.ts` runs
 * it.
 *
 * @module
 */
import { Command, InvalidArgumentError } from "commander";

/** What the options parse to. */
export interface StartOptions {
  /** The port to listen on, in place of `server.json`'s. */
  readonly port?: number;
  /** A folder of override files, in place of `config/overrides/`. */
  readonly overrides?: string;
}

/** Text shown after the generated help. */
const HELP_AFTER = `
Starts the app on this computer and prints the address to open in your
browser. The app listens on this computer only; no other machine can
reach it. Ctrl+C stops it.

Settings come from the app's config/defaults/ folder. To change one,
put a file of the same name, holding only what you change, in a folder
of your own and name the folder with --overrides. The User Manual, under
Help in the app, describes each setting.

Examples:
  gofurs-del-sol-staking-fun
  gofurs-del-sol-staking-fun --port 5050
  gofurs-del-sol-staking-fun --overrides ~/gofurs-settings`;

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
 * Declares the command.
 *
 * @param version - The app's version, for `--version`.
 * @returns A fresh command.
 */
export function buildCommand(version: string): Command {
  return new Command("gofurs-del-sol-staking-fun")
    .description(
      "Gofurs del Sol Staking: stake GOFURS, claim rewards and unstake, " +
        "from a page served by this computer.",
    )
    .version(version)
    .option("--port <number>", "listen on this port", parsePort)
    .option("--overrides <folder>", "read setting overrides from this folder")
    .addHelpText("after", HELP_AFTER);
}
