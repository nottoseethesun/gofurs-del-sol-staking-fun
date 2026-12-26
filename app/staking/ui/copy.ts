/**
 * Copies a text to the clipboard, and says so beside the button that
 * was pressed.
 *
 * The words stand in a status element outside the button, so that a
 * screen reader says them and the button keeps its name. They go away
 * again after a moment.
 *
 * @module
 */
import { reasonOf } from "../../../lib/error-message.ts";
import { pageLog } from "../../../lib/ui/page-log.ts";

/** How long the words stay, in milliseconds. */
const SHOWN_MS = 2_500;

/** What is said when the browser will not copy. */
const NOT_COPIED = "Could not copy. Select the text and copy it yourself.";

/**
 * Copies a text, and tells the person.
 *
 * @param text - What to copy.
 * @param what - What was copied, such as `Address`.
 * @param status - Where the outcome is said: a `role="status"` element
 *   beside the button; `null` when the caller says it elsewhere.
 * @returns What was said: that it was copied, or that it could not be.
 */
export type Copier = (
  text: string,
  what: string,
  status: HTMLElement | null,
) => Promise<string>;

/**
 * Builds the page's copier.
 *
 * @returns The copier.
 */
export function createCopier(): Copier {
  /*- The timer that clears each status element's words. */
  const clearing = new WeakMap<HTMLElement, number>();
  return async (text, what, status) => {
    let said: string;
    try {
      await navigator.clipboard.writeText(text);
      said = `${what} copied.`;
    } catch (error) {
      pageLog.warn(
        `[page] the browser did not copy (${what}): ${reasonOf(error)}`,
      );
      said = NOT_COPIED;
    }
    if (status !== null) {
      window.clearTimeout(clearing.get(status));
      status.textContent = said;
      clearing.set(
        status,
        window.setTimeout(() => {
          status.textContent = "";
        }, SHOWN_MS),
      );
    }
    return said;
  };
}
