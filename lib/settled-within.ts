/**
 * A wait for work that is worth waiting for, but only so long.
 *
 * Some work makes an answer better, and is not needed for it. The check
 * of the rpc endpoints is one: the app also tells how they stand while
 * an endpoint is slow to answer it. Such work goes on after the wait is
 * over, and what it brings is there for the next answer.
 *
 * @module
 */

/**
 * Waits until work has ended, or the time is up.
 *
 * @param work - The work. It goes on when the time is up.
 * @param ms - The time, in milliseconds.
 * @returns Whether the work ended in time.
 * @throws What the work throws in time.
 */
export async function settledWithin(
  work: Promise<unknown>,
  ms: number,
): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<boolean>((resolve) => {
    timer = setTimeout(resolve, ms, false);
  });
  /*- Work that fails after the time is up has no one to tell. */
  work.catch(() => undefined);
  try {
    return await Promise.race([work.then(() => true), late]);
  } finally {
    clearTimeout(timer);
  }
}
