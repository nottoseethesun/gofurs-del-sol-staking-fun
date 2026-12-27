/**
 * Tests of the page's one way to its browser's storage
 * (`lib/ui/browser-store.ts`).
 *
 * The page keeps each of its values in the browser's local storage, as
 * JSON under a key of its own. A browser may withhold its storage, refuse a write, or
 * have no room left. None of that is thrown: a read then gives
 * `null`, and a write says which of the three happened: `kept`,
 * `full` or `refused`. The page's log says what the browser threw.
 *
 * The storage is handed in, so each test hands in one of its own: a
 * map of texts by key, whose one method fails where the test says so.
 * The browser's storage manager is asked through a stand-in for
 * `navigator`, and its window through a stand-in for `window`
 * (`helpers/ui-navigator.ts`). No page exists, and nothing is kept
 * past a test.
 *
 * A browser tells each page of a site what the site's other pages
 * change in the storage. A store hears through that when another tab
 * removes its value. The tests send such news by hand.
 *
 * @module
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, mock, test } from "node:test";
import {
  askToPersist,
  browserStore,
  localStorageOrNull,
  storageManagerOrNull,
  storageNews,
  type PersistAsk,
  type StorageChange,
  type StorageLike,
  type StorageNews,
} from "../lib/ui/browser-store.ts";
import { pageLogged, troubleIn, type PageLine } from "./helpers/page-log.ts";
import { withNavigator, withWindow } from "./helpers/ui-navigator.ts";

/** The key the tests' value is kept under. */
const KEY = "test:kept";

/** Another key, which the store has nothing to do with. */
const OTHER_KEY = "test:other";

/** What a browser tells of a value that another tab removed. */
const REMOVED = { key: KEY, oldValue: '"kept"', newValue: null };

/** A storage on no page, and the texts it holds. */
interface MadeUpStorage {
  /** The storage, as the page's code takes it. */
  readonly storage: StorageLike;
  /** The text under each key. */
  readonly items: Map<string, string>;
}

/**
 * Makes a storage on no page.
 *
 * @param held - The text it holds under each key at first.
 * @returns The storage, and its texts.
 */
function storageOf(held: Readonly<Record<string, string>> = {}): MadeUpStorage {
  const items = new Map(Object.entries(held));
  return {
    storage: {
      getItem: (key) => items.get(key) ?? null,
      setItem: (key, text) => {
        items.set(key, text);
      },
      removeItem: (key) => {
        items.delete(key);
      },
    },
    items,
  };
}

/**
 * Makes a storage one of whose methods fails.
 *
 * @param method - The method that fails.
 * @param error - What it throws.
 * @param held - The text the storage holds under each key.
 * @returns The storage, and its texts.
 */
function failing(
  method: keyof StorageLike,
  error: unknown,
  held: Readonly<Record<string, string>> = {},
): MadeUpStorage {
  const made = storageOf(held);
  const fails = (): never => {
    throw error;
  };
  return { storage: { ...made.storage, [method]: fails }, items: made.items };
}

/** News of a storage's changes, which a test sends by hand. */
interface MadeUpNews {
  /** What a store hears the changes through. */
  readonly news: StorageNews;
  /** Tells every listener of a change, as the browser would. */
  readonly tell: (change: StorageChange) => void;
  /** How many listeners there are. */
  readonly listeners: () => number;
}

/**
 * Makes news of a storage's changes that a test sends by hand.
 *
 * @returns The news, and the test's handles on it.
 */
function newsOf(): MadeUpNews {
  const heard: Array<(change: StorageChange) => void> = [];
  return {
    news: (listener) => {
      heard.push(listener);
    },
    tell: (change) => {
      heard.forEach((listener) => {
        listener(change);
      });
    },
    listeners: () => heard.length,
  };
}

/**
 * Makes the error of a storage with no room left, as most browsers
 * name it.
 *
 * @returns The error.
 */
function quotaExceeded(): DOMException {
  return new DOMException("The quota has been exceeded.", "QuotaExceededError");
}

/** What a browser throws at a page it withholds its storage from. */
const WITHHELD = new DOMException(
  "The operation is insecure.",
  "SecurityError",
);

/** What the page logged in the test under way. */
let lines: ReadonlyArray<PageLine> = [];

beforeEach(() => {
  lines = pageLogged();
});

afterEach(() => {
  mock.restoreAll();
});

describe("browserStore: read", () => {
  test("gives the value kept under its key, as parsed", () => {
    const value = { pool: { at: 5, counts: [1, 0, 2] }, wallets: [] };
    const { storage } = storageOf({ [KEY]: JSON.stringify(value) });
    assert.deepEqual(browserStore(storage, KEY).read(), value);
  });

  test("gives whatever JSON holds: a list, a number, a text", () => {
    for (const value of [[1, "two", null], 7, "kept", true]) {
      const { storage } = storageOf({ [KEY]: JSON.stringify(value) });
      assert.deepEqual(browserStore(storage, KEY).read(), value);
    }
  });

  test("gives null when nothing is kept under its key, whatever other keys hold", () => {
    assert.equal(browserStore(storageOf().storage, KEY).read(), null);
    const { storage } = storageOf({ [OTHER_KEY]: '{"at":5}' });
    assert.equal(browserStore(storage, KEY).read(), null);
  });

  test("gives null when the text kept is not JSON", () => {
    for (const text of ["", "{", '{"pool": ', "not json", "undefined"]) {
      const { storage } = storageOf({ [KEY]: text });
      assert.equal(browserStore(storage, KEY).read(), null, `"${text}"`);
    }
  });

  test("gives null when the browser refuses the read, and throws nothing", () => {
    const { storage } = failing("getItem", WITHHELD, { [KEY]: '{"at":5}' });
    assert.equal(browserStore(storage, KEY).read(), null);
  });

  test("gives null when the browser withholds its storage", () => {
    assert.equal(browserStore(null, KEY).read(), null);
  });
});

describe("browserStore: write", () => {
  test("keeps the value as JSON under its key, and says kept", () => {
    const made = storageOf();
    const value = { pool: null, wallets: [{ wallet: "made-up", at: 9 }] };
    assert.equal(browserStore(made.storage, KEY).write(value), "kept");
    assert.deepEqual([...made.items], [[KEY, JSON.stringify(value)]]);
  });

  test("gives back on a read what was written", () => {
    const store = browserStore(storageOf().storage, KEY);
    const value = { pool: { at: 5 }, wallets: [] };
    store.write(value);
    assert.deepEqual(store.read(), value);
  });

  test("puts the value in place of the one kept, and leaves other keys alone", () => {
    const made = storageOf({ [KEY]: '{"at":1}', [OTHER_KEY]: "theirs" });
    assert.equal(browserStore(made.storage, KEY).write({ at: 2 }), "kept");
    assert.equal(made.items.get(KEY), '{"at":2}');
    assert.equal(made.items.get(OTHER_KEY), "theirs");
    assert.equal(made.items.size, 2);
  });

  test("says full when the browser has no room left for it", () => {
    const made = failing("setItem", quotaExceeded(), { [KEY]: '{"at":1}' });
    assert.equal(browserStore(made.storage, KEY).write({ at: 2 }), "full");
    assert.equal(made.items.get(KEY), '{"at":1}', "the value kept is gone");
  });

  test("says full when Firefox names the error of a full storage its own way", () => {
    const error = new DOMException(
      "Persistent storage maximum size reached",
      "NS_ERROR_DOM_QUOTA_REACHED",
    );
    const { storage } = failing("setItem", error);
    assert.equal(browserStore(storage, KEY).write({ at: 2 }), "full");
  });

  test("says refused for any other failure of the write", () => {
    const others = [
      WITHHELD,
      new DOMException("No.", "InvalidAccessError"),
      new TypeError("setItem is not a function"),
      new Error("The quota has been exceeded."),
      "QuotaExceededError",
    ];
    for (const error of others) {
      const { storage } = failing("setItem", error);
      assert.equal(
        browserStore(storage, KEY).write({ at: 2 }),
        "refused",
        String(error),
      );
    }
  });

  test("says refused when the browser withholds its storage", () => {
    assert.equal(browserStore(null, KEY).write({ at: 2 }), "refused");
  });
});

describe("browserStore: clear", () => {
  test("removes the value kept under its key, and says kept", () => {
    const made = storageOf({ [KEY]: '{"at":1}', [OTHER_KEY]: "theirs" });
    const store = browserStore(made.storage, KEY);
    assert.equal(store.clear(), "kept");
    assert.deepEqual([...made.items], [[OTHER_KEY, "theirs"]]);
    assert.equal(store.read(), null);
  });

  test("says kept when there was nothing to remove", () => {
    assert.equal(browserStore(storageOf().storage, KEY).clear(), "kept");
  });

  test("says refused when the browser does not let it, and the value stays", () => {
    const made = failing("removeItem", WITHHELD, { [KEY]: '{"at":1}' });
    const store = browserStore(made.storage, KEY);
    assert.equal(store.clear(), "refused");
    assert.deepEqual(store.read(), { at: 1 });
  });

  test("says refused when the browser withholds its storage", () => {
    assert.equal(browserStore(null, KEY).clear(), "refused");
  });
});

describe("askToPersist", () => {
  /**
   * Makes a storage manager that answers a request to persist.
   *
   * @param answer - Its answer.
   * @returns The manager.
   */
  function answering(answer: Promise<boolean>): PersistAsk {
    return { persist: () => answer };
  }

  test("gives the browser's answer, yes or no", async () => {
    assert.equal(await askToPersist(answering(Promise.resolve(true))), true);
    assert.equal(await askToPersist(answering(Promise.resolve(false))), false);
  });

  test("gives null where the browser has no storage manager", async () => {
    assert.equal(await askToPersist(null), null);
  });

  test("gives null, and throws nothing, when the browser cannot be asked", async () => {
    const refused = Promise.reject<boolean>(new TypeError("Not allowed here."));
    assert.equal(await askToPersist(answering(refused)), null);
    const throwing: PersistAsk = {
      persist: () => {
        throw new TypeError("Not allowed here.");
      },
    };
    assert.equal(await askToPersist(throwing), null);
  });
});

describe("storageManagerOrNull", () => {
  test("gives the browser's storage manager", () => {
    const manager = { persist: () => Promise.resolve(true) };
    const found = withNavigator({ storage: manager }, storageManagerOrNull);
    assert.equal(found, manager);
  });

  test("gives null in a browser that has none", () => {
    assert.equal(withNavigator({}, storageManagerOrNull), null);
  });

  test("gives null where the storage manager cannot be asked to persist", () => {
    const manager = { estimate: () => Promise.resolve({}) };
    assert.equal(
      withNavigator({ storage: manager }, storageManagerOrNull),
      null,
    );
  });

  test("leaves the navigator as it was", () => {
    const before = navigator;
    withNavigator({ storage: {} }, storageManagerOrNull);
    assert.equal(navigator, before);
  });
});

describe("browserStore: onCleared", () => {
  /**
   * Counts what a store hears of the changes a test tells of.
   *
   * @param changes - The changes, as the browser would tell them. The
   *   storage each names is the store's own where left out.
   * @returns How many times the store heard that its value was gone.
   */
  function heardOf(changes: ReadonlyArray<Partial<StorageChange>>): number {
    const { storage } = storageOf({ [KEY]: '"kept"' });
    const made = newsOf();
    let heard = 0;
    browserStore(storage, KEY, made.news).onCleared(() => {
      heard += 1;
    });
    for (const change of changes) {
      made.tell({ ...REMOVED, storageArea: storage, ...change });
    }
    return heard;
  }

  test("hears when another tab removes the value kept under its key", () => {
    assert.equal(heardOf([{}]), 1);
  });

  test("hears when another tab empties the whole storage, which names no key", () => {
    assert.equal(heardOf([{ key: null }]), 1);
  });

  test("hears each removal, one after another", () => {
    assert.equal(heardOf([{}, { key: null }, {}]), 3);
  });

  test("does not hear a value another tab wrote under its key", () => {
    assert.equal(heardOf([{ newValue: '{"pool":null,"wallets":[]}' }]), 0);
    assert.equal(heardOf([{ newValue: "" }]), 0);
  });

  test("does not hear what happens under another key", () => {
    assert.equal(heardOf([{ key: OTHER_KEY }]), 0);
    assert.equal(heardOf([{ key: `${KEY}:more` }]), 0);
  });

  test("does not hear a change of another storage, though the key is the same", () => {
    const { storage: other } = storageOf();
    assert.equal(heardOf([{ storageArea: other }]), 0);
    assert.equal(heardOf([{ storageArea: null }]), 0);
    assert.equal(heardOf([{ key: null, storageArea: other }]), 0);
  });

  test("listens only once it is asked to", () => {
    const { storage } = storageOf();
    const made = newsOf();
    const store = browserStore(storage, KEY, made.news);
    assert.equal(made.listeners(), 0);
    store.onCleared(() => undefined);
    assert.equal(made.listeners(), 1);
  });

  test("hears nothing, and throws nothing, where it was given no news of the storage", () => {
    const { storage } = storageOf();
    let heard = 0;
    browserStore(storage, KEY).onCleared(() => {
      heard += 1;
    });
    browserStore(storage, KEY, null).onCleared(() => {
      heard += 1;
    });
    assert.equal(heard, 0);
  });

  test("does not listen where the browser withholds its storage", () => {
    const made = newsOf();
    let heard = 0;
    browserStore(null, KEY, made.news).onCleared(() => {
      heard += 1;
    });
    assert.equal(made.listeners(), 0);
    made.tell({ ...REMOVED, storageArea: null });
    assert.equal(heard, 0);
  });

  test("does not hear its own removal: a browser tells only the site's other pages", () => {
    const { storage } = storageOf({ [KEY]: '"kept"' });
    const made = newsOf();
    let heard = 0;
    const store = browserStore(storage, KEY, made.news);
    store.onCleared(() => {
      heard += 1;
    });
    assert.equal(store.clear(), "kept");
    assert.equal(heard, 0);
  });
});

describe("browserStore: whose write is stored as another tab's removal is heard", () => {
  /** What this page writes in each test, and as its text is stored. */
  const OWN = { own: 1 };
  const OWN_TEXT = '{"own":1}';

  /** A page's store that has written once, and what it hears. */
  interface Page {
    readonly items: Map<string, string>;
    /** Tells the page of what another tab did, from the oldest on. */
    readonly tell: (...changes: ReadonlyArray<Partial<StorageChange>>) => void;
    /** Whether the page's write crossed, for each removal heard. */
    readonly crossed: ReadonlyArray<boolean>;
  }

  /**
   * Opens a page that writes its value.
   *
   * @returns The page.
   */
  function pageThatWrote(): Page {
    const { storage, items } = storageOf({ [KEY]: '"before"' });
    const made = newsOf();
    const crossed: Array<boolean> = [];
    const store = browserStore(storage, KEY, made.news);
    store.onCleared((isCrossed) => {
      crossed.push(isCrossed);
    });
    assert.equal(store.write(OWN), "kept");
    return {
      items,
      tell: (...changes) => {
        for (const change of changes) {
          made.tell({ ...REMOVED, storageArea: storage, ...change });
        }
      },
      crossed,
    };
  }

  test("it is this page's, when the removal took away what stood there before that write", () => {
    const { tell, crossed } = pageThatWrote();
    tell({ oldValue: '"before"' });
    assert.deepEqual(crossed, [true]);
  });

  test("it is this page's as well when the whole storage was emptied before that write", () => {
    const { tell, crossed } = pageThatWrote();
    tell({ key: null, oldValue: null });
    assert.deepEqual(crossed, [true]);
  });

  test("it is another tab's, when the removal took away this page's write, though the text is the very same", () => {
    const { tell, crossed } = pageThatWrote();
    tell({ oldValue: OWN_TEXT });
    assert.deepEqual(crossed, [false]);
  });

  test("it is another tab's, when that tab had put a value of its own in place of this page's write first", () => {
    const { tell, crossed } = pageThatWrote();
    tell(
      { oldValue: OWN_TEXT, newValue: '"theirs"' },
      { oldValue: '"theirs"' },
      { oldValue: null, newValue: OWN_TEXT },
    );
    assert.deepEqual(crossed, [false]);
  });

  test("it is another tab's, when the text is another", () => {
    const { items, tell, crossed } = pageThatWrote();
    items.set(KEY, '"theirs"');
    tell({ oldValue: '"before"' });
    assert.deepEqual(crossed, [false]);
  });

  test("it is told of one removal alone: from then on nothing of this page's is there", () => {
    const { tell, crossed } = pageThatWrote();
    tell({ oldValue: '"before"' }, { oldValue: '"before"' });
    assert.deepEqual(crossed, [true, false]);
  });
});

describe("storageNews", () => {
  test("listens for the window's storage event, and hands each change on as it came", () => {
    const listened: Array<readonly [string, (change: StorageChange) => void]> =
      [];
    const stand = {
      addEventListener: (
        type: string,
        listener: (change: StorageChange) => void,
      ): void => {
        listened.push([type, listener]);
      },
    };
    const heard: Array<StorageChange> = [];
    withWindow(stand, () => {
      storageNews()((change) => {
        heard.push(change);
      });
    });
    assert.deepEqual(
      listened.map(([type]) => type),
      ["storage"],
    );
    const change = { ...REMOVED, storageArea: null };
    listened[0]?.[1](change);
    assert.deepEqual(heard, [change]);
  });

  test("touches no window until something listens", () => {
    assert.equal("window" in globalThis, false);
    assert.equal(typeof storageNews(), "function");
  });
});

describe("localStorageOrNull", () => {
  test("gives null, and throws nothing, where the storage cannot be had: here no window exists", () => {
    assert.equal("window" in globalThis, false);
    assert.equal(localStorageOrNull(), null);
  });

  test("gives the window's local storage", () => {
    const { storage } = storageOf();
    assert.equal(
      withWindow({ localStorage: storage }, () => localStorageOrNull()),
      storage,
    );
  });

  test("gives null, and throws nothing, where the browser refuses the page its storage", () => {
    const stand = {
      get localStorage(): never {
        throw WITHHELD;
      },
    };
    assert.equal(
      withWindow(stand, () => localStorageOrNull()),
      null,
    );
  });

  test("leaves no window behind", () => {
    withWindow({ localStorage: null }, () => undefined);
    assert.equal("window" in globalThis, false);
  });
});

describe("what the browser's storage did not do, in the page's log", () => {
  test("is why nothing could be read, whether the browser refused or the text is no JSON", () => {
    browserStore(failing("getItem", WITHHELD).storage, KEY).read();
    browserStore(storageOf({ [KEY]: "{" }).storage, KEY).read();
    const [refused, broken, ...rest] = troubleIn(lines);
    const start =
      "[stored] WARN what is stored cannot be read, and counts as nothing: ";
    assert.equal(refused, `${start}The operation is insecure.`);
    assert.ok(broken?.startsWith(start), broken);
    assert.deepEqual(rest, []);
  });

  test("is why a value was not stored, or not removed", () => {
    browserStore(failing("setItem", quotaExceeded()).storage, KEY).write({});
    browserStore(failing("setItem", WITHHELD).storage, KEY).write({});
    browserStore(failing("removeItem", WITHHELD).storage, KEY).clear();
    const refused =
      "[stored] WARN the browser refused a change of its storage: The " +
      "operation is insecure.";
    assert.deepEqual(troubleIn(lines), [
      "[stored] WARN the browser has no room left: The quota has been " +
        "exceeded.",
      refused,
      refused,
    ]);
  });

  test("is that the browser withholds its storage from the page, or cannot be asked to keep it", async () => {
    const stand = Object.defineProperty({}, "localStorage", {
      get: () => {
        throw WITHHELD;
      },
    });
    withWindow(stand, () => localStorageOrNull());
    await askToPersist({
      persist: () => Promise.reject(new TypeError("not here")),
    });
    assert.deepEqual(troubleIn(lines), [
      "[stored] WARN the browser withholds its storage from the page: The " +
        "operation is insecure.",
      "[stored] WARN the browser could not be asked to keep what is " +
        "stored: not here",
    ]);
  });

  test("is nothing when all goes well, or when nothing is stored yet", () => {
    const store = browserStore(storageOf().storage, KEY);
    store.read();
    store.write({ at: 1 });
    store.read();
    store.clear();
    assert.deepEqual(lines, []);
  });
});
