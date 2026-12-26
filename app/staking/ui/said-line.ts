/**
 * The line in a dialog's foot that says what came of a press. It is
 * always in view, however far the dialog is scrolled, and a screen
 * reader reads it out by itself.
 *
 * @module
 */

/** The line. */
export interface SaidLine {
  /**
   * Says something at once, in place of what was said before.
   *
   * @param text - The sentence; empty for none.
   * @param isWrong - Whether it says what went wrong.
   */
  readonly say: (text: string, isWrong?: boolean) => void;
  /**
   * Says something a moment later. A move of a row can make a screen
   * reader name again what has the focus, and that would talk over it.
   *
   * @param text - The sentence.
   */
  readonly sayAfterMove: (text: string) => void;
}

/** How long the line stays empty after a move, in ms. */
const AFTER_MOVE_MS = 500;

/**
 * Builds the line.
 *
 * @param line - Its element, in a live region.
 * @returns The line, with nothing said yet.
 */
export function createSaidLine(line: HTMLElement): SaidLine {
  let timer: number | null = null;

  const say = (text: string, isWrong = false): void => {
    if (timer !== null) {
      window.clearTimeout(timer);
      timer = null;
    }
    line.classList.toggle("gofurs-field-error", isWrong);
    line.textContent = text;
  };

  return {
    say,
    sayAfterMove: (text) => {
      say("");
      timer = window.setTimeout(() => {
        say(text);
      }, AFTER_MOVE_MS);
    },
  };
}
