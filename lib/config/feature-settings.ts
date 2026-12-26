/**
 * The settings of three of the app's features:
 * `config/defaults/prices.json` for prices in US dollars,
 * `config/defaults/calendar.json` for the calendar files of unlock
 * dates, and `config/defaults/history.json` for the reads of the
 * chain's past. Each has this machine's override merged, and is
 * checked and typed.
 *
 * @module
 */
import type { SchemaObject } from "ajv/dist/2020.js";
import type { ReadConfigText } from "./load.ts";
import { loadChecked, strictObject, whole } from "./schema.ts";

/** How prices in US dollars are asked for and kept. */
export interface PriceSettings {
  /** How long a price is kept before it is asked for again, in ms. */
  readonly cacheMs: number;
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
  /** How many never-used stake numbers in a row end the look for more. */
  readonly emptyRun: number;
  /** How long a wallet's past is kept before it is read again, in ms. */
  readonly cacheMs: number;
  /** How many past transactions are kept in memory. */
  readonly transactionsKept: number;
  /** What the page's browser keeps of the past, in its local storage. */
  readonly browser: BrowserKeeping;
}

/** How much of the chain's past the page's browser keeps. */
export interface BrowserKeeping {
  /** How many wallets' pasts it keeps, the most recently seen. */
  readonly wallets: number;
  /** The most characters all of it may take; 0 keeps nothing. */
  readonly characters: number;
}

/**
 * `prices.json`'s schema.
 *
 * @returns The schema.
 */
export function pricesFileSchema(): SchemaObject {
  return strictObject({
    cacheSeconds: whole(30, 86_400),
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
    unusedNumbersToStop: whole(1, 64),
    cacheMinutes: whole(1, 1_440),
    transactionsKept: whole(100, 100_000),
    browser: strictObject({
      wallets: whole(1, 1_000),
      characters: whole(0, 4_000_000),
    }),
  });
}

/**
 * Loads the settings for prices in US dollars.
 *
 * @param read - Reads a config file's text.
 * @returns The settings.
 * @throws {ConfigError} When `prices.json` breaks its schema.
 */
export function loadPriceSettings(read: ReadConfigText): PriceSettings {
  const file = loadChecked<{
    readonly cacheSeconds: number;
    readonly poolsConsidered: number;
    readonly poolsTried: number;
    readonly minLiquidityUsd: number;
    readonly freshMinutes: number;
    readonly maxAgeDays: number;
    readonly timeoutSeconds: number;
  }>("prices.json", pricesFileSchema(), read);
  return {
    cacheMs: file.cacheSeconds * 1_000,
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
    readonly unusedNumbersToStop: number;
    readonly cacheMinutes: number;
    readonly transactionsKept: number;
    readonly browser: BrowserKeeping;
  }>("history.json", historyFileSchema(), read);
  return {
    maxPages: file.pages,
    retryMs: file.retrySeconds * 1_000,
    emptyRun: file.unusedNumbersToStop,
    cacheMs: file.cacheMinutes * 60_000,
    transactionsKept: file.transactionsKept,
    browser: file.browser,
  };
}
