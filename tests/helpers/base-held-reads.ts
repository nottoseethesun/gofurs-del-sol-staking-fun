/**
 * Test helper: a slow read a test holds open, for `lib/cached.ts`. Each
 * call of the read begins one, which stays under way until the test
 * ends it with a value or a failure. So a test decides what happens
 * while a read is under way, and in which order reads end.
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
