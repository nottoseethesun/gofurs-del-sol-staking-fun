/**
 * Test helpers that hold a read open, so that a test decides what
 * happens while it is under way.
 *
 * - {@link heldReads} makes a read up, for `lib/cached.ts`. Each call of
 *   it begins one, which stays under way until the test ends it with a
 *   value or a failure. So a test also decides in which order reads end.
 * - {@link holdable} lets a test hold up one call of a read that answers
 *   by itself, such as one of the chain held in memory.
 * - {@link gate} is the least of them: a promise that a test settles.
 *
 * A test waits for the read itself to be held, and never for a number of
 * the event loop's turns. A read of the chain works out addresses first,
 * and that takes as many turns as the computer needs.
 *
 * @module
 */
import assert from "node:assert/strict";

/** The reads a test holds open. */
export interface HeldReads<T> {
  /** The read, for the code under test. Each call begins one. */
  readonly load: () => Promise<T>;
  /** How many reads have begun so far. */
  readonly begun: () => number;
  /** Ends a read with its value. Reads are numbered from 0, as begun. */
  readonly end: (read: number, value: T) => void;
  /** Ends a read with a failure. */
  readonly fail: (read: number, error: Error) => void;
}

/** One read under way: how to end it. */
interface Held<T> {
  readonly resolve: (value: T) => void;
  readonly reject: (error: Error) => void;
}

/** Something a test holds shut, and opens when it chooses. */
export interface Gate {
  /** Settles once the gate is opened. */
  readonly opened: Promise<void>;
  /** Opens the gate. */
  readonly open: () => void;
}

/** A call of a read that a test holds up. */
export interface HeldCall {
  /** Settles once the call has its answer. */
  readonly taken: Promise<void>;
  /** Lets the call go on, with the answer it has. */
  readonly release: () => void;
}

/** A read, one call of which a test can hold up. */
export interface HoldableRead<Asked extends ReadonlyArray<unknown>, T> {
  /** The read, for the code under test. */
  readonly read: (...asked: Asked) => Promise<T>;
  /** Has the next call take its answer, and wait with it. */
  readonly holdNext: () => HeldCall;
}

/**
 * Makes a gate: whoever waits at it goes on when a test opens it.
 *
 * @returns The gate, shut.
 */
export function gate(): Gate {
  let open: () => void = () => undefined;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { opened, open: () => open() };
}

/**
 * Lets a test hold up one call of a read. The call takes its answer, and
 * waits with it until the test lets it go on. The others go on as ever.
 *
 * @param read - The read.
 * @returns The read, and the test's hold on its next call.
 */
export function holdable<Asked extends ReadonlyArray<unknown>, T>(
  read: (...asked: Asked) => Promise<T>,
): HoldableRead<Asked, T> {
  let next: { readonly taken: Gate; readonly goOn: Gate } | null = null;
  return {
    read: async (...asked) => {
      const answer = await read(...asked);
      const held = next;
      next = null;
      if (held !== null) {
        held.taken.open();
        await held.goOn.opened;
      }
      return answer;
    },
    holdNext: () => {
      const taken = gate();
      const goOn = gate();
      next = { taken, goOn };
      return { taken: taken.opened, release: goOn.open };
    },
  };
}

/**
 * Makes a read a test holds open.
 *
 * @returns The read, and the test's hold on it.
 */
export function heldReads<T>(): HeldReads<T> {
  const held: Array<Held<T>> = [];
  const at = (read: number): Held<T> => {
    const found = held[read];
    assert.ok(found !== undefined, `read ${read} has not begun`);
    return found;
  };
  return {
    load: () =>
      new Promise<T>((resolve, reject) => {
        held.push({ resolve, reject });
      }),
    begun: () => held.length,
    end: (read, value) => {
      at(read).resolve(value);
    },
    fail: (read, error) => {
      at(read).reject(error);
    },
  };
}
