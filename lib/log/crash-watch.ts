/**
 * Hears a program crash, and what Node itself warns of, so that the log
 * tells of both.
 *
 * Node ends a program on an error that no code caught, and on a promise
 * that failed with no one to hear it. It prints the error to the
 * terminal, and nowhere else. A terminal that is closed, or that no one
 * looks at, keeps nothing of it. So the watch writes the error to the
 * log first, with its stack, and then ends the program with the exit
 * code Node gives it, 1. Nothing is carried on: after such an error, no
 * one can say what state the program is in.
 *
 * Node prints a warning of its own, such as one about a feature that
 * goes away, to the terminal too. The watch adds it to the files alone,
 * so the terminal does not show it twice.
 *
 * @module
 */
import { messageOf } from "../error-message.ts";
import type { Log } from "./log.ts";

/** The exit code of a program that crashed. */
export const CRASHED = 1;

/** Where a crash and a warning are heard, and how the program ends. */
export interface CrashHost {
  readonly onCrash: (listener: (error: unknown) => void) => void;
  readonly onWarning: (listener: (warning: Error) => void) => void;
  readonly exit: (code: number) => void;
}

/** The process, as a {@link CrashHost}. */
export const CRASHING_PROCESS: CrashHost = {
  onCrash: (listener) => {
    process.on("uncaughtException", listener);
  },
  onWarning: (listener) => {
    process.on("warning", listener);
  },
  exit: (code) => process.exit(code),
};

/** What the watch writes to. */
export interface CrashLogs {
  /** The whole log. */
  readonly log: Log;
  /** The log's files, without the terminal. */
  readonly files: Log;
}

/**
 * Watches for a crash and for Node's warnings, for as long as the
 * program runs.
 *
 * @param logs - Where each is written.
 * @param tag - The program's log tag, such as `staking`.
 * @param host - Where both are heard; the process by default.
 */
export function watchForCrash(
  logs: CrashLogs,
  tag: string,
  host: CrashHost = CRASHING_PROCESS,
): void {
  host.onCrash((error) => {
    logs.log.error(
      `[${tag}] an error that nothing in the app was ready for ended it: ` +
        messageOf(error),
      error,
    );
    host.exit(CRASHED);
  });
  host.onWarning((warning) => {
    logs.files.warn(`[node] ${warning.name}: ${warning.message}`);
  });
}
