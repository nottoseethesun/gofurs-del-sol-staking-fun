/**
 * Reads where only the latest ask counts.
 *
 * A page asks its server again whenever what it shows may have
 * changed: a timer fires, a wallet is switched, a key is pressed. The
 * answers can come back in any order. So each ask is numbered, and an
 * answer is drawn only when its number is the latest one asked. An
 * older answer is dropped, whatever it says. The older request is also
 * ended, so the server is not kept busy for nothing.
 *
 * `spec/pages.pml` checks the rule: what the page shows is always the
 * answer to its latest ask.
 *
 * @module
 */
import { isAbort } from "./api.ts";

/** A read where only the latest ask counts. */
export interface Latest<A> {
  /**
   * Asks. Resolves once the answer is drawn or dropped; never rejects.
   */
  readonly ask: (args: A) => Promise<void>;
  /** Drops whatever answer is still on its way. */
  readonly cancel: () => void;
  /** Whether an answer that would be drawn is still on its way. */
  readonly waiting: () => boolean;
}

/** What a latest-wins read is made of. */
export interface LatestDeps<A, T> {
  /** Reads; the signal ends the read when a newer ask replaces it. */
  readonly load: (args: A, signal: AbortSignal) => Promise<T>;
  /** Draws the answer to the latest ask. */
  readonly draw: (value: T, args: A) => void;
  /** Shows that the latest ask failed. */
  readonly fail: (error: unknown, args: A) => void;
}

/**
 * Builds a read where only the latest ask counts.
 *
 * @param deps - How to read, and how to draw an answer or a failure.
 * @returns The read.
 */
export function latest<A, T>(deps: LatestDeps<A, T>): Latest<A> {
  let asked = 0;
  let settled = 0;
  let running: AbortController | null = null;
  return {
    ask: async (args) => {
      asked += 1;
      const mine = asked;
      running?.abort();
      const controller = new AbortController();
      running = controller;
      try {
        const value = await deps.load(args, controller.signal);
        if (mine === asked) {
          settled = mine;
          deps.draw(value, args);
        }
      } catch (error) {
        if (mine === asked && !isAbort(error)) {
          settled = mine;
          deps.fail(error, args);
        }
      }
    },
    cancel: () => {
      asked += 1;
      settled = asked;
      running?.abort();
      running = null;
    },
    waiting: () => settled !== asked,
  };
}
