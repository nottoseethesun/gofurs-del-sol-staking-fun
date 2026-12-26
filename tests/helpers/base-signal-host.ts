/**
 * Test helper: a stand-in for the process, as the place where stop
 * signals arrive (`lib/shutdown.ts`). A test sends it a signal, or loses
 * a line of its own, and the test runner itself gets neither. An exit it
 * is asked for is kept and never carried out. Its clock stands still but
 * for the time a test lets pass.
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
  /** Lets time pass, in ms. */
  readonly pass: (ms: number) => void;
  /**
   * Fails the write of one line: with `EIO`, as a terminal that is gone
   * does, or with another code.
   */
  readonly loseLine: (code?: string) => void;
  /** The exit codes asked for, in order. */
  readonly exits: ReadonlyArray<number>;
  /** How many listeners it holds now, for signals and the terminal. */
  readonly listening: () => number;
}

/**
 * Makes a stand-in for the process. It holds listeners, delivers
 * signals and lost lines to them, and records each exit asked for.
 *
 * @returns The host, and what a test reads of it.
 */
export function fakeSignalHost(): FakeSignalHost {
  const listeners = new Map<NodeJS.Signals, Set<() => void>>();
  const forLines = new Set<(error: Error) => void>();
  const exits: Array<number> = [];
  let time = 0;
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
    now: () => time,
    onLostLine: (listener) => {
      forLines.add(listener);
      return () => {
        forLines.delete(listener);
      };
    },
  };
  return {
    host,
    send: (signal) => {
      for (const listener of [...(listeners.get(signal) ?? [])]) {
        listener();
      }
    },
    pass: (ms) => {
      time += ms;
    },
    loseLine: (code = "EIO") => {
      const error = Object.assign(new Error(`${code}: write`), { code });
      for (const listener of [...forLines]) {
        listener(error);
      }
    },
    exits,
    listening: () =>
      [...listeners.values()].reduce(
        (count, waiting) => count + waiting.size,
        forLines.size,
      ),
  };
}
