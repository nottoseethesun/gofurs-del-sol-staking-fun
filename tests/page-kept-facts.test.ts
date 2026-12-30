/**
 * Tests of what the keeping of the chain's past says of itself, and of
 * how it forgets (`facts` and `forget` of `createPastKeeper`,
 * `app/staking/ui/kept-past.ts`).
 *
 * The figures are for the person to see, in Settings, Stored History:
 * whether the browser lets the page keep anything, when the pool's
 * kept past was read, how many wallets' pasts are kept, and how many
 * characters all of it takes. They are read from the storage as it is
 * now, since another tab of the page may have written since. Deleting
 * empties the storage, and nothing more is written from then on, until
 * the page is reloaded or opened again: otherwise the next read that
 * ended would put it all back. The storage holds nothing of the stop.
 * Each tab runs by itself, so a deletion made in another tab stops
 * nothing. An app set to keep nothing removes what an earlier visit
 * kept.
 *
 * The browser's storage is a made-up one (`helpers/page-kept.ts`). What
 * the keeping writes is tested in `page-kept-keeper.test.ts`, and what it
 * logs in `page-kept-log.test.ts`.
 *
 * @module
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, mock, test } from "node:test";
import type { PastKeeperDeps } from "../app/staking/ui/kept-past.ts";
import {
  ROOMY_LIMITS,
  keptPool,
  keepingOver,
  keptView,
  keptWallet,
  madeUpKeeping,
  type MadeUpKeeping,
} from "./helpers/page-kept.ts";
import { pageLogged } from "./helpers/page-log.ts";

beforeEach(() => {
  pageLogged();
});

afterEach(() => {
  mock.restoreAll();
});

describe("createPastKeeper: a browser that keeps nothing", () => {
  /** What the storage would hold, were it read. */
  const STORED = { pool: keptPool(5), wallets: [keptWallet(1, 3)] };

  /**
   * Each way a browser keeps nothing, with what its storage holds
   * afterward: a storage the page cannot reach is left as it is.
   */
  const WAYS: ReadonlyArray<
    readonly [
      string,
      Partial<Pick<PastKeeperDeps, "available" | "limits">>,
      unknown,
    ]
  > = [
    ["with no storage for the page", { available: false }, STORED],
    [
      "with no character allowed",
      { limits: { wallets: 5, characters: 0 } },
      null,
    ],
  ];

  for (const [way, changes, left] of WAYS) {
    test(`writes nothing ${way}, though it is allowed to`, () => {
      const { keeper, browser, told } = madeUpKeeping(
        { held: STORED },
        changes,
      );
      keeper.allow();
      keeper.keep(keptView(keptPool(9)));
      keeper.keep(keptView(null, keptWallet(2, 6)));
      assert.deepEqual(browser.writes, []);
      assert.deepEqual(browser.held(), left);
      assert.deepEqual(told, []);
    });

    test(`says that the browser keeps nothing for the page ${way}`, () => {
      const { keeper } = madeUpKeeping({ held: STORED }, changes);
      assert.equal(keeper.facts().available, false);
      assert.deepEqual(keeper.facts().limits, changes.limits ?? ROOMY_LIMITS);
      assert.equal(keeper.facts().outcome, null);
      assert.equal(keeper.facts().characters, 0);
    });
  }

  test("removes at once what an earlier visit kept, where the app is set to keep nothing", () => {
    const { browser, told } = madeUpKeeping(
      { held: STORED },
      { limits: { wallets: 5, characters: 0 } },
    );
    assert.equal(browser.clears(), 1);
    assert.equal(browser.held(), null);
    assert.deepEqual(told, []);
  });

  test("removes nothing where the app is set to keep something, or the page has no storage", () => {
    for (const changes of [{}, { available: false }]) {
      const { browser } = madeUpKeeping({ held: STORED }, changes);
      assert.equal(browser.clears(), 0);
      assert.deepEqual(browser.held(), STORED);
    }
  });
});

describe("createPastKeeper: facts", () => {
  test("say that nothing is kept in a storage that holds nothing", () => {
    const { keeper } = madeUpKeeping();
    assert.deepEqual(keeper.facts(), {
      available: true,
      poolAt: null,
      wallets: 0,
      characters: 0,
      limits: ROOMY_LIMITS,
      outcome: null,
      deleted: false,
    });
  });

  test("count the wallets, the characters and the pool's read time of what is kept", () => {
    const stored = {
      pool: keptPool(5),
      wallets: [keptWallet(1, 3), keptWallet(2, 4)],
    };
    const limits = { wallets: 7, characters: 9_000 };
    const { keeper } = madeUpKeeping({ held: stored }, { limits });
    assert.deepEqual(keeper.facts(), {
      available: true,
      poolAt: 5,
      wallets: 2,
      characters: JSON.stringify(stored).length,
      limits,
      outcome: null,
      deleted: false,
    });
  });

  test("count wallets' pasts where no pool's past is kept", () => {
    const stored = { pool: null, wallets: [keptWallet(1, 3)] };
    const facts = madeUpKeeping({ held: stored }).keeper.facts();
    assert.equal(facts.poolAt, null);
    assert.equal(facts.wallets, 1);
    assert.equal(facts.characters, JSON.stringify(stored).length);
  });

  test("read the storage as it is now: what another tab wrote or deleted since", () => {
    const { keeper, browser } = madeUpKeeping({
      held: { pool: keptPool(5), wallets: [] },
    });
    assert.equal(keeper.facts().poolAt, 5);
    const later = { pool: keptPool(8), wallets: [keptWallet(1, 3)] };
    browser.put(later);
    const facts = keeper.facts();
    assert.equal(facts.poolAt, 8);
    assert.equal(facts.wallets, 1);
    assert.equal(facts.characters, JSON.stringify(later).length);
    browser.empty();
    assert.equal(keeper.facts().characters, 0);
    assert.equal(keeper.facts().poolAt, null);
  });

  test("take a stored value of another shape for nothing kept", () => {
    const { keeper } = madeUpKeeping({
      held: { pool: { read: 5 }, wallets: [keptWallet(1, 3)], version: 1 },
    });
    const facts = keeper.facts();
    assert.equal(facts.poolAt, null);
    assert.equal(facts.wallets, 0);
    assert.equal(facts.characters, 0);
  });

  test("say what a read that ended has kept since", () => {
    const { keeper } = madeUpKeeping();
    keeper.allow();
    keeper.keep(keptView(keptPool(9)));
    keeper.keep(keptView(null, keptWallet(1, 6)));
    const kept = { pool: keptPool(9), wallets: [keptWallet(1, 6)] };
    assert.deepEqual(keeper.facts(), {
      available: true,
      poolAt: 9,
      wallets: 1,
      characters: JSON.stringify(kept).length,
      limits: ROOMY_LIMITS,
      outcome: "kept",
      deleted: false,
    });
  });
});

describe("createPastKeeper: forget", () => {
  /** What the storage of these tests holds. */
  const STORED = { pool: keptPool(5), wallets: [keptWallet(1, 3)] };

  test("deletes everything the browser keeps of the past, and says so", () => {
    const { keeper, browser } = madeUpKeeping({ held: STORED });
    keeper.allow();
    assert.equal(keeper.forget(), "kept");
    assert.equal(browser.clears(), 1);
    assert.equal(browser.held(), null);
    const facts = keeper.facts();
    assert.equal(facts.poolAt, null);
    assert.equal(facts.wallets, 0);
    assert.equal(facts.characters, 0);
  });

  test("writes nothing more from then on, whatever read ends", () => {
    const { keeper, browser, told } = madeUpKeeping({ held: STORED });
    keeper.allow();
    keeper.forget();
    keeper.keep(keptView(keptPool(9)));
    keeper.keep(keptView(null, keptWallet(2, 6)));
    assert.deepEqual(browser.writes, []);
    assert.equal(browser.held(), null);
    assert.deepEqual(told, []);
  });

  test("says that the browser refused, and leaves what is kept, when it cannot delete", () => {
    const { keeper, browser } = madeUpKeeping({
      held: STORED,
      clearEnds: "refused",
    });
    keeper.allow();
    assert.equal(keeper.forget(), "refused");
    assert.deepEqual(browser.held(), STORED);
    assert.equal(keeper.facts().poolAt, 5);
    assert.equal(keeper.facts().wallets, 1);
    assert.equal(keeper.facts().deleted, false);
  });

  test("says that what was kept was deleted, from the deletion on", () => {
    const { keeper } = madeUpKeeping({ held: STORED });
    keeper.allow();
    assert.equal(keeper.facts().deleted, false);
    keeper.forget();
    assert.equal(keeper.facts().deleted, true);
  });

  test("goes on writing when a read ends, after a deletion the browser refused", () => {
    const { keeper, browser } = madeUpKeeping({
      held: STORED,
      clearEnds: "refused",
    });
    keeper.allow();
    keeper.forget();
    keeper.keep(keptView(keptPool(9)));
    assert.deepEqual(browser.held(), {
      pool: keptPool(9),
      wallets: [keptWallet(1, 3)],
    });
  });
});

/**
 * Lets the reads of the pool's past and of a wallet's end, one after the
 * other.
 *
 * @param made - The keeping that is given what they read.
 */
function readsEnd(made: MadeUpKeeping): void {
  made.keeper.keep(keptView(keptPool(9)));
  made.keeper.keep(keptView(null, keptWallet(2, 6)));
}

describe("createPastKeeper: what a deletion stops, and for how long", () => {
  /** What the storage of these tests holds at first. */
  const STORED = { pool: keptPool(5), wallets: [keptWallet(1, 3)] };

  /** What it holds once the two reads have ended, and both were kept. */
  const ANEW = { pool: keptPool(9), wallets: [keptWallet(2, 6)] };

  test("this page alone: the storage holds nothing of it, and the page opened again keeps the past as before", () => {
    const first = madeUpKeeping({ held: STORED });
    first.keeper.allow();
    first.keeper.forget();
    readsEnd(first);
    assert.equal(first.keeper.facts().deleted, true);
    assert.equal(first.browser.held(), null);

    const again = keepingOver(first.browser);
    again.keeper.allow();
    assert.equal(again.keeper.facts().deleted, false);
    readsEnd(again);
    assert.deepEqual(again.browser.held(), ANEW);
    assert.equal(again.keeper.facts().deleted, false);
  });

  test("nothing in another open tab, which stores the past again once its next read ends", () => {
    const { keeper, browser, told } = madeUpKeeping({ held: STORED });
    keeper.allow();
    browser.empty();
    readsEnd({ keeper, browser, told });
    assert.deepEqual(browser.held(), ANEW);
    assert.deepEqual(told, ["kept", "kept"]);
    assert.equal(keeper.facts().deleted, false);
  });
});
