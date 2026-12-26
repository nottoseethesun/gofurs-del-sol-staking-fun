/**
 * Tests for the settings of three of the app's features
 * (`lib/config/feature-settings.ts`): prices in US dollars
 * (`prices.json`), the calendar files of unlock dates
 * (`calendar.json`), and the reads of the chain's past, with what the
 * page's browser keeps of it (`history.json`).
 *
 * Each loader reads the shipped defaults, then a file of the test's
 * own, then one override at a time on top of the shipped defaults. A
 * wrong value is refused with a message that names the file and the
 * key. This machine's own overrides are never read.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  loadCalendarSettings,
  loadHistorySettings,
  loadPriceSettings,
} from "../lib/config/feature-settings.ts";
import {
  assertWholeBounds,
  onlyFile,
  refusalOf,
  type WholeBounds,
} from "./helpers/base-config-refusal.ts";
import { overriding, shipped } from "./helpers/config.ts";

/** A whole `prices.json` of the tests' own; no value is the shipped one. */
const PRICES_FILE = {
  cacheSeconds: 30,
  poolsConsidered: 20,
  poolsTried: 1,
  minLiquidityUsd: 0,
  freshMinutes: 1,
  maxAgeDays: 180,
  timeoutSeconds: 120,
};

/** `prices.json`'s whole numbers, each with the least and the most it may be. */
const PRICES_BOUNDS: ReadonlyArray<WholeBounds> = [
  ["cacheSeconds", 30, 86_400],
  ["poolsConsidered", 1, 20],
  ["poolsTried", 1, 5],
  ["minLiquidityUsd", 0, 1_000_000_000],
  ["freshMinutes", 1, 10_080],
  ["maxAgeDays", 1, 180],
  ["timeoutSeconds", 1, 120],
];

/** A whole `calendar.json` of the tests' own. */
const CALENDAR_FILE = { reminderHoursBefore: 720, eventMinutes: 5 };

/** `calendar.json`'s whole numbers, each with its bounds. */
const CALENDAR_BOUNDS: ReadonlyArray<WholeBounds> = [
  ["reminderHoursBefore", 1, 720],
  ["eventMinutes", 5, 1_440],
];

/** A whole `history.json` of the tests' own. */
const HISTORY_FILE = {
  pages: 1,
  retrySeconds: 5,
  unusedNumbersToStop: 64,
  cacheMinutes: 1_440,
  transactionsKept: 100,
  browser: { wallets: 3, characters: 50_000 },
};

/**
 * `history.json`'s whole numbers, each with its bounds. A browser gives
 * one site about five million characters, so the most the page may
 * keep there is four million, and none at all is a choice too.
 */
const HISTORY_BOUNDS: ReadonlyArray<WholeBounds> = [
  ["pages", 1, 200],
  ["retrySeconds", 5, 3_600],
  ["unusedNumbersToStop", 1, 64],
  ["cacheMinutes", 1, 1_440],
  ["transactionsKept", 100, 100_000],
  ["browser.wallets", 1, 1_000],
  ["browser.characters", 0, 4_000_000],
];

describe("loadPriceSettings", () => {
  test("ships a price kept for 10 minutes, and each time in milliseconds", () => {
    assert.deepEqual(loadPriceSettings(shipped), {
      cacheMs: 600_000,
      poolsConsidered: 5,
      poolsTried: 3,
      minLiquidityUsd: 1_000,
      freshMs: 3_600_000,
      maxAgeMs: 2_592_000_000,
      timeoutMs: 20_000,
    });
  });

  test("turns seconds, minutes and days each into milliseconds", () => {
    assert.deepEqual(loadPriceSettings(onlyFile("prices.json", PRICES_FILE)), {
      cacheMs: 30_000,
      poolsConsidered: 20,
      poolsTried: 1,
      minLiquidityUsd: 0,
      freshMs: 60_000,
      maxAgeMs: 15_552_000_000,
      timeoutMs: 120_000,
    });
  });

  test("an override changes one value, and leaves the rest as shipped", () => {
    const read = overriding("prices.json", { freshMinutes: 15 });
    assert.deepEqual(loadPriceSettings(read), {
      ...loadPriceSettings(shipped),
      freshMs: 900_000,
    });
  });

  test("holds each whole number to its bounds, naming the file and the key", () => {
    assertWholeBounds("prices.json", PRICES_BOUNDS, loadPriceSettings);
  });

  test("refuses a value of the wrong kind, a key it does not take, and a cleared value", () => {
    const refusal = (override: unknown): string =>
      refusalOf(() => loadPriceSettings(overriding("prices.json", override)));
    assert.equal(
      refusal({ poolsTried: true }),
      'config prices.json: "poolsTried" must be a whole number from 1 to 5',
    );
    assert.equal(
      refusal({ stray: 1 }),
      "config prices.json: the file has a key it does not take: stray",
    );
    assert.equal(
      refusal({ maxAgeDays: null }),
      'config prices.json: "maxAgeDays" must be a whole number from 1 to 180',
    );
  });

  test("refuses a file that lacks a key", () => {
    const { minLiquidityUsd: _left, ...lacking } = PRICES_FILE;
    assert.equal(
      refusalOf(() => loadPriceSettings(onlyFile("prices.json", lacking))),
      'config prices.json: "minLiquidityUsd" is missing',
    );
  });

  test("passes over keys that start with _, which are comments", () => {
    const read = overriding("prices.json", {
      _note: "ask less often",
      _cacheSeconds: 1,
      cacheSeconds: 1_800,
    });
    assert.equal(loadPriceSettings(read).cacheMs, 1_800_000);
  });
});

describe("loadCalendarSettings", () => {
  test("ships a reminder a day before a stake unlocks, and an entry of half an hour", () => {
    assert.deepEqual(loadCalendarSettings(shipped), {
      reminderMs: 86_400_000,
      eventMs: 1_800_000,
    });
  });

  test("turns hours and minutes each into milliseconds", () => {
    assert.deepEqual(
      loadCalendarSettings(onlyFile("calendar.json", CALENDAR_FILE)),
      { reminderMs: 2_592_000_000, eventMs: 300_000 },
    );
  });

  test("an override changes one value, and leaves the other as shipped", () => {
    const read = overriding("calendar.json", { reminderHoursBefore: 48 });
    assert.deepEqual(loadCalendarSettings(read), {
      reminderMs: 172_800_000,
      eventMs: 1_800_000,
    });
  });

  test("holds each whole number to its bounds, naming the file and the key", () => {
    assertWholeBounds("calendar.json", CALENDAR_BOUNDS, loadCalendarSettings);
  });

  test("refuses a value of the wrong kind, a key it does not take, and a file that lacks a key", () => {
    const refusal = (override: unknown): string =>
      refusalOf(() =>
        loadCalendarSettings(overriding("calendar.json", override)),
      );
    assert.equal(
      refusal({ eventMinutes: "half an hour" }),
      'config calendar.json: "eventMinutes" must be a whole number from 5 to 1440',
    );
    assert.equal(
      refusal({ reminderDaysBefore: 1 }),
      "config calendar.json: the file has a key it does not take: reminderDaysBefore",
    );
    assert.equal(
      refusalOf(() =>
        loadCalendarSettings(
          onlyFile("calendar.json", { reminderHoursBefore: 720 }),
        ),
      ),
      'config calendar.json: "eventMinutes" is missing',
    );
  });

  test("passes over keys that start with _, which are comments", () => {
    const read = overriding("calendar.json", {
      _note: "a longer entry",
      _eventMinutes: 1,
      eventMinutes: 45,
    });
    assert.equal(loadCalendarSettings(read).eventMs, 2_700_000);
  });
});

describe("loadHistorySettings", () => {
  test("ships 20 pages of an account's past, each time in milliseconds, and a browser that keeps 20 wallets' pasts in two million characters", () => {
    assert.deepEqual(loadHistorySettings(shipped), {
      maxPages: 20,
      retryMs: 60_000,
      emptyRun: 2,
      cacheMs: 600_000,
      transactionsKept: 5_000,
      browser: { wallets: 20, characters: 2_000_000 },
    });
  });

  test("turns seconds and minutes each into milliseconds, and gives the counts and what a browser keeps as they are", () => {
    assert.deepEqual(
      loadHistorySettings(onlyFile("history.json", HISTORY_FILE)),
      {
        maxPages: 1,
        retryMs: 5_000,
        emptyRun: 64,
        cacheMs: 86_400_000,
        transactionsKept: 100,
        browser: { wallets: 3, characters: 50_000 },
      },
    );
  });

  test("an override changes one value, and leaves the rest as shipped", () => {
    const read = overriding("history.json", { pages: 35 });
    assert.deepEqual(loadHistorySettings(read), {
      ...loadHistorySettings(shipped),
      maxPages: 35,
    });
  });

  test("holds each whole number to its bounds, naming the file and the key", () => {
    assertWholeBounds("history.json", HISTORY_BOUNDS, loadHistorySettings);
  });

  test("refuses a value of the wrong kind, a key it does not take, and a file that lacks a key", () => {
    const refusal = (override: unknown): string =>
      refusalOf(() =>
        loadHistorySettings(overriding("history.json", override)),
      );
    assert.equal(
      refusal({ pages: [20] }),
      'config history.json: "pages" must be a whole number from 1 to 200',
    );
    assert.equal(
      refusal({ maxPages: 35 }),
      "config history.json: the file has a key it does not take: maxPages",
    );
    const { cacheMinutes: _left, ...lacking } = HISTORY_FILE;
    assert.equal(
      refusalOf(() => loadHistorySettings(onlyFile("history.json", lacking))),
      'config history.json: "cacheMinutes" is missing',
    );
  });

  test("passes over keys that start with _, which are comments", () => {
    const read = overriding("history.json", {
      _note: "look further for stakes",
      _unusedNumbersToStop: 0,
      unusedNumbersToStop: 8,
    });
    assert.equal(loadHistorySettings(read).emptyRun, 8);
  });

  test("an override of what a browser keeps changes one of its two values, and leaves the other as shipped", () => {
    const read = overriding("history.json", { browser: { wallets: 7 } });
    assert.deepEqual(loadHistorySettings(read), {
      ...loadHistorySettings(shipped),
      browser: { wallets: 7, characters: 2_000_000 },
    });
  });

  test("takes no characters at all for what a browser keeps, which keeps nothing there", () => {
    const read = overriding("history.json", { browser: { characters: 0 } });
    assert.deepEqual(loadHistorySettings(read).browser, {
      wallets: 20,
      characters: 0,
    });
  });

  test("refuses no wallet's past, a negative or fractional count, and more characters than four million", () => {
    const refusal = (browser: unknown): string =>
      refusalOf(() =>
        loadHistorySettings(overriding("history.json", { browser })),
      );
    const wallets =
      'config history.json: "browser.wallets" must be a whole number from 1 to 1000';
    const characters =
      'config history.json: "browser.characters" must be a whole number from 0 to 4000000';
    assert.equal(refusal({ wallets: 0 }), wallets);
    assert.equal(refusal({ wallets: -3 }), wallets);
    assert.equal(refusal({ wallets: 2.5 }), wallets);
    assert.equal(refusal({ characters: -1 }), characters);
    assert.equal(refusal({ characters: 1_000.5 }), characters);
    assert.equal(refusal({ characters: 4_000_001 }), characters);
  });

  test("refuses a file that does not say what a browser keeps, or says only a part of it", () => {
    const { browser: _left, ...lacking } = HISTORY_FILE;
    assert.equal(
      refusalOf(() => loadHistorySettings(onlyFile("history.json", lacking))),
      'config history.json: "browser" is missing',
    );
    const partly = { ...lacking, browser: { wallets: 3 } };
    assert.equal(
      refusalOf(() => loadHistorySettings(onlyFile("history.json", partly))),
      'config history.json: "browser.characters" is missing',
    );
  });

  test("refuses a key that what a browser keeps does not take, and a value that is no group of settings", () => {
    const refusal = (browser: unknown): string =>
      refusalOf(() =>
        loadHistorySettings(overriding("history.json", { browser })),
      );
    assert.equal(
      refusal({ days: 7 }),
      'config history.json: "browser" has a key it does not take: days',
    );
    assert.equal(
      refusal(2_000_000),
      'config history.json: "browser" must be an object',
    );
  });
});
