/**
 * A value that is slow to read, kept for a while, and read by one
 * request at a time however many ask.
 *
 * The app's reads of the chain are kept this way: the pool with a
 * wallet's place in it, and the figures of the Stats section. Several
 * requests for the same thing arrive together, as when two parts of
 * the page ask at once. Without this, each would read the chain
 * itself, and the public rpc endpoints would refuse the burst.
 *
 * The rules, which `spec/cache.pml` checks in every order of events:
 *
 * - **One read at a time.** A request that finds a read under way
 *   waits for that read's answer and starts none.
 * - **Fresh means read after the ask.** A request for a fresh value is
 *   never answered by a read that began before it asked. Such a read
 *   may have looked at the chain before the change the request is
 *   there to show. The request waits for that read to end, then for
 *   one more, which every request waiting shares.
 * - **The next read begins as the one before it ends.** The read the
 *   waiting requests share begins in the same step in which the read
 *   under way ends. So no other request can start a read between the
 *   two, for a later request to be handed.
 * - **Forgotten means read after the forgetting.** Once the kept
 *   value is forgotten, as when a transaction of the wallet settles,
 *   no later request is answered by the value that was kept, nor by a
 *   read that began before the forgetting. A request for a fresh value
 *   forgets, then asks.
 * - **A failed read is forgotten.** Its error goes to the requests
 *   that waited for it. The next request starts a new read.
 *
 * A request can bring what its read is to be made with, as the rpc
 * endpoints in the order a person set. A read that several requests
 * share is made with what the first of them brought. So this is only for
 * what makes no difference to the value.
 *
 * @module
 */

/** A value kept for a while. */
export interface Cached<T, Using extends ReadonlyArray<unknown> = []> {
  /**
   * The value.
   *
   * @param fresh - `true` for a value read after this ask, whatever is
   *   kept; otherwise the kept value while it is young enough.
   * @param using - What a read that begins for this ask is made with.
   * @returns The value.
   */
  readonly get: (fresh?: boolean, ...using: Using) => Promise<T>;
  /**
   * Forgets the kept value. Every request from now on is answered by a
   * read that begins after this call.
   */
  readonly forget: () => void;
  /** Whether a read is under way. */
  readonly isReading: () => boolean;
}

/** The requests that wait for a read that has yet to begin. */
interface Waiting<T, Using> {
  /** What the read is to be made with. */
  readonly using: Using;
  /** What each of them waits for: the read's value, or its failure. */
  readonly read: Promise<T>;
  /** Hands them the read, once it has begun. */
  readonly answer: (read: Promise<T>) => void;
}

/**
 * Makes the place where requests wait for a read that has yet to
 * begin.
 *
 * @param using - What the read is to be made with.
 * @returns The place.
 */
function waitingFor<T, Using>(using: Using): Waiting<T, Using> {
  let answer: (read: Promise<T>) => void = () => undefined;
  const read = new Promise<T>((resolve) => {
    answer = resolve;
  });
  return { using, read, answer };
}

/**
 * Keeps a slow read's value.
 *
 * @param load - Reads the value, with what the request brought.
 * @param maxAgeMs - How long a value is kept, in milliseconds.
 * @param now - The time, in milliseconds; tests pass their own. Once it
 *   is set back, a value kept from later than now is not young.
 * @returns The kept value.
 */
export function cached<T, Using extends ReadonlyArray<unknown> = []>(
  load: (...using: Using) => Promise<T>,
  maxAgeMs: number,
  now: () => number = Date.now,
): Cached<T, Using> {
  /*- Each forgetting starts a new age. A read belongs to the age it
      began in, and so does the value it brings. Only a value, or a
      read, of the present age answers a request. */
  let age = 0;
  let kept: {
    readonly at: number;
    readonly age: number;
    readonly value: T;
  } | null = null;
  let running: { readonly age: number; readonly read: Promise<T> } | null =
    null;
  /*- The requests that wait for the read after the one under way. */
  let next: Waiting<T, Using> | null = null;
  const isYoung = (at: number): boolean => {
    const ageMs = now() - at;
    return ageMs >= 0 && ageMs < maxAgeMs;
  };
  const start = (using: Using): Promise<T> => {
    const began = age;
    /*- A `load` that throws outright fails the read like any other. */
    const read: Promise<T> = new Promise<T>((resolve) => {
      resolve(load(...using));
    })
      .then((value) => {
        kept = { at: now(), age: began, value };
        return value;
      })
      .finally(() => {
        running = null;
        /*- The read the waiting requests share begins here, in the
            step this one ends in. So it began after each of them
            asked, and no other read slips in between. */
        if (next !== null) {
          const waiting = next;
          next = null;
          waiting.answer(start(waiting.using));
        }
      });
    running = { age: began, read };
    return read;
  };
  return {
    get: async (fresh = false, ...using) => {
      if (fresh) {
        age += 1;
      }
      if (kept !== null && kept.age === age && isYoung(kept.at)) {
        return kept.value;
      }
      if (running === null) {
        return start(using);
      }
      if (running.age === age) {
        return running.read;
      }
      /*- A read is under way, and it began before the forgetting. Once
          it ends, one more is read for every request that waited. */
      next ??= waitingFor<T, Using>(using);
      return next.read;
    },
    forget: () => {
      age += 1;
    },
    isReading: () => running !== null,
  };
}
