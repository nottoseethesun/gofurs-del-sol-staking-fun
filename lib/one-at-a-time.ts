/**
 * A queue that runs async work one piece at a time, in the order the
 * pieces were queued.
 *
 * Some work reads what is kept, waits, and then writes what it worked
 * out from it. A change of the list of history providers is such work:
 * it checks a provider over the network, and then saves the list with
 * that provider in it. Two such pieces that ran at once would both
 * start from the same list, and the second would undo the first.
 * Queued, each starts only once the one before it has ended, and so
 * reads what that one left. A piece that fails does not stop the ones
 * after it.
 *
 * A program that is shutting down waits for its queues to be idle, so
 * that a write under way is finished.
 *
 * @module
 */

/** A queue of async work. */
export interface Queue {
  /**
   * Runs `work` once every piece queued before it has ended. It
   * resolves or rejects as `work` does.
   */
  readonly run: <T>(work: () => Promise<T>) => Promise<T>;
  /** Resolves once every piece queued so far has ended. */
  readonly idle: () => Promise<void>;
}

/**
 * Makes a queue.
 *
 * @returns The queue, empty.
 */
export function oneAtATime(): Queue {
  let tail: Promise<unknown> = Promise.resolve();
  return {
    run: (work) => {
      const run = tail.then(work, work);
      tail = run.catch(() => undefined);
      return run;
    },
    idle: async () => {
      await tail;
    },
  };
}
