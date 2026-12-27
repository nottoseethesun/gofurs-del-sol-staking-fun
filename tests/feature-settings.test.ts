/**
 * Tests for the settings of four of the app's features
 * (`lib/config/feature-settings.ts`): prices in US dollars
 * (`prices.json`), the calendar files of unlock dates
 * (`calendar.json`), the reads of the chain's past, with what the
 * page's browser keeps of it (`history.json`), and the check for a
 * newer version (`updates.json`).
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
import { APP_PACKAGE } from "../lib/app-name.ts";
import {
  loadCalendarSettings,
  loadHistorySettings,
  loadPriceSettings,
  loadUpdateSettings,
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
  updateMinutes: 45,
  updateChoices: [45, 1, 1_440],
  poolsConsidered: 20,
  poolsTried: 1,
  minLiquidityUsd: 0,
  freshMinutes: 1,
  maxAgeDays: 180,
  timeoutSeconds: 120,
};

/**
 * `prices.json`'s whole numbers, each with the least and the most it
 * may be. How often the prices are updated is checked apart, since it
 * must be one of the choices too.
 */
const PRICES_BOUNDS: ReadonlyArray<WholeBounds> = [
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
  statsWaitSeconds: 1,
  unusedNumbersToStop: 64,
  cacheMinutes: 1_440,
  transactionsKept: 100,
  listsKept: 2,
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
  ["statsWaitSeconds", 1, 60],
  ["unusedNumbersToStop", 1, 64],
  ["cacheMinutes", 1, 1_440],
  ["transactionsKept", 100, 100_000],
  ["listsKept", 1, 100],
  ["browser.wallets", 1, 1_000],
  ["browser.characters", 0, 4_000_000],
];

/** A whole `updates.json` of the tests' own. */
const UPDATES_FILE = {
  latestRelease: "https://api.example/latest",
  latestPackage: "https://registry.example/latest",
  releasePage: "https://example/releases/latest",
  cacheMinutes: 1_440,
  timeoutSeconds: 120,
};

/** `updates.json`'s whole numbers, each with its bounds. */
const UPDATES_BOUNDS: ReadonlyArray<WholeBounds> = [
  ["cacheMinutes", 1, 1_440],
  ["timeoutSeconds", 1, 120],
];

describe("loadPriceSettings", () => {
  test("ships prices updated every 10 minutes, with 5 minutes, 10 minutes and an hour to pick from, and each time in milliseconds", () => {
    assert.deepEqual(loadPriceSettings(shipped), {
      updateMinutes: 10,
      updateChoices: [5, 10, 60],
      poolsConsidered: 5,
      poolsTried: 3,
      minLiquidityUsd: 1_000,
      freshMs: 3_600_000,
      maxAgeMs: 2_592_000_000,
      timeoutMs: 20_000,
    });
  });

  test("turns seconds, minutes and days each into milliseconds, and gives the minutes of an update as they are", () => {
    assert.deepEqual(loadPriceSettings(onlyFile("prices.json", PRICES_FILE)), {
      updateMinutes: 45,
      updateChoices: [45, 1, 1_440],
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
      _note: "look at more pools",
      _poolsConsidered: 0,
      poolsConsidered: 12,
    });
    assert.equal(loadPriceSettings(read).poolsConsidered, 12);
  });

  test("an override's choices replace the shipped ones whole, and one of them must be how often the prices are updated", () => {
    const load = (override: unknown): ReturnType<typeof loadPriceSettings> =>
      loadPriceSettings(overriding("prices.json", override));
    const { updateMinutes, updateChoices } = load({
      updateMinutes: 15,
      updateChoices: [15, 30],
    });
    assert.equal(updateMinutes, 15);
    assert.deepEqual(updateChoices, [15, 30]);
    assert.equal(
      refusalOf(() => load({ updateMinutes: 15 })),
      'config prices.json: "updateMinutes" must be one of updateChoices: 5, 10, 60',
    );
    assert.equal(
      refusalOf(() => load({ updateChoices: [5, 60] })),
      'config prices.json: "updateMinutes" must be one of updateChoices: 5, 60',
    );
  });

  test("refuses choices that are none, too many, twice the same, or out of a day's bounds", () => {
    const refusal = (updateChoices: unknown): string =>
      refusalOf(() =>
        loadPriceSettings(overriding("prices.json", { updateChoices })),
      );
    assert.equal(
      refusal([]),
      'config prices.json: "updateChoices" holds 0 entries; from 1 to 6 are allowed',
    );
    assert.equal(
      refusal([10, 1, 2, 3, 4, 5, 6]),
      'config prices.json: "updateChoices" holds 7 entries; from 1 to 6 are allowed',
    );
    assert.equal(
      refusal([10, 5, 10]),
      'config prices.json: "updateChoices[2]" repeats updateChoices[0]: 10',
    );
    for (const minutes of [0, 1_441, 2.5, "5"]) {
      assert.equal(
        refusal([10, minutes]),
        'config prices.json: "updateChoices[1]" must be a whole number from 1 to 1440',
      );
    }
  });
});

describe("loadUpdateSettings", () => {
  test("ships GitHub's answer on this project's latest release, npm's on the package's latest version, 5 minutes for keeping one, and each time in milliseconds", () => {
    const project = "nottoseethesun/gofurs-del-sol-staking-fun";
    assert.deepEqual(loadUpdateSettings(shipped), {
      latestRelease: `https://api.github.com/repos/${project}/releases/latest`,
      latestPackage: `https://registry.npmjs.org/${APP_PACKAGE}/latest`,
      releasePage: `https://github.com/${project}/releases/latest`,
      cacheMs: 300_000,
      timeoutMs: 10_000,
    });
  });

  test("turns minutes and seconds each into milliseconds, and gives the addresses as they are", () => {
    assert.deepEqual(
      loadUpdateSettings(onlyFile("updates.json", UPDATES_FILE)),
      {
        latestRelease: "https://api.example/latest",
        latestPackage: "https://registry.example/latest",
        releasePage: "https://example/releases/latest",
        cacheMs: 86_400_000,
        timeoutMs: 120_000,
      },
    );
  });

  test("holds each whole number to its bounds, naming the file and the key", () => {
    assertWholeBounds("updates.json", UPDATES_BOUNDS, loadUpdateSettings);
  });

  test("refuses an address that is not https, a key it does not take, and a file that lacks a key", () => {
    const refusal = (override: unknown): string =>
      refusalOf(() => loadUpdateSettings(overriding("updates.json", override)));
    assert.equal(
      refusal({ latestRelease: "http://api.example/latest" }),
      'config updates.json: "latestRelease" must be an https URL, without a slot: http://api.example/latest',
    );
    assert.equal(
      refusal({ latestPackage: "registry.example/latest" }),
      'config updates.json: "latestPackage" must be an https URL, without a slot: registry.example/latest',
    );
    assert.equal(
      refusal({ releasePage: "releases" }),
      'config updates.json: "releasePage" must be an https URL, without a slot: releases',
    );
    assert.equal(
      refusal({ automatic: true }),
      "config updates.json: the file has a key it does not take: automatic",
    );
    const { releasePage: _left, ...lacking } = UPDATES_FILE;
    assert.equal(
      refusalOf(() => loadUpdateSettings(onlyFile("updates.json", lacking))),
      'config updates.json: "releasePage" is missing',
    );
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
      statsWaitMs: 10_000,
      emptyRun: 2,
      cacheMs: 600_000,
      transactionsKept: 5_000,
      listsKept: 8,
      browser: { wallets: 20, characters: 2_000_000 },
    });
  });

  test("turns seconds and minutes each into milliseconds, and gives the counts and what a browser keeps as they are", () => {
    assert.deepEqual(
      loadHistorySettings(onlyFile("history.json", HISTORY_FILE)),
      {
        maxPages: 1,
        retryMs: 5_000,
        statsWaitMs: 1_000,
        emptyRun: 64,
        cacheMs: 86_400_000,
        transactionsKept: 100,
        listsKept: 2,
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
