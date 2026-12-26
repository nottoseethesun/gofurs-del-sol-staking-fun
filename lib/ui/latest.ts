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
 * The page's log has a line for each ask that failed, whatever the page
 * shows of it. What failed may be the drawing of a good answer. That is
 * a fault of the page's own, so its line is an error, with its stack.
 *
 * `spec/pages.pml` checks the rule: what the page shows is always the
 * answer to its latest ask.
 *
 * @module
 */
import { isAbort, logFailed } from "./api.ts";
import { pageLog } from "./page-log.ts";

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
  /** The tag of its lines in the page's log, such as `stats`. */
  readonly tag: string;
  /** What is read, for those lines, such as `the pool's figures`. */
  readonly what: string;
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
  const logDrop = (mine: number): void => {
    pageLog.verbose(
      `[${deps.tag}] dropped the answer to ask ${mine} for ${deps.what}, ` +
        "which is no longer the latest",
    );
  };

  return {
    ask: async (args) => {
      asked += 1;
      const mine = asked;
      pageLog.verbose(`[${deps.tag}] ask ${mine} for ${deps.what}`);
      running?.abort();
      const controller = new AbortController();
      running = controller;
      try {
        const value = await deps.load(args, controller.signal);
        if (mine !== asked) {
          logDrop(mine);
          return;
        }
        settled = mine;
        deps.draw(value, args);
      } catch (error) {
        if (mine !== asked) {
          logDrop(mine);
        } else if (!isAbort(error)) {
          settled = mine;
          logFailed(`[${deps.tag}] could not get ${deps.what}`, error);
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
