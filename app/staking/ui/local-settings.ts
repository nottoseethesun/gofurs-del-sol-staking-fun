/**
 * What a person set in the app's Settings menu, as this browser keeps
 * it: how often the USD prices are updated, and the history providers,
 * with the keys to those that need one.
 *
 * The app's initial settings are the server's, and come with the
 * client's HTML (`client-info.ts`). What is set here takes precedence.
 * It is kept in the browser's local storage, and nowhere else. The
 * server is sent it along with each request whose answer goes by it
 * ({@link LocalSettings.along}), and keeps none of it.
 *
 * - **Read each time it is used.** Another tab of this browser may have
 *   changed it. So no tab ever goes by a setting that was cleared or
 *   replaced in another.
 * - **Checked each time it is read.** A stored value of any other shape
 *   than the client writes counts as nothing set, and is not mended
 *   (`lib/config/own-settings.ts`).
 * - **Never lost without a word.** A browser may refuse to store it. It
 *   then holds until the tab is closed, and the person is told so.
 * - **Never in the log.** A list can hold a key, or an address with a
 *   key in it. The log says what is set, and never the value of a key
 *   or an address.
 *
 * @module
 */
import {
  ownSettingsOf,
  type OwnSettings,
} from "../../../lib/config/own-settings.ts";
import type { OwnBody } from "../../../lib/staking/api-paths.ts";
import type {
  BrowserStore,
  StoreOutcome,
} from "../../../lib/ui/browser-store.ts";
import { pageLog } from "../../../lib/ui/page-log.ts";

/** The key the settings stand under in the browser's storage. */
export const SETTINGS_KEY = "gofurs-del-sol-staking:settings";

/** What is said of a setting that the browser did not store. */
export const NOT_STORED =
  "This browser did not let the app store that, so it holds only until " +
  "this tab is closed.";

/** What a person set, as this browser keeps it. */
export interface LocalSettings {
  /** What is set now, in this tab or another. */
  readonly current: () => OwnSettings;
  /** What a request brings along when its answer goes by the settings. */
  readonly along: () => OwnBody;
  /**
   * Sets something, and leaves the rest as it is.
   *
   * @returns How the write ended. A setting that was not stored holds
   *   all the same, until the tab is closed.
   */
  readonly set: (change: OwnSettings) => StoreOutcome;
  /**
   * Clears everything that is set.
   *
   * @returns How it ended. Where the browser refused, what it keeps is
   *   not used in this tab any more.
   */
  readonly clear: () => StoreOutcome;
}

/**
 * Says what is set, for the log: never a key, and never an address.
 *
 * @param own - What is set.
 * @returns Such as `USD prices every 5 minutes; 3 history providers,
 *   keys= 1`; `nothing` when nothing is set.
 */
export function setText(own: OwnSettings): string {
  const { usdPriceMinutes, historyProviders } = own;
  const keys = (historyProviders ?? []).filter(({ key }) => key !== undefined);
  const said = [
    ...(usdPriceMinutes === undefined
      ? []
      : [`USD prices every ${usdPriceMinutes} minutes`]),
    ...(historyProviders === undefined
      ? []
      : [`${historyProviders.length} history providers, keys= ${keys.length}`]),
  ];
  return said.length === 0 ? "nothing" : said.join("; ");
}

/**
 * Builds the keeping of what a person set.
 *
 * @param store - The value kept in the browser.
 * @returns The keeping.
 */
export function createLocalSettings(
  store: Pick<BrowserStore, "clear" | "read" | "write">,
): LocalSettings {
  /*- What holds in this tab alone, since the browser did not store it;
      `null` when the storage has the last word. */
  let unstored: OwnSettings | null = null;
  /*- A stored value that does not fit is said once, not at each use. */
  let isSaid = false;

  const stored = (): OwnSettings => {
    const value = store.read();
    if (value === null) {
      return {};
    }
    const own = ownSettingsOf(value);
    if (own === null && !isSaid) {
      isSaid = true;
      pageLog.warn(
        "[settings] what this browser stores of the settings does not fit: " +
          "it counts as nothing set",
      );
    }
    return own ?? {};
  };

  const current = (): OwnSettings => unstored ?? stored();

  pageLog.info(`[settings] set in this browser: ${setText(current())}`);
  return {
    current,
    along: () => {
      const own = current();
      return Object.keys(own).length === 0 ? {} : { own };
    },
    set: (change) => {
      const next = { ...current(), ...change };
      const outcome = store.write(next);
      unstored = outcome === "kept" ? null : next;
      pageLog.info(
        `[settings] set now: ${setText(next)}; stored= ${outcome === "kept"}`,
      );
      return outcome;
    },
    clear: () => {
      const outcome = store.clear();
      unstored = outcome === "kept" ? null : {};
      pageLog.info(`[settings] cleared; stored= ${outcome === "kept"}`);
      return outcome;
    },
  };
}
