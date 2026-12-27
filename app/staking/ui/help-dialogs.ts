/**
 * What the Help menu opens besides the User Manual: Donate, Check for
 * Updates, the Disclosure again, and About. Its Feedback is a link in
 * the HTML, to the project's list of issues.
 *
 * - **Donate** shows the address that a person can send a gift to, from
 *   the app's settings, and copies it. The app sends nothing there.
 * - **Check for Updates** has a module of its own (`updates-dialog.ts`),
 *   and so has the **Disclosure** (`disclosure.ts`).
 * - **About** names the app, its version, its copyright and its
 *   license, links to the project, and leads to Check for Updates.
 *
 * @module
 */
import { byId } from "../../../lib/ui/dom.ts";
import type { ClientInfo } from "./client-info.ts";
import type { Copier } from "./copy.ts";
import { openDialog } from "./dialogs.ts";
import type { Disclosure } from "./disclosure.ts";
import { setUpUpdatesDialog } from "./updates-dialog.ts";

/**
 * Sets up the Donate dialog, and makes its item of the Help menu open it.
 *
 * @param address - The address that a person can send a gift to.
 * @param copy - Copies a text to the clipboard.
 */
function setUpDonate(address: string, copy: Copier): void {
  const dialog = byId("gofurs-donate", HTMLDialogElement);
  const copied = byId("gofurs-donate-copied", HTMLSpanElement);
  byId("gofurs-donate-address", HTMLSpanElement).textContent = address;
  byId("gofurs-donate-copy", HTMLButtonElement).addEventListener(
    "click",
    () => {
      void copy(address, "Address", copied);
    },
  );
  byId("gofurs-open-donate", HTMLButtonElement).addEventListener(
    "click",
    () => {
      openDialog(dialog);
    },
  );
}

/**
 * Sets up Donate, Check for Updates and About, and makes the Help menu's
 * items open them and the Disclosure.
 *
 * @param info - What the client knows from the start.
 * @param copy - Copies a text to the clipboard.
 * @param disclosure - The Disclosure.
 */
export function setUpHelpDialogs(
  info: Pick<ClientInfo, "version" | "network" | "donationAddress">,
  copy: Copier,
  disclosure: Disclosure,
): void {
  setUpDonate(info.donationAddress, copy);
  const openUpdates = setUpUpdatesDialog(copy);
  const about = byId("gofurs-about", HTMLDialogElement);
  byId("gofurs-open-updates", HTMLButtonElement).addEventListener(
    "click",
    openUpdates,
  );
  /*- About closes first, so that one dialog is open at a time. The
      focus then goes back to where it was before About. */
  byId("gofurs-about-updates", HTMLButtonElement).addEventListener(
    "click",
    () => {
      about.close();
      openUpdates();
    },
  );
  byId("gofurs-open-disclosure", HTMLButtonElement).addEventListener(
    "click",
    disclosure.show,
  );
  byId("gofurs-open-about", HTMLButtonElement).addEventListener("click", () => {
    openDialog(about);
  });
  byId("gofurs-about-version", HTMLParagraphElement).textContent =
    `Version ${info.version}, on ${info.network}.`;
}
