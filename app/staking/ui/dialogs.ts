/**
 * The page's dialogs: how each is opened, how it is closed, and how
 * the page learns which of its buttons closed it.
 *
 * Every dialog is the browser's own `<dialog>`, opened as a modal. Its
 * buttons stand in a `<form method="dialog">`, and each carries a
 * `value`. Pressing one closes the dialog, and the value becomes the
 * dialog's `returnValue`. A dialog closed any other way, as by Escape,
 * has the empty value. The page reads the value when the dialog
 * closes, and then clears it, so that the next closing starts afresh.
 *
 * The markup says how each dialog may be dismissed, in its `closedby`:
 * `any` (Escape, or a click outside it), `closerequest` (Escape) or
 * `none` (its buttons only). A browser that does not know `closedby`
 * gets the same behavior from {@link setUpDialogs}.
 *
 * A dialog that shows how something stands now reads it again and again
 * for as long as it is open ({@link whileOpen}).
 *
 * @module
 */

/** How often an open dialog reads again what it shows, in ms. */
const AGAIN_MS = 3_000;

/** The reads that an open dialog makes again and again. */
export interface OpenReads {
  /** Has the next read made in a few seconds, while the dialog is open. */
  readonly arm: () => void;
  /** Drops the next read, as when one is made already. */
  readonly disarm: () => void;
}

/** Whether the browser knows a dialog's `closedby`. */
function knowsClosedBy(): boolean {
  return "closedBy" in HTMLDialogElement.prototype;
}

/**
 * Whether a click fell outside a dialog's box: on its backdrop.
 *
 * @param dialog - The dialog.
 * @param event - The click.
 * @returns `true` when the click was on the backdrop.
 */
function onBackdrop(dialog: HTMLDialogElement, event: MouseEvent): boolean {
  if (event.target !== dialog) {
    return false;
  }
  const box = dialog.getBoundingClientRect();
  return (
    event.clientX < box.left ||
    event.clientX > box.right ||
    event.clientY < box.top ||
    event.clientY > box.bottom
  );
}

/**
 * Gives every dialog its way of being dismissed, where the browser
 * does not take it from `closedby`: a click on the backdrop closes a
 * dialog marked `any`, and Escape does not close one marked `none`.
 * The mark is read at each click and key, since the page changes it
 * (`disclosure.ts`). Call once, when the page starts.
 */
export function setUpDialogs(): void {
  if (knowsClosedBy()) {
    return;
  }
  for (const dialog of document.querySelectorAll("dialog")) {
    /*- Whether the latest press began on the backdrop. One that began in
        the dialog and ends outside, as when a text is selected, closes
        nothing. */
    let isFromBackdrop = false;
    dialog.addEventListener("pointerdown", (event) => {
      isFromBackdrop = onBackdrop(dialog, event);
    });
    dialog.addEventListener("click", (event) => {
      if (
        dialog.getAttribute("closedby") === "any" &&
        isFromBackdrop &&
        onBackdrop(dialog, event)
      ) {
        dialog.close();
      }
    });
    dialog.addEventListener("cancel", (event) => {
      if (dialog.getAttribute("closedby") === "none") {
        event.preventDefault();
      }
    });
  }
}

/**
 * Has a dialog read again what it shows, for as long as it is open. Its
 * closing drops the next read.
 *
 * @param dialog - The dialog.
 * @param read - Makes the read, and arms the next one once it is over.
 * @returns The reads, with none on its way.
 */
export function whileOpen(
  dialog: HTMLDialogElement,
  read: () => void,
): OpenReads {
  /*- The one timer: it waits for the next read. */
  let timer: number | null = null;
  const disarm = (): void => {
    if (timer !== null) {
      window.clearTimeout(timer);
      timer = null;
    }
  };
  dialog.addEventListener("close", disarm);
  return {
    arm: () => {
      disarm();
      if (dialog.open) {
        timer = window.setTimeout(read, AGAIN_MS);
      }
    },
    disarm,
  };
}

/**
 * Opens a dialog as a modal, unless it is open already.
 *
 * @param dialog - The dialog.
 */
export function openDialog(dialog: HTMLDialogElement): void {
  if (!dialog.open) {
    dialog.showModal();
  }
}

/**
 * Opens a dialog, and waits until it is closed.
 *
 * @param dialog - The dialog.
 * @returns The `value` of the button that closed it; the empty string
 *   when it was dismissed another way.
 */
export function askDialog(dialog: HTMLDialogElement): Promise<string> {
  return new Promise<string>((resolve) => {
    dialog.addEventListener(
      "close",
      () => {
        const value = dialog.returnValue;
        dialog.returnValue = "";
        resolve(value);
      },
      { once: true },
    );
    openDialog(dialog);
  });
}
