/**
 * The few most recently used of many kept things.
 *
 * The app keeps what it has read for each wallet it is asked about. A
 * wallet's address can be any, so without a limit the kept things
 * would grow for as long as the app runs. Here the one used longest
 * ago is let go once there are more than the limit allows.
 *
 * @module
 */

/**
 * Finds a kept thing by its key, or makes it, and marks it as the
 * most recently used.
 *
 * @param all - The kept things, the most recently used last.
 * @param key - The key.
 * @param make - Makes the thing when none is kept under the key.
 * @param most - How many are kept at once.
 * @returns The thing.
 */
export function recentOf<T>(
  all: Map<string, T>,
  key: string,
  make: () => T,
  most: number,
): T {
  const kept = all.get(key);
  if (kept !== undefined) {
    all.delete(key);
    all.set(key, kept);
    return kept;
  }
  const made = make();
  all.set(key, made);
  const [oldest] = all.keys();
  if (all.size > most && oldest !== undefined) {
    all.delete(oldest);
  }
  return made;
}
