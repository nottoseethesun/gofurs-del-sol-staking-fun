/**
 * The Disclosure, which stands between the person and the app.
 *
 * It opens with the page, every time, before anything is read from the
 * network or from a wallet. It can be left only by its two buttons.
 * Acknowledging it starts the app. Exit leaves the app closed, behind a
 * second dialog whose one button brings the Disclosure back. Nothing
 * is remembered: the next start asks again.
 *
 * Settings shows the same text again, to be read. Then it has one
 * button, Close, and Escape or a click outside closes it too.
 *
 * The text itself is the Disclosure page's (`disclosure.html`), which
 * the build copies into the dialog.
 *
 * @module
 */
import { byId, setVisible, within } from "../../../lib/ui/dom.ts";
import { pageLog } from "../../../lib/ui/page-log.ts";
import { askDialog } from "./dialogs.ts";

/** The value of the button that acknowledges the Disclosure. */
const ACCEPT = "accept";

/** The Disclosure. */
export interface Disclosure {
  /**
   * Shows the Disclosure as the page's first thing.
   *
   * @returns Once it is acknowledged, however often it was left first.
   */
  readonly acknowledged: () => Promise<void>;
  /** Shows the Disclosure again, to be read. */
  readonly show: () => void;
}

/**
 * Builds the Disclosure.
 *
 * @returns The Disclosure.
 */
export function createDisclosure(): Disclosure {
  const dialog = byId("gofurs-disclosure", HTMLDialogElement);
  const exited = byId("gofurs-exited", HTMLDialogElement);
  const text = within(dialog, ".gofurs-dialog-body", HTMLDivElement);
  const exit = byId("gofurs-disclosure-exit", HTMLButtonElement);
  const accept = byId("gofurs-disclosure-accept", HTMLButtonElement);
  const close = byId("gofurs-disclosure-close", HTMLButtonElement);

  /*- Sets the dialog up as the gate, or as a text to read. */
  const arrange = (gate: boolean): void => {
    setVisible(exit, gate);
    setVisible(accept, gate);
    setVisible(close, !gate);
    dialog.setAttribute("closedby", gate ? "none" : "any");
  };

  const ask = async (gate: boolean): Promise<string> => {
    arrange(gate);
    const closed = askDialog(dialog);
    text.scrollTop = 0;
    return closed;
  };

  return {
    acknowledged: async () => {
      while ((await ask(true)) !== ACCEPT) {
        pageLog.info("[page] the Disclosure was left: the app stays closed");
        await askDialog(exited);
      }
      pageLog.info("[page] the Disclosure was acknowledged");
    },
    show: () => {
      void ask(false);
    },
  };
}
