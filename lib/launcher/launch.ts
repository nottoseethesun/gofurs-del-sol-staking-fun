/**
 * What the installed command does: it starts the app's server in a
 * second Node process that can read TypeScript, passes on the signals
 * that ask it to stop, and ends with the server's exit code.
 *
 * Node reads no TypeScript inside an installed package by itself. So
 * the server's process is started with tsx loaded first. This module
 * holds the decisions; `app/staking/launcher/index.ts` gives it the
 * real process.
 *
 * @module
 */
import { STOP_SIGNALS, exitCodeFor } from "../shutdown.ts";

/** The server's process, as far as the launcher uses it. */
export interface Started {
  /** Sends the process a signal. */
  readonly kill: (signal: NodeJS.Signals) => void;
  /** Hears the process end: its exit code, or the signal that ended it. */
  readonly onExit: (
    listener: (code: number | null, signal: NodeJS.Signals | null) => void,
  ) => void;
  /** Hears that the process could not be started. */
  readonly onError: (listener: (error: Error) => void) => void;
}

/** What the launcher needs from the process it runs in. */
export interface LaunchHost {
  /** Starts Node with these arguments, sharing the terminal. */
  readonly start: (args: ReadonlyArray<string>) => Started;
  /** Hears a signal sent to the launcher. */
  readonly on: (signal: NodeJS.Signals, listener: () => void) => void;
  /** Whether a person's terminal is attached. */
  readonly interactive: boolean;
  /** Sets the launcher's exit code. */
  readonly setExitCode: (code: number) => void;
  /** Writes a line for the person. */
  readonly log: (line: string) => void;
}

/** What to start. */
export interface LaunchPlan {
  /** Where tsx's loader is, as a `file:` address. */
  readonly loader: string;
  /** The server's entry point, as a path. */
  readonly entry: string;
  /** The options the person gave the command. */
  readonly given: ReadonlyArray<string>;
}

/** The exit code when the server could not be started at all. */
export const NOT_STARTED = 1;

/**
 * The arguments Node is started with.
 *
 * @param plan - What to start.
 * @returns tsx loaded first, then the entry point, then the person's
 *   own options, untouched.
 */
export function nodeArguments(plan: LaunchPlan): Array<string> {
  return ["--import", plan.loader, plan.entry, ...plan.given];
}

/**
 * Whether a signal the launcher got is passed on to the server.
 *
 * At a terminal, Ctrl+C reaches every process the command started, the
 * server's among them. Passing it on would make it two, and the server
 * takes a second Ctrl+C as "quit at once". With no terminal, a signal
 * reaches the launcher alone, so it is passed on. A SIGTERM always
 * comes from a program, to one process.
 *
 * @param signal - The signal.
 * @param interactive - Whether a person's terminal is attached.
 * @returns Whether to send it to the server.
 */
export function passesOn(
  signal: NodeJS.Signals,
  interactive: boolean,
): boolean {
  return signal !== "SIGINT" || !interactive;
}

/**
 * The launcher's exit code for how the server ended.
 *
 * @param code - The server's exit code; `null` when a signal ended it.
 * @param signal - That signal; `null` when the server exited by itself.
 * @returns The server's own code, or 128 plus the signal's number.
 */
export function exitCodeOf(
  code: number | null,
  signal: NodeJS.Signals | null,
): number {
  if (code !== null) {
    return code;
  }
  return signal === null ? NOT_STARTED : exitCodeFor(signal);
}

/**
 * Starts the server and stays until it ends.
 *
 * @param plan - What to start.
 * @param host - The process the launcher runs in.
 */
export function launch(plan: LaunchPlan, host: LaunchHost): void {
  const server = host.start(nodeArguments(plan));
  for (const signal of STOP_SIGNALS) {
    host.on(signal, () => {
      if (passesOn(signal, host.interactive)) {
        server.kill(signal);
      }
    });
  }
  server.onExit((code, signal) => {
    host.setExitCode(exitCodeOf(code, signal));
  });
  server.onError((error) => {
    host.log(`[launcher] the app could not be started: ${error.message}`);
    host.setExitCode(NOT_STARTED);
  });
}
