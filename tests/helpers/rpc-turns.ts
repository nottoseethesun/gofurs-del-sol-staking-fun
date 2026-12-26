/**
 * Test helper: what became of a request that waits for its turn at an
 * rpc endpoint, for the tests of the turns (`lib/rpc/lanes.ts`) and of a
 * decider's queue (`lib/rpc/request-queue.ts`).
 *
 * @module
 */

/** What became of one request for a turn. */
export interface Turn {
  /** Whether its turn came. */
  granted: boolean;
  /** Its release, once granted. */
  release: () => void;
  /** What it was refused with, if it was. */
  error: unknown;
}

/**
 * Records when a request's turn comes.
 *
 * @param asked - What the request was given when it asked for its turn.
 * @returns The turn's state, and its release once granted.
 */
export function track(asked: Promise<() => void>): Turn {
  const turn: Turn = {
    granted: false,
    release: () => {},
    error: undefined,
  };
  asked.then(
    (release) => {
      turn.granted = true;
      turn.release = release;
    },
    (error: unknown) => {
      turn.error = error;
    },
  );
  return turn;
}
