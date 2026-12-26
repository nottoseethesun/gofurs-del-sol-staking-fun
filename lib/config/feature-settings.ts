/**
 * The settings of five of the app's features:
 * `config/defaults/prices.json` for prices in US dollars,
 * `config/defaults/calendar.json` for the calendar files of unlock
 * dates, `config/defaults/history.json` for the reads of the chain's
 * past, `config/defaults/updates.json` for the check for a newer
 * version, and `config/defaults/donation.json` for the Donate dialog.
 * Each has this machine's override merged, and is checked and typed.
 *
 * @module
 */
import type { SchemaObject } from "ajv/dist/2020.js";
import type { ReadConfigText } from "./load.ts";
import { MOST_MINUTES } from "./own-settings.ts";
import {
  ADDRESS,
  HTTPS_URL,
  invalidValue,
  loadChecked,
  strictObject,
  whole,
} from "./schema.ts";

/** How prices in US dollars are asked for and kept. */
export interface PriceSettings {
  /**
   * The minutes from one asking for the prices to the next, unless a
   * person picks others in the app.
   */
  readonly updateMinutes: number;
  /** The minutes a person can pick from. */
  readonly updateChoices: ReadonlyArray<number>;
  /** How many of the pools listed first are looked at. */
  readonly poolsConsidered: number;
  /** How many pools, deepest first, are asked for a candle. */
  readonly poolsTried: number;
  /** The least a pool must hold, in US dollars, to be asked. */
  readonly minLiquidityUsd: number;
  /** A candle younger than this is taken at once, in ms. */
  readonly freshMs: number;
  /** A candle older than this gives no price, in ms. */
  readonly maxAgeMs: number;
  /** How long one request may take, in ms. */
  readonly timeoutMs: number;
}

/** How the calendar files are made. */
export interface CalendarSettings {
  /** How long before a stake unlocks its reminder is set, in ms. */
  readonly reminderMs: number;
  /** How long each calendar entry lasts, in ms. */
  readonly eventMs: number;
}

/** How the chain's past is read. */
export interface HistorySettings {
  /** The most pages of one account's past transactions that are read. */
  readonly maxPages: number;
  /** How long after a failed read of the pool's past it is tried again. */
  readonly retryMs: number;
  /** How long the Stats figures wait for a read of the pool's past, in ms. */
  readonly statsWaitMs: number;
  /** How many never-used stake numbers in a row end the look for more. */
  readonly emptyRun: number;
  /** How long a wallet's past is kept before it is read again, in ms. */
  readonly cacheMs: number;
  /** How many past transactions are kept in memory. */
  readonly transactionsKept: number;
  /**
   * How many lists of providers that people set for themselves are read
   * through at once, besides the one of `rpc.json`.
   */
  readonly listsKept: number;
  /** What a browser keeps of the past, in its local storage. */
  readonly browser: BrowserKeeping;
}

/** How much of the chain's past a browser keeps. */
export interface BrowserKeeping {
  /** How many wallets' pasts it keeps, the most recently seen. */
  readonly wallets: number;
  /** The most characters all of it may take; 0 keeps nothing. */
  readonly characters: number;
}

/** Where the app looks for a newer version of itself. */
export interface UpdateSettings {
  /** The address that answers with the project's latest release. */
  readonly latestRelease: string;
  /** The address that answers with the app's latest version at npm. */
  readonly latestPackage: string;
  /** The project's page of its latest release. */
  readonly releasePage: string;
  /** How long an answer is kept before it is asked for again, in ms. */
  readonly cacheMs: number;
  /** How long one question may take, in ms. */
  readonly timeoutMs: number;
}

/**
 * `prices.json`'s schema.
 *
 * @returns The schema.
 */
export function pricesFileSchema(): SchemaObject {
  return strictObject({
    updateMinutes: whole(1, MOST_MINUTES),
    updateChoices: {
      type: "array",
      items: whole(1, MOST_MINUTES),
      minItems: 1,
      maxItems: 6,
      uniqueItems: true,
    },
    poolsConsidered: whole(1, 20),
    poolsTried: whole(1, 5),
    minLiquidityUsd: whole(0, 1_000_000_000),
    freshMinutes: whole(1, 10_080),
    maxAgeDays: whole(1, 180),
    timeoutSeconds: whole(1, 120),
  });
}

/**
 * `calendar.json`'s schema.
 *
 * @returns The schema.
 */
export function calendarFileSchema(): SchemaObject {
  return strictObject({
    reminderHoursBefore: whole(1, 720),
    eventMinutes: whole(5, 1_440),
  });
}

/**
 * `history.json`'s schema.
 *
 * @returns The schema.
 */
export function historyFileSchema(): SchemaObject {
  return strictObject({
    pages: whole(1, 200),
    retrySeconds: whole(5, 3_600),
    statsWaitSeconds: whole(1, 60),
    unusedNumbersToStop: whole(1, 64),
    cacheMinutes: whole(1, 1_440),
    transactionsKept: whole(100, 100_000),
    listsKept: whole(1, 100),
    browser: strictObject({
      wallets: whole(1, 1_000),
      characters: whole(0, 4_000_000),
    }),
  });
}

/**
 * `updates.json`'s schema.
 *
 * @returns The schema.
 */
export function updatesFileSchema(): SchemaObject {
  return strictObject({
    latestRelease: HTTPS_URL,
    latestPackage: HTTPS_URL,
    releasePage: HTTPS_URL,
    cacheMinutes: whole(1, 1_440),
    timeoutSeconds: whole(1, 120),
  });
}

/**
 * `donation.json`'s schema.
 *
 * @returns The schema.
 */
export function donationFileSchema(): SchemaObject {
  return strictObject({ address: ADDRESS });
}

/**
 * Loads the settings for prices in US dollars.
 *
 * @param read - Reads a config file's text.
 * @returns The settings.
 * @throws {ConfigError} When `prices.json` breaks its schema, or its
 *   `updateMinutes` is none of its `updateChoices`.
 */
export function loadPriceSettings(read: ReadConfigText): PriceSettings {
  const file = loadChecked<{
    readonly updateMinutes: number;
    readonly updateChoices: ReadonlyArray<number>;
    readonly poolsConsidered: number;
    readonly poolsTried: number;
    readonly minLiquidityUsd: number;
    readonly freshMinutes: number;
    readonly maxAgeDays: number;
    readonly timeoutSeconds: number;
  }>("prices.json", pricesFileSchema(), read);
  if (!file.updateChoices.includes(file.updateMinutes)) {
    throw invalidValue(
      "prices.json",
      "updateMinutes",
      `must be one of updateChoices: ${file.updateChoices.join(", ")}`,
    );
  }
  return {
    updateMinutes: file.updateMinutes,
    updateChoices: file.updateChoices,
    poolsConsidered: file.poolsConsidered,
    poolsTried: file.poolsTried,
    minLiquidityUsd: file.minLiquidityUsd,
    freshMs: file.freshMinutes * 60_000,
    maxAgeMs: file.maxAgeDays * 86_400_000,
    timeoutMs: file.timeoutSeconds * 1_000,
  };
}

/**
 * Loads the settings for the calendar files.
 *
 * @param read - Reads a config file's text.
 * @returns The settings.
 * @throws {ConfigError} When `calendar.json` breaks its schema.
 */
export function loadCalendarSettings(read: ReadConfigText): CalendarSettings {
  const file = loadChecked<{
    readonly reminderHoursBefore: number;
    readonly eventMinutes: number;
  }>("calendar.json", calendarFileSchema(), read);
  return {
    reminderMs: file.reminderHoursBefore * 3_600_000,
    eventMs: file.eventMinutes * 60_000,
  };
}

/**
 * Loads the settings for the reads of the chain's past.
 *
 * @param read - Reads a config file's text.
 * @returns The settings.
 * @throws {ConfigError} When `history.json` breaks its schema.
 */
export function loadHistorySettings(read: ReadConfigText): HistorySettings {
  const file = loadChecked<{
    readonly pages: number;
    readonly retrySeconds: number;
    readonly statsWaitSeconds: number;
    readonly unusedNumbersToStop: number;
    readonly cacheMinutes: number;
    readonly transactionsKept: number;
    readonly listsKept: number;
    readonly browser: BrowserKeeping;
  }>("history.json", historyFileSchema(), read);
  return {
    maxPages: file.pages,
    retryMs: file.retrySeconds * 1_000,
    statsWaitMs: file.statsWaitSeconds * 1_000,
    emptyRun: file.unusedNumbersToStop,
    cacheMs: file.cacheMinutes * 60_000,
    transactionsKept: file.transactionsKept,
    listsKept: file.listsKept,
    browser: file.browser,
  };
}

/**
 * Loads the settings for the check for a newer version.
 *
 * @param read - Reads a config file's text.
 * @returns The settings.
 * @throws {ConfigError} When `updates.json` breaks its schema.
 */
export function loadUpdateSettings(read: ReadConfigText): UpdateSettings {
  const file = loadChecked<{
    readonly latestRelease: string;
    readonly latestPackage: string;
    readonly releasePage: string;
    readonly cacheMinutes: number;
    readonly timeoutSeconds: number;
  }>("updates.json", updatesFileSchema(), read);
  return {
    latestRelease: file.latestRelease,
    latestPackage: file.latestPackage,
    releasePage: file.releasePage,
    cacheMs: file.cacheMinutes * 60_000,
    timeoutMs: file.timeoutSeconds * 1_000,
  };
}

/**
 * Loads the address that a person can send a gift to.
 *
 * @param read - Reads a config file's text.
 * @returns The address.
 * @throws {ConfigError} When `donation.json` breaks its schema.
 */
export function loadDonationAddress(read: ReadConfigText): string {
  return loadChecked<{ readonly address: string }>(
    "donation.json",
    donationFileSchema(),
    read,
  ).address;
}
