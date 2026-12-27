/**
 * What the installed command does: it starts the app's server in a
 * second Node process that can read TypeScript, passes on the signals
 * that ask it to stop, and ends with the server's exit code.
 *
 * Node reads no TypeScript inside an installed package by itself. So
 * the server's process is started with tsx loaded first. This module
 * holds the decisions; `process-host.ts` gives it the real process.
 *
 * `npm run build-and-start` starts the server the same way, once the
 * build has run to its end ({@link runToEnd}).
 *
 * The desktop icon starts the same command, with {@link OPEN_OPTION},
 * in a window of its own. Such a window closes as soon as its program
 * ends. So when the app ends with a problem, the launcher keeps the
 * window open until the person has read why.
 *
 * The server writes the app's logs itself. The one thing it cannot tell
 * is that it was cut short from outside, as when the computer runs out
 * of memory. The launcher says that in the window.
 *
 * @module
 */
import { messageOf } from "../error-message.ts";
import type { Log } from "../log/log.ts";
import { STOP_SIGNALS, exitCodeFor } from "../shutdown.ts";
import { OPEN_OPTION } from "./open-option.ts";

/** A process that was started, as far as the launcher uses it. */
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

/** Where the launcher runs. */
export interface LaunchPlace {
  /** Whether a person can type in the window it runs in. */
  readonly interactive: boolean;
  /** Whether the system is Windows. */
  readonly windows: boolean;
}

/** What the launcher needs from the process it runs in. */
export interface LaunchHost extends LaunchPlace {
  /** Starts Node with these arguments, sharing the terminal. */
  readonly start: (args: ReadonlyArray<string>) => Started;
  /** Hears a signal sent to the launcher. */
  readonly on: (signal: NodeJS.Signals, listener: () => void) => void;
  /** Stops hearing it, so that the signal ends the launcher again. */
  readonly off: (signal: NodeJS.Signals, listener: () => void) => void;
  /** Stays until the person presses Enter in the window. */
  readonly waitForEnter: () => void;
  /** Sets the launcher's exit code. */
  readonly setExitCode: (code: number) => void;
  /** The launcher's own lines, for the person. */
  readonly log: Log;
}

/** What to start. */
export interface LaunchPlan {
  /**
   * Finds tsx's loader, as a `file:` address. It fails when the app's
   * install is damaged.
   */
  readonly loader: () => string;
  /** The program's entry point, as a path. */
  readonly entry: string;
  /** The options the person gave it. */
  readonly given: ReadonlyArray<string>;
}

/** The exit code when the server could not be started at all. */
export const NOT_STARTED = 1;

/** What the launcher says before it waits for Enter. */
export const WINDOW_HELD =
  "[launcher] the app has ended, and the lines above say why. Press " +
  "Enter to close this window.";

/**
 * The arguments Node is started with.
 *
 * @param plan - What to start.
 * @returns tsx loaded first, then the entry point, and the person's own
 *   options, untouched.
 * @throws When tsx cannot be found.
 */
export function nodeArguments(plan: LaunchPlan): Array<string> {
  return ["--import", plan.loader(), plan.entry, ...plan.given];
}

/**
 * The launcher's exit code for how a program that it started ended.
 *
 * @param code - The program's exit code; `null` when a signal ended it.
 * @param signal - That signal; `null` when the program exited by itself.
 * @returns The program's own code, or 128 plus the signal's number.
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
 * Whether the window stays open once the app has ended.
 *
 * It does for the desktop icon's window, when the app ended with a
 * problem. An app that the person stopped, or that had nothing more to
 * do, leaves nothing to read. At a terminal of the person's own, the
 * lines stay by themselves.
 *
 * @param given - The options the command was given.
 * @param exit - The launcher's exit code.
 * @param interactive - Whether a person can type in the window.
 * @returns Whether to wait for the person.
 */
export function holdsWindow(
  given: ReadonlyArray<string>,
  exit: number,
  interactive: boolean,
): boolean {
  const stopped = STOP_SIGNALS.map(exitCodeFor);
  return (
    interactive &&
    given.includes(OPEN_OPTION) &&
    exit !== 0 &&
    !stopped.includes(exit)
  );
}

/**
 * Runs a program that ends by itself, and waits for its end.
 *
 * @param plan - What to run.
 * @param host - What starts it.
 * @returns Its exit code, as {@link exitCodeOf} gives it.
 * @throws When it could not be started.
 */
export async function runToEnd(
  plan: LaunchPlan,
  host: Pick<LaunchHost, "start">,
): Promise<number> {
  const started = host.start(nodeArguments(plan));
  return new Promise((resolve, reject) => {
    started.onExit((code, signal) => {
      resolve(exitCodeOf(code, signal));
    });
    started.onError(reject);
  });
}

/**
 * Starts the server's process.
 *
 * @param plan - What to start.
 * @param host - The process the launcher runs in.
 * @returns The process; `null` when it could not be started, and the
 *   person was told.
 */
function startServer(plan: LaunchPlan, host: LaunchHost): Started | null {
  try {
    return host.start(nodeArguments(plan));
  } catch (error) {
    host.log.error(couldNotStart(error), error);
    return null;
  }
}

/**
 * Says that the app could not be started.
 *
 * @param error - Why.
 * @returns The line.
 */
function couldNotStart(error: unknown): string {
  return `[launcher] the app could not be started: ${messageOf(error)}`;
}

/**
 * Starts the server and stays until it ends.
 *
 * Each signal that asks for a stop is passed on to the server, since it
 * may have reached the launcher alone. After a Ctrl+C in a terminal the
 * server has it already, and takes the two as one request
 * (`lib/shutdown.ts`). On Windows none is passed on. Windows tells every
 * program of the window by itself, and a signal from one program there
 * ends another at once.
 *
 * @param plan - What to start.
 * @param host - The process the launcher runs in.
 */
export function launch(plan: LaunchPlan, host: LaunchHost): void {
  /*- Whether the person, or their system, has asked for a stop. */
  let stopAsked = false;
  const server = startServer(plan, host);
  const listeners = STOP_SIGNALS.map(
    (signal) =>
      [
        signal,
        () => {
          stopAsked = true;
          if (!host.windows) {
            server?.kill(signal);
          }
        },
      ] as const,
  );
  for (const [signal, listener] of listeners) {
    host.on(signal, listener);
  }
  const ended = (exit: number): void => {
    host.setExitCode(exit);
    if (!holdsWindow(plan.given, exit, host.interactive)) {
      return;
    }
    /*- Nothing is left to pass a signal on to. So Ctrl+C, or closing
        the window, ends the wait and the launcher with it. */
    for (const [signal, listener] of listeners) {
      host.off(signal, listener);
    }
    host.log.info(WINDOW_HELD);
    host.waitForEnter();
  };
  if (server === null) {
    ended(NOT_STARTED);
    return;
  }
  server.onExit((code, signal) => {
    if (signal !== null && !stopAsked) {
      host.log.error(
        `[launcher] the app was cut short by ${signal}, and its log stops ` +
          "there",
      );
    }
    ended(exitCodeOf(code, signal));
  });
  server.onError((error) => {
    host.log.error(couldNotStart(error), error);
    ended(NOT_STARTED);
  });
}
