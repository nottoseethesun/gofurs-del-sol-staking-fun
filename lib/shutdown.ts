/**
 * Graceful shutdown, as every program here that runs until it is
 * stopped does it. The shutdown starts on Ctrl+C, and on the SIGTERM
 * that a stack's stop sends.
 *
 * The first signal starts an orderly shutdown, which the program
 * supplies. The program takes no new work, and lets the work in flight
 * finish. It releases what it holds, such as a server, a database
 * connection or a lock. Then it exits. It announces each step in its
 * log. A second signal is for someone who will not wait: the program
 * quits at once.
 *
 * Some commands run to completion, but their work must not be cut
 * short. A restore is one. Cut short, it would leave a database
 * half-written. Such a command runs its work through
 * {@link finishFirst}. The first signal lets the work finish, and a
 * second quits at once.
 *
 * A program stopped by a signal exits with 128 plus the signal's
 * number. That is the code a shell reports for it. The code is 130 for
 * Ctrl+C, and 143 for SIGTERM. The program exits once its shutdown is
 * done, or at once on the second signal. npm reports 130 for any
 * command interrupted by Ctrl+C anyway. So the code is the same with
 * npm or without it.
 *
 * Signals arrive through a {@link SignalHost}. That is the process
 * itself. In tests, it is a stand-in that receives signals without the
 * test runner being stopped.
 *
 * So no first signal cuts a program's work short. Only a second one
 * does.
 *
 * @module
 */
import { constants } from "node:os";
import { messageOf } from "./error-message.ts";

/** The signals that ask a program to stop. */
export const STOP_SIGNALS: ReadonlyArray<NodeJS.Signals> = [
  "SIGINT",
  "SIGTERM",
];

/**
 * The exit code of a program a signal stopped: 128 plus the signal's
 * number.
 *
 * @param signal - The signal.
 * @returns 130 for SIGINT, 143 for SIGTERM.
 */
export function exitCodeFor(signal: NodeJS.Signals): number {
  return 128 + constants.signals[signal];
}

/** Where signals arrive, and how to quit at once. */
export interface SignalHost {
  readonly on: (signal: NodeJS.Signals, listener: () => void) => void;
  readonly off: (signal: NodeJS.Signals, listener: () => void) => void;
  readonly exit: (code: number) => void;
}

/** The process, as a {@link SignalHost}. */
export const PROCESS: SignalHost = {
  on: (signal, listener) => {
    process.on(signal, listener);
  },
  off: (signal, listener) => {
    process.off(signal, listener);
  },
  exit: (code) => process.exit(code),
};

/** A program's watch for the stop signals. */
export interface ShutdownWatch {
  /** Whether a stop has been asked for. */
  readonly asked: () => boolean;
  /** Stops watching, as when the program ends on its own. */
  readonly dispose: () => void;
}

/**
 * Names a signal as the person who sent it knows it.
 *
 * @param signal - The signal.
 * @returns `Ctrl+C` for SIGINT; the signal's own name otherwise.
 */
function nameOf(signal: NodeJS.Signals): string {
  return signal === "SIGINT" ? "Ctrl+C" : signal;
}

/**
 * Watches for the stop signals, from now until disposed.
 *
 * @param begin - Starts the orderly shutdown. Called once, on the first
 *   signal, with that signal.
 * @param log - Where the signals are announced.
 * @param tag - The program's log tag, such as `staking`.
 * @param host - Where signals arrive; the process by default.
 * @returns The watch.
 */
export function watchForShutdown(
  begin: (signal: NodeJS.Signals) => void,
  log: (line: string) => void,
  tag: string,
  host: SignalHost = PROCESS,
): ShutdownWatch {
  let asked = false;
  const onSignal = (signal: NodeJS.Signals): void => {
    if (asked) {
      log(`[${tag}] ${nameOf(signal)} again: quitting at once`);
      host.exit(exitCodeFor(signal));
      return;
    }
    asked = true;
    /*- Only someone at the terminal pressed Ctrl+C, and only they can
     *  press it again. A SIGTERM comes from a program, such as a
     *  stack's stop. Then no one is there to read a hint. */
    const hint =
      signal === "SIGINT" ? " Press Ctrl+C again to quit at once." : "";
    log(`[${tag}] ${nameOf(signal)}: shutting down.${hint}`);
    begin(signal);
  };
  const listeners = STOP_SIGNALS.map(
    (signal) => [signal, () => onSignal(signal)] as const,
  );
  for (const [signal, listener] of listeners) {
    host.on(signal, listener);
  }
  return {
    asked: () => asked,
    dispose: () => {
      for (const [signal, listener] of listeners) {
        host.off(signal, listener);
      }
    },
  };
}

/**
 * Runs work to its end, even after a stop signal. The work must not be
 * cut short. The first signal is announced, and the work finishes; a
 * second quits at once. Once the work is done, the watch ends.
 *
 * @param work - The work; resolves to the command's exit code.
 * @param log - Where the signals are announced.
 * @param tag - The program's log tag, such as `db`.
 * @param host - Where signals arrive; the process by default.
 * @returns The work's exit code. When it succeeded after a signal, the
 *   signal's instead. That is how a shell reports a program a signal
 *   stopped.
 */
export async function finishFirst(
  work: () => Promise<number>,
  log: (line: string) => void,
  tag: string,
  host: SignalHost = PROCESS,
): Promise<number> {
  const seen: { signal: NodeJS.Signals | null } = { signal: null };
  const watch = watchForShutdown(
    (signal) => {
      seen.signal = signal;
      log(`[${tag}] finishing first, so nothing is left half-done`);
    },
    log,
    tag,
    host,
  );
  try {
    const code = await work();
    return code === 0 && seen.signal !== null ? exitCodeFor(seen.signal) : code;
  } finally {
    watch.dispose();
  }
}

/** One step of an app's shutdown: what it closes, and closing it. */
export type ShutdownStep = readonly [string, () => Promise<void>];

/**
 * Runs an app's shutdown, its steps in order. Each is awaited before
 * the next. A step that fails is logged while the rest still run. It
 * answers the exit code, as {@link finishFirst} does, for the caller to
 * set. The code is 1 after any failure. Otherwise it is the signal's,
 * such as 130 for Ctrl+C.
 *
 * @param signal - The signal that asked for the shutdown.
 * @param steps - The steps, in order.
 * @param log - Where each failure, and the end, is logged.
 * @param tag - The app's log tag, such as `staking`.
 * @returns The exit code.
 */
export async function shutDownInOrder(
  signal: NodeJS.Signals,
  steps: ReadonlyArray<ShutdownStep>,
  log: (line: string) => void,
  tag: string,
): Promise<number> {
  let code = exitCodeFor(signal);
  log(`[${tag}] taking no new requests; finishing those in flight`);
  for (const [what, step] of steps) {
    try {
      await step();
    } catch (error) {
      log(`[${tag}] shutting down, ${what} failed: ${messageOf(error)}`);
      code = 1;
    }
  }
  log(`[${tag}] shut down`);
  return code;
}
