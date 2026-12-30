/**
 * Tests of the client's keeping of what a person set in the app
 * (`app/staking/ui/local-settings.ts`), and of the words of the dialog
 * that clears it (`localSettingsWords` of
 * `app/staking/ui/local-settings-dialog.ts`).
 *
 * What is set is kept in the browser's local storage alone, is read as
 * a tab opens, and goes along with each request whose answer goes by it.
 * All open tabs use the same storage, and each runs by itself. A browser
 * that does not store a setting is no reason to lose it: it then holds
 * until the tab is closed. Neither the log nor the dialog ever has a key
 * or an address.
 *
 * The storage is a map of texts by key, shared by two tabs where a test
 * has two.
 *
 * @module
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, mock, test } from "node:test";
import { localSettingsWords } from "../app/staking/ui/local-settings-dialog.ts";
import {
  SETTINGS_KEY,
  createLocalSettings,
  setText,
  type LocalSettings,
} from "../app/staking/ui/local-settings.ts";
import type { OwnSettings } from "../lib/config/own-settings.ts";
import { browserStore, type StorageLike } from "../lib/ui/browser-store.ts";
import { pageLogged, troubleIn, type PageLine } from "./helpers/page-log.ts";

/** A key to an rpc service, which nothing here may show. */
const KEY = "a-made-up-key-of-a-person";

/** An address a person added, with a key in it. */
const ADDRESS = `https://one.example/v2/${KEY}`;

/** A list of a person's own, with a key in two places. */
const LIST: OwnSettings = {
  historyProviders: [
    { name: "one.example", url: ADDRESS },
    { name: "Helius", key: KEY },
    { name: "Solana Foundation" },
  ],
};

/** A browser's storage, and what a test does to it. */
interface MadeUpBrowser {
  /** The text under each key. */
  readonly items: Map<string, string>;
  /** Opens a tab of this browser: a keeping of its own. */
  readonly tab: () => LocalSettings;
  /** Whether the browser refuses every change of its storage. */
  refuses: boolean;
}

/**
 * Makes a browser.
 *
 * @param held - What its storage holds of the settings, as a text.
 * @returns The browser, which takes every change.
 */
function browserWith(held: string | null = null): MadeUpBrowser {
  const items = new Map(held === null ? [] : [[SETTINGS_KEY, held]]);
  const changing = (work: () => void): void => {
    if (made.refuses) {
      throw new DOMException("not here", "SecurityError");
    }
    work();
  };
  const storage: StorageLike = {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, text) => {
      changing(() => items.set(key, text));
    },
    removeItem: (key) => {
      changing(() => items.delete(key));
    },
  };
  const made: MadeUpBrowser = {
    items,
    tab: () => createLocalSettings(browserStore(storage, SETTINGS_KEY)),
    refuses: false,
  };
  return made;
}

/** What the page logs in the test that runs. */
let logged: ReadonlyArray<PageLine> = [];

beforeEach(() => {
  logged = pageLogged();
});

afterEach(() => {
  mock.restoreAll();
});

describe("what a person set, as this browser keeps it", () => {
  test("is nothing at first, and no request brings anything along", () => {
    const settings = browserWith().tab();
    assert.deepEqual(settings.current(), {});
    assert.deepEqual(settings.along(), {});
  });

  test("is stored under one key, as it was set, and goes along with each request", () => {
    const browser = browserWith();
    const settings = browser.tab();
    assert.equal(settings.set({ usdPriceMinutes: 5 }), "kept");
    assert.deepEqual(
      [...browser.items],
      [[SETTINGS_KEY, '{"usdPriceMinutes":5}']],
    );
    assert.deepEqual(settings.along(), { own: { usdPriceMinutes: 5 } });
  });

  test("the order of the rpc endpoints goes along by itself where a request needs no more, with no key and no address", () => {
    const settings = browserWith().tab();
    assert.deepEqual(settings.orderAlong(), {});
    settings.set(LIST);
    assert.deepEqual(settings.orderAlong(), {});
    settings.set({ rpcOrder: ["Two", "One"] });
    assert.deepEqual(settings.orderAlong(), {
      own: { rpcOrder: ["Two", "One"] },
    });
    assert.deepEqual(settings.along(), {
      own: { ...LIST, rpcOrder: ["Two", "One"] },
    });
    settings.clear();
    assert.deepEqual(settings.orderAlong(), {});
  });

  test("setting one thing leaves the others as they are", () => {
    const settings = browserWith().tab();
    settings.set(LIST);
    settings.set({ usdPriceMinutes: 60 });
    assert.deepEqual(settings.current(), { ...LIST, usdPriceMinutes: 60 });
    settings.set({ historyProviders: [] });
    assert.deepEqual(settings.current(), {
      usdPriceMinutes: 60,
      historyProviders: [],
    });
  });

  test("is there at the next visit", () => {
    const browser = browserWith();
    browser.tab().set(LIST);
    assert.deepEqual(browser.tab().current(), LIST);
  });

  test("is what was stored as the tab opened: what another tab sets or clears holds here only after a reload", () => {
    const browser = browserWith('{"usdPriceMinutes":5}');
    const [one, other] = [browser.tab(), browser.tab()];
    other.set(LIST);
    assert.deepEqual(one.current(), { usdPriceMinutes: 5 });
    assert.deepEqual(browser.tab().current(), { ...LIST, usdPriceMinutes: 5 });
    other.clear();
    assert.deepEqual(one.along(), { own: { usdPriceMinutes: 5 } });
    assert.deepEqual(browser.tab().along(), {});
  });

  test("is stored one setting at a time: the rest stays as another tab left it", () => {
    const browser = browserWith();
    const [one, other] = [browser.tab(), browser.tab()];
    one.set(LIST);
    other.set({ usdPriceMinutes: 5 });
    assert.deepEqual(browser.tab().current(), { ...LIST, usdPriceMinutes: 5 });
    other.clear();
    one.set({ rpcOrder: ["Two", "One"] });
    assert.deepEqual(browser.tab().current(), { rpcOrder: ["Two", "One"] });
    assert.deepEqual(one.current(), { ...LIST, rpcOrder: ["Two", "One"] });
  });

  test("cleared, it is gone from the browser, and the initial settings hold", () => {
    const browser = browserWith();
    const settings = browser.tab();
    settings.set(LIST);
    assert.equal(settings.clear(), "kept");
    assert.deepEqual([...browser.items], []);
    assert.deepEqual(settings.current(), {});
    assert.deepEqual(settings.along(), {});
  });

  test("counts how often it was cleared in this tab, which another tab's clearing does not add to", () => {
    const browser = browserWith('{"usdPriceMinutes":5}');
    const [one, other] = [browser.tab(), browser.tab()];
    assert.equal(one.clearings(), 0);
    other.clear();
    assert.equal(one.clearings(), 0);
    one.clear();
    one.clear();
    assert.equal(one.clearings(), 2);
  });
});

describe("a stored value the client did not write", () => {
  test("counts as nothing set, is not mended, and is said once", () => {
    const strange = '{"usdPriceMinutes":5,"theme":"light"}';
    const browser = browserWith(strange);
    const settings = browser.tab();
    assert.deepEqual(settings.current(), {});
    assert.deepEqual(settings.along(), {});
    assert.equal(browser.items.get(SETTINGS_KEY), strange);
    assert.deepEqual(troubleIn(logged), [
      "[settings] WARN what this browser stores of the settings does not fit: it counts as nothing set",
    ]);
  });

  test("goes at the next setting, which is stored in its place", () => {
    const browser = browserWith('["a list"]');
    const settings = browser.tab();
    settings.set({ usdPriceMinutes: 10 });
    assert.equal(browser.items.get(SETTINGS_KEY), '{"usdPriceMinutes":10}');
  });
});

describe("a browser that refuses to store", () => {
  test("a setting holds in this tab all the same, and the caller learns that it was not stored", () => {
    const browser = browserWith();
    const settings = browser.tab();
    browser.refuses = true;
    assert.equal(settings.set({ usdPriceMinutes: 5 }), "refused");
    assert.deepEqual(settings.along(), { own: { usdPriceMinutes: 5 } });
    assert.equal(settings.set(LIST), "refused");
    assert.deepEqual(settings.current(), { ...LIST, usdPriceMinutes: 5 });
    assert.deepEqual(browser.tab().current(), {});
  });

  test("once it stores again, what it refused before still holds in this tab alone", () => {
    const browser = browserWith();
    const settings = browser.tab();
    browser.refuses = true;
    settings.set({ usdPriceMinutes: 5 });
    browser.refuses = false;
    assert.equal(settings.set(LIST), "kept");
    assert.deepEqual(settings.current(), { ...LIST, usdPriceMinutes: 5 });
    assert.deepEqual(browser.tab().current(), LIST);
  });

  test("a refused clearing leaves the value there, and this tab goes by it no more", () => {
    const browser = browserWith();
    const settings = browser.tab();
    settings.set({ usdPriceMinutes: 5 });
    browser.refuses = true;
    assert.equal(settings.clear(), "refused");
    assert.deepEqual(settings.current(), {});
    assert.equal(browser.items.get(SETTINGS_KEY), '{"usdPriceMinutes":5}');
  });
});

describe("the log of what is set", () => {
  test("says what is set, how many providers, and how many keys", () => {
    assert.equal(setText({}), "nothing");
    assert.equal(setText({ usdPriceMinutes: 5 }), "USD prices every 5 minutes");
    assert.equal(setText(LIST), "3 history providers, keys= 1");
    assert.equal(
      setText({ ...LIST, usdPriceMinutes: 60 }),
      "USD prices every 60 minutes; 3 history providers, keys= 1",
    );
    assert.equal(
      setText({ rpcOrder: ["Two", "One"] }),
      "rpc endpoints in the order Two, One",
    );
  });

  test("has a line for each change, and says whether the browser stored it", () => {
    const browser = browserWith();
    const settings = browser.tab();
    settings.set({ usdPriceMinutes: 5 });
    browser.refuses = true;
    settings.set(LIST);
    settings.clear();
    assert.deepEqual(
      logged
        .map(({ line }) => line)
        .filter((line) => line.startsWith("[settings]")),
      [
        "[settings] set in this browser: nothing",
        "[settings] set now: USD prices every 5 minutes; stored= true",
        "[settings] set now: USD prices every 5 minutes; 3 history providers, keys= 1; stored= false",
        "[settings] cleared; stored= false",
      ],
    );
  });

  test("never has a key or an address", () => {
    const browser = browserWith();
    const settings = browser.tab();
    settings.set(LIST);
    browser.refuses = true;
    settings.set(LIST);
    browser.tab();
    settings.clear();
    const text = logged.map(({ line }) => line).join("\n");
    assert.ok(!text.includes(KEY), text);
    assert.ok(!text.includes("one.example"), text);
  });
});

describe("the words of Clear Local Settings", () => {
  /** What the app's settings say of the prices. */
  const PRICES = { updateMinutes: 10, updateChoices: [5, 10, 60] };

  /**
   * Words what is said of the prices.
   *
   * @param own - What the person set.
   * @returns The sentence.
   */
  const prices = (own: OwnSettings): string =>
    localSettingsWords(own, PRICES).prices;

  /**
   * Words what is said of the providers.
   *
   * @param list - The person's own list.
   * @returns The sentence.
   */
  const providers = (list: OwnSettings["historyProviders"]): string =>
    localSettingsWords(
      list === undefined ? {} : { historyProviders: list },
      PRICES,
    ).providers;

  test("say of the prices whether they are set, and what holds", () => {
    assert.equal(
      prices({}),
      "Not set: updated every 10 minutes, the app's initial setting.",
    );
    assert.equal(
      prices({ usdPriceMinutes: 5 }),
      "Set: updated every 5 minutes.",
    );
    assert.equal(prices({ usdPriceMinutes: 60 }), "Set: updated every hour.");
    assert.equal(
      prices({ usdPriceMinutes: 15 }),
      "Set to a choice the app no longer offers: updated every 10 minutes.",
    );
  });

  test("say of the rpc endpoints whether their order is set, and what it is", () => {
    const rpc = (rpcOrder: ReadonlyArray<string>): string =>
      localSettingsWords({ rpcOrder }, PRICES).rpc;
    assert.equal(
      localSettingsWords(LIST, PRICES).rpc,
      "Not set: the app's initial order.",
    );
    assert.equal(rpc(["Two"]), "Set: Two first.");
    assert.equal(
      rpc(["Two", "One", "Three"]),
      "Set: Two first, then One, then Three.",
    );
    assert.equal(
      rpc([]),
      "Set, but it names none: the app's initial order holds.",
    );
  });

  test("say of the providers whether they are set, how many, and to how many the person has a key", () => {
    const keyed = { name: "Helius", key: KEY };
    assert.equal(providers(undefined), "Not set: the app's initial list.");
    assert.equal(
      providers([{ name: "Solana Foundation" }]),
      "Set: your own list of 1 provider.",
    );
    assert.equal(
      providers(LIST.historyProviders),
      "Set: your own list of 3 providers, with your key to 1 of them.",
    );
    assert.equal(
      providers([keyed, { name: "Alchemy", key: KEY }]),
      "Set: your own list of 2 providers, with your keys to 2 of them.",
    );
  });

  test("never have a key or an address", () => {
    const said = Object.values(localSettingsWords(LIST, PRICES)).join(" ");
    assert.ok(!said.includes(KEY), said);
    assert.ok(!said.includes("one.example"), said);
  });
});
