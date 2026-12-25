/**
 * The notice Safari shows when the page opens, before the page keeps
 * anything in the browser.
 *
 * For faster loading, the page keeps the final part of the chain's
 * past in the browser's local storage (`kept-past.ts`). In Safari
 * alone it first says so, in a dialog that only its button closes. A
 * person who does not want that closes the browser tab instead, and
 * nothing was stored.
 *
 * The button is why the notice is Safari's alone. Safari deletes what
 * a site has stored once seven days of use have passed without a
 * click, a tap or a key press on the site. It tells neither the
 * person nor the page, and the next visit simply finds nothing. A
 * press of the button is such a click. So the notice opens each time
 * the page does: every visit starts with one, and what is stored is
 * kept for seven more days of use. No other browser has that rule,
 * and no other browser shows the notice (`lib/ui/browser.ts`).
 *
 * @module
 */
import { byId } from "../../../lib/ui/dom.ts";
import { askDialog } from "./dialogs.ts";

/** The value of the button that goes on. */
const CONTINUE = "continue";

/**
 * Shows the notice, and waits for the person to go on.
 *
 * @returns Once the button was pressed, however the dialog was left
 *   before.
 */
export async function storageNoticeAcknowledged(): Promise<void> {
  const dialog = byId("gofurs-storage-notice", HTMLDialogElement);
  while ((await askDialog(dialog)) !== CONTINUE) {
    /*- Left some other way, as a browser's own gesture may. It opens
        again: only the button goes on. */
  }
}
