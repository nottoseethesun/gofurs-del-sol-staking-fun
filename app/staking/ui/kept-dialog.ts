/**
 * Settings → Stored History: what this browser keeps of the chain's
 * past, in figures, and the button that deletes it.
 *
 * The page keeps the final part of the past in the browser's local
 * storage, for faster loading (`kept-past.ts`). The dialog says how
 * much is there, and lets the person delete it. What is deleted is
 * only a copy of what the network holds. Once it is deleted, in this
 * tab or elsewhere in the browser, the page stores nothing more until
 * it is reloaded or opened again, and the dialog says so. What it says
 * stays current while it is open.
 *
 * @module
 */
import { byId, liveLine, within } from "../../../lib/ui/dom.ts";
import { openDialog, whileOpen } from "./dialogs.ts";
import { bothTimes, countText } from "./format.ts";
import type { KeptFacts, PastKeeper } from "./kept-past.ts";

/** What the dialog says of what is stored. */
export interface KeptWords {
  /** What is stored, and why; or why nothing is. */
  readonly about: string;
  /** The pool's past. */
  readonly pool: string;
  /** The wallets' pasts. */
  readonly wallets: string;
  /** The space all of it takes. */
  readonly space: string;
  /** How the last write went, when it did not go well; else empty. */
  readonly trouble: string;
}

/** What the dialog says where the browser stores nothing. */
const NOT_STORING =
  "Nothing is stored: this browser does not let the app store data, " +
  "or the app is set to store none. The history is read from the " +
  "network at each visit.";

/** What the dialog says where the browser stores the past. */
const STORING =
  "For faster loading, this browser stores the part of the history " +
  "that can no longer change: the pool's transactions counted by day, " +
  "and the past stakes of the wallets you connected here. It holds no " +
  "key.";

/** What the dialog says once the stored history was deleted. */
const DELETED =
  "The stored history was deleted, in this tab or elsewhere in this " +
  "browser. The app stores nothing more in this tab until the tab is " +
  "reloaded or opened again.";

/** What the dialog says after a write the browser had no room for. */
const WAS_FULL =
  "The browser had no room left the last time the app stored the " +
  "history, so less of it is stored.";

/** What the dialog says after a write the browser refused. */
const WAS_REFUSED =
  "The browser refused the last time the app tried to store the history.";

/**
 * Words what is stored.
 *
 * @param facts - What is stored, in figures.
 * @param when - Writes a moment, in UTC and in the person's zone.
 * @returns The dialog's sentences.
 */
export function keptWords(
  facts: KeptFacts,
  when: (ms: number) => string = bothTimes,
): KeptWords {
  const { limits } = facts;
  return {
    about: facts.deleted ? DELETED : facts.available ? STORING : NOT_STORING,
    pool:
      facts.poolAt === null
        ? "Not stored yet."
        : `Stored, as read ${when(facts.poolAt)}.`,
    wallets:
      `${countText(facts.wallets)} stored, of at most ` +
      `${countText(limits.wallets)}.`,
    space:
      `${countText(facts.characters)} characters, of at most ` +
      `${countText(limits.characters)}.`,
    trouble:
      facts.outcome === "full"
        ? WAS_FULL
        : facts.outcome === "refused"
          ? WAS_REFUSED
          : "",
  };
}

/**
 * Sets up the dialog and the Settings item that opens it.
 *
 * @param keeper - The keeping of the chain's past in this browser.
 */
export function setUpKeptDialog(
  keeper: Pick<PastKeeper, "facts" | "forget">,
): void {
  const dialog = byId("gofurs-kept", HTMLDialogElement);
  const sayStatus = liveLine(byId("gofurs-kept-status", HTMLParagraphElement));
  const forget = byId("gofurs-kept-forget", HTMLButtonElement);
  const close = within(dialog, "button[value=close]", HTMLButtonElement);
  /*- What came of the last press of Delete; empty for none. */
  let said = "";

  const draw = (): void => {
    const facts = keeper.facts();
    const words = keptWords(facts);
    byId("gofurs-kept-about", HTMLParagraphElement).textContent = words.about;
    byId("gofurs-kept-pool", HTMLElement).textContent = words.pool;
    byId("gofurs-kept-wallets", HTMLElement).textContent = words.wallets;
    byId("gofurs-kept-space", HTMLElement).textContent = words.space;
    sayStatus(said === "" ? words.trouble : said);
    const isNothing = facts.characters === 0;
    /*- The button is off while nothing is stored, and would drop the
        focus. */
    if (isNothing && document.activeElement === forget) {
      close.focus();
    }
    forget.disabled = isNothing;
    again.arm();
  };
  /*- A read under way stores what it found once it is over, and another
      tab can delete all of it. */
  const again = whileOpen(dialog, draw);

  forget.addEventListener("click", () => {
    said =
      keeper.forget() === "kept"
        ? "Deleted."
        : "The browser did not let the app delete it. You can delete " +
          "it in the browser's own settings, under this site's data.";
    /*- Safari gives a pressed button no focus, and takes it from the
        one that had it. */
    close.focus();
    draw();
  });
  dialog.addEventListener("close", again.disarm);
  byId("gofurs-open-kept", HTMLButtonElement).addEventListener("click", () => {
    said = "";
    openDialog(dialog);
    draw();
  });
}
