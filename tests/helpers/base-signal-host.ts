/**
 * Test helper: a stand-in for the process, as the place where stop
 * signals arrive (`lib/shutdown.ts`). A test sends it a signal, and the
 * test runner itself gets none. An exit it is asked for is kept and
 * never carried out.
 *
 * @module
 */
import type { SignalHost } from "../../lib/shutdown.ts";

/** A stand-in for the process, and what a test reads of it. */
export interface FakeSignalHost {
  /** The host, for the code under test. */
  readonly host: SignalHost;
  /** Delivers a signal to every listener that waits for it. */
  readonly send: (signal: NodeJS.Signals) => void;
  /** The exit codes asked for, in order. */
  readonly exits: ReadonlyArray<number>;
  /** How many listeners it holds now. */
  readonly listening: () => number;
}

/**
 * Makes a stand-in for the process. It holds listeners, delivers
 * signals to them, and records each exit asked for.
 *
 * @returns The host, and what a test reads of it.
 */
export function fakeSignalHost(): FakeSignalHost {
  const listeners = new Map<NodeJS.Signals, Set<() => void>>();
  const exits: Array<number> = [];
  const host: SignalHost = {
    on: (signal, listener) => {
      const waiting = listeners.get(signal) ?? new Set<() => void>();
      waiting.add(listener);
      listeners.set(signal, waiting);
    },
    off: (signal, listener) => {
      listeners.get(signal)?.delete(listener);
    },
    exit: (code) => {
      exits.push(code);
    },
  };
  return {
    host,
    send: (signal) => {
      for (const listener of [...(listeners.get(signal) ?? [])]) {
        listener();
      }
    },
    exits,
    listening: () =>
      [...listeners.values()].reduce(
        (count, waiting) => count + waiting.size,
        0,
      ),
  };
}
