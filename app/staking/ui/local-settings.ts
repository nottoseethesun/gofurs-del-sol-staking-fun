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
 * - **Read each time it is used.** Another tab of this browser may have
 *   changed it. So no tab ever goes by a setting that was cleared or
 *   replaced in another.
 * - **Checked each time it is read.** A stored value of any other shape
 *   than the client writes counts as nothing set, and is not mended
 *   (`lib/config/own-settings.ts`).
 * - **Never lost without a word.** A browser may refuse to store a
 *   setting. That one then holds until the tab is closed, over what the
 *   browser stores, and the person is told so.
 * - **A changed list takes the place of the one it was made from, and of
 *   no other.** The server works it out, and may check a provider for
 *   seconds first. Another tab may set another list meanwhile, and the
 *   person may clear the settings. The change is then turned down
 *   ({@link LocalSettings.replaceList}).
 * - **A clearing holds in every tab.** The browser tells the others of it
 *   a moment late. As a tab hears of it, it lets go of what it alone held.
 *   It also removes its own last write, if that crossed the clearing and
 *   is still what the browser stores (`lib/ui/browser-store.ts`).
 * - **Never in the log.** A list can hold a key, or an address with a
 *   key in it. The log says what is set, and never the value of a key
 *   or an address.
 *
 * `spec/settings.pml` checks the rules of storing and clearing in every
 * order of events, in two tabs at once.
 *
 * @module
 */
import {
  ownSettingsOf,
  type OwnProvider,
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

/** What was set as a change of the history providers was asked for. */
export interface AskedFrom {
  /** What its request brought along. */
  readonly along: OwnBody;
  /** How often everything had been cleared as the person asked for it. */
  readonly clearings: number;
}

/** What a person set, as this browser keeps it. */
export interface LocalSettings {
  /** What is set now, in this tab or another. */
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
   * Sets the list of history providers that came of a change, in place of
   * the list the change was made from.
   *
   * @param from - What was set as the change was asked for.
   * @param changed - The list that came of it.
   * @returns How the write ended; `null` when nothing was set, since the
   *   list was changed or the settings were cleared meanwhile.
   */
  readonly replaceList: (
    from: AskedFrom,
    changed: ReadonlyArray<OwnProvider>,
  ) => StoreOutcome | null;
  /**
   * How often everything was cleared since the page was opened: in this
   * tab or, once the browser has told of it, in another.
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
 * Puts the list of history providers that is set into one text, so that
 * two can be compared.
 *
 * @param along - What a request brings along.
 * @returns The text. It can hold a key, and is never logged.
 */
function listText({ own }: OwnBody): string {
  return JSON.stringify(own?.historyProviders ?? null);
}

/**
 * Builds the keeping of what a person set.
 *
 * @param store - The value kept in the browser.
 * @returns The keeping.
 */
export function createLocalSettings(
  store: Pick<BrowserStore, "clear" | "onCleared" | "read" | "write">,
): LocalSettings {
  /*- What the browser did not store. It holds in this tab alone. */
  let unstored: OwnSettings = {};
  /*- Whether the browser did not let go of what the person cleared. This
      tab then goes by what is stored no more. */
  let isLeft = false;
  /*- A stored value that does not fit is said once, not at each use. */
  let isSaid = false;
  let clearings = 0;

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

  const current = (): OwnSettings => ({
    ...(isLeft ? {} : stored()),
    ...unstored,
  });

  const along = (): OwnBody => {
    const own = current();
    return Object.keys(own).length === 0 ? {} : { own };
  };

  const set = (change: OwnSettings): StoreOutcome => {
    const next = { ...current(), ...change };
    const outcome = store.write(next);
    if (outcome === "kept") {
      unstored = {};
      isLeft = false;
    } else {
      unstored = { ...unstored, ...change };
    }
    pageLog.info(
      `[settings] set now: ${setText(next)}; stored= ${outcome === "kept"}`,
    );
    return outcome;
  };

  /*- The browser's news that another tab cleared the settings. A write of
      this tab's may have crossed that clearing. */
  store.onCleared((isCrossed) => {
    clearings += 1;
    unstored = {};
    isLeft = false;
    if (isCrossed) {
      store.clear();
      pageLog.info("[settings] this tab's write crossed a clearing: removed");
    }
    pageLog.info("[settings] cleared in another tab");
  });

  pageLog.info(`[settings] set in this browser: ${setText(current())}`);
  return {
    current,
    along,
    orderAlong: () => {
      const { rpcOrder } = current();
      return rpcOrder === undefined ? {} : { own: { rpcOrder } };
    },
    set,
    replaceList: (from, changed) =>
      clearings === from.clearings && listText(along()) === listText(from.along)
        ? set({ historyProviders: changed })
        : null,
    clearings: () => clearings,
    clear: () => {
      const outcome = store.clear();
      clearings += 1;
      unstored = {};
      isLeft = outcome !== "kept";
      pageLog.info(`[settings] cleared; stored= ${outcome === "kept"}`);
      return outcome;
    },
  };
}
