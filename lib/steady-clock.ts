/**
 * A clock that never goes back, for measuring how long something lasts.
 *
 * The computer's own clock can be set back: by a person, or by the
 * system, once it has asked the network for the time. A wait measured
 * with it would then last for as long as the clock was set back. This
 * one goes on from where it was.
 *
 * It goes forward as the computer's clock does, so it also counts the
 * time that the computer slept. `performance.now()` stands still
 * meanwhile, and would take what was read before the sleep for new.
 *
 * @module
 */

/**
 * Makes a clock that never goes back.
 *
 * Two of them can differ once the computer's clock was set back. So
 * times that are compared with one another come from the same one.
 *
 * @param read - The computer's clock, in milliseconds since 1970; tests
 *   pass their own.
 * @returns The clock: the same time, for as long as the computer's clock
 *   is not set back.
 */
export function steadyClock(read: () => number = Date.now): () => number {
  let last = Number.NEGATIVE_INFINITY;
  let ahead = 0;
  return () => {
    const time = read();
    if (time < last) {
      ahead += last - time;
    }
    last = time;
    return time + ahead;
  };
}
