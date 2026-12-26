/**
 * The wait for a person's Enter in a window whose program has ended.
 *
 * The window belongs to the app while it runs, and the app reads no
 * keys. So an Enter that is pressed meanwhile stays in the terminal, and
 * arrives as soon as someone asks for keys. It answers a question that
 * was not on the screen yet, so it is passed over. The wait takes the
 * first Enter that comes later than {@link EARLIER_MS}.
 *
 * @module
 */

/** How long keys that were pressed earlier may take to arrive, in ms. */
export const EARLIER_MS = 500;

/** What a person types, a line at a time, as `process.stdin` has it. */
export interface TypedLines {
  readonly on: (event: "data", listener: () => void) => unknown;
  readonly off: (event: "data", listener: () => void) => unknown;
  /** Reads no more, so that the program can end. */
  readonly pause: () => unknown;
}

/**
 * Keeps the program from its end until the person presses Enter.
 *
 * @param typed - What the person types.
 * @param now - The time, in ms, by a clock that is never set back.
 */
export function waitForEnter(typed: TypedLines, now: () => number): void {
  const asked = now();
  const heard = (): void => {
    if (now() - asked < EARLIER_MS) {
      return;
    }
    typed.off("data", heard);
    typed.pause();
  };
  typed.on("data", heard);
}
