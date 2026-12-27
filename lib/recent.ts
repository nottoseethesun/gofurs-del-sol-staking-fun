/**
 * The few most recently used of many kept things.
 *
 * The app keeps what it has read for each wallet it is asked about. A
 * wallet's address can be any, so without a limit the kept things
 * would grow for as long as the app runs. Here the one used longest
 * ago is let go once there are more than the limit allows.
 *
 * One that is at work, such as a read under way, is not let go. The next
 * who asks for it would begin the same work anew, beside the one that
 * still runs.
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
 * @param isAtWork - Whether a thing is at work, and so to be kept.
 * @returns The thing.
 */
export function recentOf<T>(
  all: Map<string, T>,
  key: string,
  make: () => T,
  most: number,
  isAtWork: (thing: T) => boolean,
): T {
  const kept = all.get(key);
  if (kept !== undefined) {
    all.delete(key);
    all.set(key, kept);
    return kept;
  }
  const made = make();
  for (const [name, thing] of all) {
    if (all.size < most) {
      break;
    }
    if (!isAtWork(thing)) {
      all.delete(name);
    }
  }
  all.set(key, made);
  return made;
}
