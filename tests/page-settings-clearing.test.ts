/**
 * Tests of what a clearing of the settings, and a change made in another
 * tab, mean for a change that is under way
 * (`app/staking/ui/local-settings.ts`). A change of the history providers
 * is worked out by the server, which may check a provider for seconds.
 * So the person can clear the settings meanwhile, here or in another tab,
 * and another tab can set another list. `spec/settings.pml` checks the
 * same rules in every order of events.
 *
 * The browser's store is made up (`helpers/page-kept.ts`). A test empties
 * it as another tab would, with the browser's news of that at once or
 * later.
 *
 * @module
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, mock, test } from "node:test";
import {
  createLocalSettings,
  type AskedFrom,
  type LocalSettings,
} from "../app/staking/ui/local-settings.ts";
import type { OwnProvider } from "../lib/config/own-settings.ts";
import {
  madeUpStore,
  type MadeUpStore,
  type MadeUpStoreOptions,
} from "./helpers/page-kept.ts";
import { pageLogged, type PageLine } from "./helpers/page-log.ts";

/** A key to an rpc service, which no log line may have. */
const KEY = "a-made-up-key-of-a-person";

/** The list that comes of the changes here: it has a key in it. */
const CHANGED: ReadonlyArray<OwnProvider> = [
  { name: "Helius", key: KEY },
  { name: "Solana Foundation" },
];

/** Another list. */
const OTHER: ReadonlyArray<OwnProvider> = [{ name: "Solana Foundation" }];

/** A tab, and the store of its browser. */
interface Tab {
  readonly settings: LocalSettings;
  readonly browser: MadeUpStore;
}

/**
 * Opens a tab.
 *
 * @param options - What its browser stores at first, and how writes end.
 * @returns The tab.
 */
function tabWith(options: MadeUpStoreOptions = {}): Tab {
  const browser = madeUpStore(options);
  return { settings: createLocalSettings(browser.store), browser };
}

/**
 * Notes what is set as a person asks for a change, as the dialog does.
 *
 * @param settings - The tab's settings.
 * @returns What the change is made from.
 */
function asked(settings: LocalSettings): AskedFrom {
  return { along: settings.along(), clearings: settings.clearings() };
}

/** What the page logs in the test that runs. */
let logged: ReadonlyArray<PageLine> = [];

beforeEach(() => {
  logged = pageLogged();
});

afterEach(() => {
  const said = logged.map(({ line }) => line).join("\n");
  assert.ok(!said.includes(KEY), said);
  mock.restoreAll();
});

describe("a changed list of history providers", () => {
  test("takes the place of the list it was made from, and leaves the rest as it is", () => {
    const { settings, browser } = tabWith({
      held: { usdPriceMinutes: 5, historyProviders: OTHER },
    });
    const from = asked(settings);
    assert.equal(settings.replaceList(from, CHANGED), "kept");
    assert.deepEqual(browser.held(), {
      usdPriceMinutes: 5,
      historyProviders: CHANGED,
    });
  });

  test("is set where none was", () => {
    const { settings, browser } = tabWith();
    assert.equal(settings.replaceList(asked(settings), CHANGED), "kept");
    assert.deepEqual(browser.held(), { historyProviders: CHANGED });
  });

  test("is let go when another tab has set another list meanwhile, which stays", () => {
    for (const held of [{}, { historyProviders: CHANGED }]) {
      const { settings, browser } = tabWith({ held });
      const from = asked(settings);
      browser.put({ historyProviders: OTHER });
      assert.equal(settings.replaceList(from, CHANGED), null);
      assert.deepEqual(browser.held(), { historyProviders: OTHER });
    }
  });

  test("is set although something else has changed meanwhile, which stays", () => {
    const { settings, browser } = tabWith({ held: { usdPriceMinutes: 5 } });
    const from = asked(settings);
    browser.put({ usdPriceMinutes: 60, rpcOrder: ["Two", "One"] });
    assert.equal(settings.replaceList(from, CHANGED), "kept");
    assert.deepEqual(browser.held(), {
      usdPriceMinutes: 60,
      rpcOrder: ["Two", "One"],
      historyProviders: CHANGED,
    });
  });

  test("holds in this tab when the browser does not store it, and the caller learns so", () => {
    const { settings, browser } = tabWith({ ends: () => "full" });
    assert.equal(settings.replaceList(asked(settings), CHANGED), "full");
    assert.deepEqual(settings.current(), { historyProviders: CHANGED });
    assert.equal(browser.held(), null);
  });
});

describe("a clearing while a change is under way", () => {
  test("lets the change go, also where no list was set before", () => {
    for (const held of [{ usdPriceMinutes: 5 }, { historyProviders: OTHER }]) {
      const { settings, browser } = tabWith({ held });
      const from = asked(settings);
      settings.clear();
      assert.equal(settings.replaceList(from, CHANGED), null);
      assert.equal(browser.held(), null);
      /*- What is asked for after it is made. */
      assert.equal(settings.replaceList(asked(settings), CHANGED), "kept");
    }
  });

  test("lets it go though something else has been set since", () => {
    const { settings, browser } = tabWith({ held: { usdPriceMinutes: 5 } });
    const from = asked(settings);
    settings.clear();
    settings.set({ usdPriceMinutes: 60 });
    assert.equal(settings.replaceList(from, CHANGED), null);
    assert.deepEqual(browser.held(), { usdPriceMinutes: 60 });
  });

  test("does so in another tab too, once the browser has told of it", () => {
    const { settings, browser } = tabWith({ held: { usdPriceMinutes: 5 } });
    const from = asked(settings);
    assert.equal(settings.clearings(), 0);
    browser.emptyElsewhere();
    assert.equal(settings.clearings(), 1);
    assert.equal(settings.replaceList(from, CHANGED), null);
    assert.equal(browser.held(), null);
  });

  test("takes back what a tab stored before it heard of it", () => {
    const { settings, browser } = tabWith({ held: { usdPriceMinutes: 5 } });
    const from = asked(settings);
    browser.emptyUnheard();
    assert.equal(settings.replaceList(from, CHANGED), "kept");
    browser.hearEmptied();
    assert.equal(browser.held(), null);
    assert.deepEqual(settings.current(), {});
    assert.ok(
      logged.some(({ line }) =>
        line.includes("this tab's write crossed a clearing: removed"),
      ),
    );
  });

  test("leaves what another tab has stored since, also when that is the very same", () => {
    for (const usdPriceMinutes of [60, 5]) {
      const { settings, browser } = tabWith();
      settings.set({ usdPriceMinutes: 5 });
      browser.emptyUnheard();
      browser.put({ usdPriceMinutes });
      browser.hearEmptied();
      assert.deepEqual(settings.current(), { usdPriceMinutes });
      assert.equal(browser.clears(), 0);
    }
  });

  test("ends what a tab alone held, since its browser had not stored it", () => {
    const { settings, browser } = tabWith({ ends: () => "full" });
    settings.set({ usdPriceMinutes: 5 });
    assert.deepEqual(settings.current(), { usdPriceMinutes: 5 });
    browser.emptyElsewhere();
    assert.deepEqual(settings.current(), {});
  });
});
