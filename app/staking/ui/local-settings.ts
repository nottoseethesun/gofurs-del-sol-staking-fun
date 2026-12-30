/**
 * What a person set in the app's Settings menu, as this browser keeps
 * it: how often the USD prices are updated, the order of the rpc
 * endpoints, and the history providers, with the keys to those that need
 * one.
 *
 * The app's initial settings are the server's, and come with the
 * client's HTML (`client-info.ts`). What is set here takes precedence.
 * It is kept in the browser's local storage, and nowhere else. The
 * server is sent it along with each request whose answer goes by it
 * ({@link LocalSettings.along}), and writes none of it down. A request
 * that reads or changes the network as it is now needs only the order of
 * the rpc endpoints ({@link LocalSettings.orderAlong}), and is sent no
 * key.
 *
 * - **Each tab runs by itself.** A tab reads what is stored as it opens.
 *   From then on it goes by that, and by what the person sets in it, until
 *   it is reloaded. No tab reacts to what another one does.
 * - **All open tabs use the same storage.** So a tab stores only what the
 *   person changes in it. The rest of what is stored stays as it is, since
 *   another tab may have set it.
 * - **Checked as it is read.** A stored value of any other shape than the
 *   client writes counts as nothing set, and is not mended
 *   (`lib/config/own-settings.ts`).
 * - **Never lost without a word.** A browser may refuse to store a
 *   setting. That one then holds until the tab is closed, and the person
 *   is told so.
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
  /** What is set now, in this tab. */
  readonly current: () => OwnSettings;
  /** What a request brings along when its answer goes by the settings. */
  readonly along: () => OwnBody;
  /** The same, of the order of the rpc endpoints alone. */
  readonly orderAlong: () => OwnBody;
  /**
   * Sets something, and leaves the rest as it is.
   *
   * @returns How the write ended. A setting that was not stored holds
   *   all the same, until the tab is closed.
   */
  readonly set: (change: OwnSettings) => StoreOutcome;
  /**
   * How often everything was cleared in this tab since it was opened. A
   * change of the history providers can take seconds. So whoever stores
   * what came of it can tell whether the person cleared the settings
   * meanwhile.
   */
  readonly clearings: () => number;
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
  const { usdPriceMinutes, rpcOrder, historyProviders } = own;
  const keys = (historyProviders ?? []).filter(({ key }) => key !== undefined);
  const said = [
    ...(usdPriceMinutes === undefined
      ? []
      : [`USD prices every ${usdPriceMinutes} minutes`]),
    ...(rpcOrder === undefined
      ? []
      : [`rpc endpoints in the order ${rpcOrder.join(", ")}`]),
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
export function createLocalSettings(store: BrowserStore): LocalSettings {
  const stored = (): OwnSettings => {
    const value = store.read();
    const own = value === null ? {} : ownSettingsOf(value);
    if (own === null) {
      pageLog.warn(
        "[settings] what this browser stores of the settings does not fit: " +
          "it counts as nothing set",
      );
    }
    return own ?? {};
  };

  /*- What this tab goes by: read once, as the page opens. */
  let own = stored();
  let clearings = 0;

  pageLog.info(`[settings] set in this browser: ${setText(own)}`);
  return {
    current: () => own,
    along: () => (Object.keys(own).length === 0 ? {} : { own }),
    orderAlong: () => {
      const { rpcOrder } = own;
      return rpcOrder === undefined ? {} : { own: { rpcOrder } };
    },
    set: (change) => {
      own = { ...own, ...change };
      /*- Another tab may have set the rest of what is stored. */
      const outcome = store.write({ ...stored(), ...change });
      pageLog.info(
        `[settings] set now: ${setText(own)}; stored= ${outcome === "kept"}`,
      );
      return outcome;
    },
    clearings: () => clearings,
    clear: () => {
      own = {};
      clearings += 1;
      const outcome = store.clear();
      pageLog.info(`[settings] cleared; stored= ${outcome === "kept"}`);
      return outcome;
    },
  };
}
