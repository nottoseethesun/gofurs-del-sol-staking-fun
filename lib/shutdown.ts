/**
 * Graceful shutdown, as every program here that runs until it is
 * stopped does it. The shutdown starts on Ctrl+C, on the SIGTERM that a
 * stack's stop sends, and on the SIGHUP that comes when the window the
 * program runs in is closed.
 *
 * The first signal starts an orderly shutdown, which the program
 * supplies. The program takes no new work, and lets the work in flight
 * finish. It releases what it holds, such as a server, a database
 * connection or a lock. Then it exits. It announces each step in its
 * log. A second signal is for someone who will not wait: the program
 * quits at once.
 *
 * One request to stop can arrive as several signals. npm passes a Ctrl+C
 * on to the program, which has it from the terminal already. So does the
 * launcher of the installed command (`lib/launcher/launch.ts`). A log-out
 * can send each process a SIGTERM and a SIGHUP at once. A Ctrl+C can end
 * the shell that owns the window, and so the window. So what arrives
 * within {@link SAME_REQUEST_MS} of the first signal tells of the same
 * request, and is passed over.
 *
 * A SIGHUP never counts, however late it comes, neither as the first
 * signal nor as the second. A closed window is told several times over,
 * and never by someone in a hurry.
 *
 * A closed window also takes the terminal away. Each line written after
 * that fails, and Node ends a program on such a failure. The watch
 * takes the first one for a SIGHUP, and passes over the rest. So the
 * shutdown runs to its end, and no program is left running unseen when
 * the signal itself never reached it. The same goes when the lines go
 * to another program, such as `tee`, and that one ends. Windows sends a
 * SIGHUP too. It ends the program a few seconds later, whether or not
 * its shutdown is done.
 *
 * A line can fail for another reason as well, as when the lines go to a
 * file and its disk is full. A lost line is no reason to stop. The watch
 * warns of the first, wherever the log still can, and the program goes
 * on.
 *
 * Some commands run to completion, but their work must not be cut
 * short. A restore is one. Cut short, it would leave a database
 * half-written. Such a command runs its work through
 * {@link finishFirst}. The first signal lets the work finish, and a
 * second quits at once.
 *
 * A program stopped by a signal exits with 128 plus the signal's
 * number. That is the code a shell reports for it. The code is 130 for
 * Ctrl+C, 143 for SIGTERM and 129 for SIGHUP. The program exits once
 * its shutdown is done, or at once on the second signal. npm reports
 * 130 for any command interrupted by Ctrl+C anyway. So the code is the
 * same with npm or without it.
 *
 * Signals arrive through a {@link SignalHost}. That is the process
 * itself. In tests, it is a stand-in that receives signals without the
 * test runner being stopped.
 *
 * So no single request to stop cuts a program's work short, however
 * many signals tell of it. Only a second request does.
 *
 * @module
 */
import { constants } from "node:os";
import { messageOf } from "./error-message.ts";
import type { Log } from "./log/log.ts";

/** The signals that ask a program to stop. */
export const STOP_SIGNALS: ReadonlyArray<NodeJS.Signals> = [
  "SIGINT",
  "SIGTERM",
  "SIGHUP",
];

/**
 * The exit code of a program a signal stopped: 128 plus the signal's
 * number.
 *
 * @param signal - The signal.
 * @returns 130 for SIGINT, 143 for SIGTERM, 129 for SIGHUP.
 */
export function exitCodeFor(signal: NodeJS.Signals): number {
  return 128 + constants.signals[signal];
}

/**
 * How long after the first signal another tells of the same request, in
 * ms. A program that passes signals on takes a few milliseconds. A
 * person who presses Ctrl+C a second time has seen the first one's line.
 */
export const SAME_REQUEST_MS = 500;

/** Where signals arrive, how to quit at once, and the terminal. */
export interface SignalHost {
  readonly on: (signal: NodeJS.Signals, listener: () => void) => void;
  readonly off: (signal: NodeJS.Signals, listener: () => void) => void;
  readonly exit: (code: number) => void;
  /** The time, in ms, by a clock that is never set back. */
  readonly now: () => number;
  /**
   * Hears that a line could not be written to the standard output or
   * the standard error, which would otherwise end the program. Returns
   * what stops the hearing.
   */
  readonly onLostLine: (listener: (error: Error) => void) => () => void;
}

/**
 * What a write fails with once nothing takes it any more: `EIO` when
 * the terminal is gone, and `EPIPE` when the program that read the
 * lines, such as `tee`, has ended.
 */
const TERMINAL_GONE: ReadonlySet<unknown> = new Set(["EIO", "EPIPE"]);

/** The process, as a {@link SignalHost}. */
export const PROCESS: SignalHost = {
  on: (signal, listener) => {
    process.on(signal, listener);
  },
  off: (signal, listener) => {
    process.off(signal, listener);
  },
  exit: (code) => process.exit(code),
  now: () => performance.now(),
  onLostLine: (listener) => {
    process.stdout.on("error", listener);
    process.stderr.on("error", listener);
    return () => {
      process.stdout.off("error", listener);
      process.stderr.off("error", listener);
    };
  },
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
 * @returns `Ctrl+C` for SIGINT, and what the person did for SIGHUP; the
 *   signal's own name otherwise.
 */
function nameOf(signal: NodeJS.Signals): string {
  if (signal === "SIGHUP") {
    return "the window was closed";
  }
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
  log: Log,
  tag: string,
  host: SignalHost = PROCESS,
): ShutdownWatch {
  /*- When the first signal came; `null` until one does. */
  let askedAt: number | null = null;
  /*- How many requests came that count: each but a SIGHUP. */
  let counted = 0;
  const onSignal = (signal: NodeJS.Signals): void => {
    const counts = signal !== "SIGHUP";
    if (askedAt !== null) {
      if (!counts || host.now() - askedAt < SAME_REQUEST_MS) {
        return;
      }
      counted += 1;
      if (counted === 1) {
        log.info(`[${tag}] ${nameOf(signal)}: shutting down already`);
        return;
      }
      log.warn(`[${tag}] ${nameOf(signal)} again: quitting at once`);
      host.exit(exitCodeFor(signal));
      return;
    }
    askedAt = host.now();
    counted = counts ? 1 : 0;
    /*- Only someone at the terminal pressed Ctrl+C, and only they can
     *  press it again. A SIGTERM comes from a program, such as a
     *  stack's stop. Then no one is there to read a hint. */
    const hint =
      signal === "SIGINT" ? " Press Ctrl+C again to quit at once." : "";
    log.info(`[${tag}] ${nameOf(signal)}: shutting down.${hint}`);
    begin(signal);
  };
  const listeners = STOP_SIGNALS.map(
    (signal) => [signal, () => onSignal(signal)] as const,
  );
  for (const [signal, listener] of listeners) {
    host.on(signal, listener);
  }
  let warned = false;
  const stopHearing = host.onLostLine((error) => {
    if ("code" in error && TERMINAL_GONE.has(error.code)) {
      onSignal("SIGHUP");
    } else if (!warned) {
      /*- The warning's own line may be lost as well. */
      warned = true;
      log.warn(
        `[${tag}] a line for the window was lost: ${messageOf(error)}. The ` +
          "program goes on.",
      );
    }
  });
  return {
    asked: () => askedAt !== null,
    dispose: () => {
      stopHearing();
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
  log: Log,
  tag: string,
  host: SignalHost = PROCESS,
): Promise<number> {
  const seen: { signal: NodeJS.Signals | null } = { signal: null };
  const watch = watchForShutdown(
    (signal) => {
      seen.signal = signal;
      log.info(`[${tag}] finishing first, so nothing is left half-done`);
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
  log: Log,
  tag: string,
): Promise<number> {
  let code = exitCodeFor(signal);
  log.info(`[${tag}] taking no new requests; finishing those in flight`);
  for (const [what, step] of steps) {
    try {
      await step();
    } catch (error) {
      log.error(
        `[${tag}] shutting down, ${what} failed: ${messageOf(error)}`,
        error,
      );
      code = 1;
    }
  }
  log.info(`[${tag}] shut down`);
  return code;
}
