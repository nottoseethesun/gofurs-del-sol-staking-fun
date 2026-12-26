/**
 * Settings → Clear Local Settings: what the person set in this browser,
 * and the button that clears it.
 *
 * What is set here takes precedence over the app's initial settings
 * (`local-settings.ts`). So the dialog says of each setting whether it
 * is set, and what holds. That is all a person needs to know before they
 * clear it, so the dialog asks nothing more. Once it is cleared the
 * initial settings hold again at once, in every tab of the browser.
 *
 * The stored history is no setting, and stays. It has a dialog of its
 * own (`kept-dialog.ts`).
 *
 * @module
 */
import {
  priceMinutesOf,
  type OwnProvider,
  type OwnSettings,
  type PriceChoices,
} from "../../../lib/config/own-settings.ts";
import { byId, within } from "../../../lib/ui/dom.ts";
import { openDialog } from "./dialogs.ts";
import type { LocalSettings } from "./local-settings.ts";
import { everyText } from "./price-updates.ts";

/** What the dialog uses from the rest of the client. */
export interface LocalSettingsDialogDeps {
  /** How often the prices are updated, unless the person picks. */
  readonly prices: PriceChoices;
  /** What the person set in this browser. */
  readonly settings: Pick<LocalSettings, "clear" | "current">;
  /** Called once it is cleared, with what was set. */
  readonly cleared: (before: OwnSettings) => void;
}

/** What the dialog says of each setting. */
export interface LocalSettingsWords {
  /** How often the prices are updated. */
  readonly prices: string;
  /** Which history providers the app asks. */
  readonly providers: string;
}

/** What is said once everything is cleared. */
const CLEARED =
  "Cleared. The initial settings hold again, in every tab of this browser.";

/** What is said when the browser refused to clear it. */
const REFUSED =
  "The browser did not let the app delete what it keeps. The initial " +
  "settings hold until this tab is closed. You can delete it in the " +
  "browser's own settings, under this site's data.";

/**
 * Words how often the prices are updated.
 *
 * @param own - What the person set.
 * @param prices - What the app's settings say.
 * @returns A sentence.
 */
function pricesWords(own: OwnSettings, prices: PriceChoices): string {
  const { usdPriceMinutes } = own;
  const often = `updated ${everyText(priceMinutesOf(own, prices))}`;
  if (usdPriceMinutes === undefined) {
    return `Not set: ${often}, the app's initial setting.`;
  }
  return prices.updateChoices.includes(usdPriceMinutes)
    ? `Set: ${often}.`
    : `Set to a choice the app no longer offers: ${often}.`;
}

/**
 * Words which history providers the app asks.
 *
 * An address the person added can have a key in it as well, which the
 * app cannot tell. So only the keys to the app's own providers are
 * counted, and said to be that.
 *
 * @param list - The person's own list; missing when none is set.
 * @returns A sentence.
 */
function providersWords(list: ReadonlyArray<OwnProvider> | undefined): string {
  if (list === undefined) {
    return "Not set: the app's initial list.";
  }
  const keys = list.filter(({ key }) => key !== undefined).length;
  const of = `${list.length} ${list.length === 1 ? "provider" : "providers"}`;
  const withKeys =
    keys === 0
      ? ""
      : `, with your ${keys === 1 ? "key" : "keys"} to ${keys} of them`;
  return `Set: your own list of ${of}${withKeys}.`;
}

/**
 * Words what is set, and what holds where nothing is.
 *
 * @param own - What the person set.
 * @param prices - What the app's settings say of the prices.
 * @returns A sentence for each setting. None holds a key or an address.
 */
export function localSettingsWords(
  own: OwnSettings,
  prices: PriceChoices,
): LocalSettingsWords {
  return {
    prices: pricesWords(own, prices),
    providers: providersWords(own.historyProviders),
  };
}

/**
 * Sets up the dialog and the Settings item that opens it.
 *
 * @param deps - What the person set, and what is to follow a clearing.
 */
export function setUpLocalSettingsDialog(deps: LocalSettingsDialogDeps): void {
  const { prices, settings } = deps;
  const dialog = byId("gofurs-local-settings", HTMLDialogElement);
  const status = byId("gofurs-local-settings-status", HTMLParagraphElement);
  const clear = byId("gofurs-local-settings-clear", HTMLButtonElement);
  const close = within(dialog, "button[value=close]", HTMLButtonElement);

  const draw = (said: string): void => {
    const own = settings.current();
    const words = localSettingsWords(own, prices);
    byId("gofurs-local-settings-prices", HTMLElement).textContent =
      words.prices;
    byId("gofurs-local-settings-providers", HTMLElement).textContent =
      words.providers;
    status.textContent = said;
    clear.disabled = Object.keys(own).length === 0;
  };

  clear.addEventListener("click", () => {
    const before = settings.current();
    const outcome = settings.clear();
    /*- The button is off once nothing is set, and would drop the
        focus. */
    close.focus();
    draw(outcome === "kept" ? CLEARED : REFUSED);
    deps.cleared(before);
  });
  byId("gofurs-open-local-settings", HTMLButtonElement).addEventListener(
    "click",
    () => {
      draw("");
      openDialog(dialog);
    },
  );
}
