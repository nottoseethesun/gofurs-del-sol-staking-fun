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
 * ended would put it all back. A deletion made in another tab stops
 * the writing in the same way. So does one the browser has not told
 * the page of yet, which the page sees by its own storage: it had a
 * kept past, and finds none. The storage holds nothing of the stop.
 * An app set to keep nothing removes what an earlier visit kept.
 *
 * The browser's storage is a made-up one (`helpers/page-kept.ts`), and
 * a stand-in answers for the app (`helpers/page-requests.ts`). What
 * the keeping writes is tested in `page-kept-keeper.test.ts`, and what
 * it logs in `page-kept-log.test.ts`.
 *
 * @module
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, mock, test } from "node:test";
import type { PastKeeperDeps } from "../app/staking/ui/kept-past.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import { settleAll } from "./helpers/fake-clock.ts";
import {
  ROOMY_LIMITS,
  appGiving,
  keptPool,
  keepingOver,
  keptView,
  keptWallet,
  madeUpKeeping,
  type MadeUpKeeping,
} from "./helpers/page-kept.ts";
import { pageLogged } from "./helpers/page-log.ts";
import { pageHeld, pageServed } from "./helpers/page-requests.ts";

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
    test(`writes nothing ${way}, though it is allowed to`, async () => {
      const { keeper, browser, told } = madeUpKeeping(
        { held: STORED },
        changes,
      );
      const app = appGiving(keptPool(9), keptWallet(2, 6));
      keeper.allow();
      await pageServed(app, async () => {
        keeper.keep(null, 9);
        keeper.keep(dummyAddress(2), 6);
        await settleAll();
      });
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

  test("hears nothing of another tab's deletion where the browser keeps nothing for the page", () => {
    const { keeper, browser } = madeUpKeeping(
      { held: STORED },
      { available: false },
    );
    browser.emptyElsewhere();
    assert.equal(keeper.facts().deleted, false);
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
    browser.emptyUnheard();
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

  test("say what a read that ended has kept since", async () => {
    const { keeper } = madeUpKeeping();
    const app = appGiving(keptPool(9), keptWallet(1, 6));
    keeper.allow();
    await pageServed(app, async () => {
      keeper.keep(null, 9);
      keeper.keep(dummyAddress(1), 6);
      await settleAll();
    });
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

  test("writes nothing more from then on, whatever read ends", async () => {
    const { keeper, browser, told } = madeUpKeeping({ held: STORED });
    const app = appGiving(keptPool(9), keptWallet(2, 6));
    keeper.allow();
    keeper.forget();
    await pageServed(app, async () => {
      keeper.keep(null, 9);
      keeper.keep(dummyAddress(2), 6);
      await settleAll();
    });
    assert.deepEqual(browser.writes, []);
    assert.equal(browser.held(), null);
    assert.deepEqual(told, []);
  });

  test("writes nothing for a read whose keeping was under way when the person deleted", async () => {
    const { keeper, browser, told } = madeUpKeeping({ held: STORED });
    const app = pageHeld();
    keeper.allow();
    await pageServed(app.server, async () => {
      keeper.keep(null, 9);
      await settleAll();
      assert.equal(app.waiting(), 1);
      assert.equal(keeper.forget(), "kept");
      app.answer(keptView(keptPool(9)));
      await settleAll();
    });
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

  test("goes on writing when a read ends, after a deletion the browser refused", async () => {
    const { keeper, browser } = madeUpKeeping({
      held: STORED,
      clearEnds: "refused",
    });
    keeper.allow();
    keeper.forget();
    await pageServed(appGiving(keptPool(9), null), async () => {
      keeper.keep(null, 9);
      await settleAll();
    });
    assert.deepEqual(browser.held(), {
      pool: keptPool(9),
      wallets: [keptWallet(1, 3)],
    });
  });
});

describe("createPastKeeper: a deletion in another tab", () => {
  /** What the storage of these tests holds. */
  const STORED = { pool: keptPool(5), wallets: [keptWallet(1, 3)] };

  test("is taken as the person's own: nothing more is written, whatever read ends", async () => {
    const { keeper, browser, told } = madeUpKeeping({ held: STORED });
    const app = appGiving(keptPool(9), keptWallet(2, 6));
    keeper.allow();
    browser.emptyElsewhere();
    await pageServed(app, async () => {
      keeper.keep(null, 9);
      keeper.keep(dummyAddress(2), 6);
      await settleAll();
    });
    assert.deepEqual(browser.writes, []);
    assert.equal(browser.held(), null);
    assert.deepEqual(told, []);
    assert.equal(browser.clears(), 0);
  });

  test("is told in the figures: nothing is kept, and it was deleted", () => {
    const { keeper, browser } = madeUpKeeping({ held: STORED });
    keeper.allow();
    browser.emptyElsewhere();
    const facts = keeper.facts();
    assert.equal(facts.deleted, true);
    assert.equal(facts.poolAt, null);
    assert.equal(facts.wallets, 0);
    assert.equal(facts.characters, 0);
  });

  test("stops a read whose keeping was under way", async () => {
    const { keeper, browser, told } = madeUpKeeping({ held: STORED });
    const app = pageHeld();
    keeper.allow();
    await pageServed(app.server, async () => {
      keeper.keep(null, 9);
      await settleAll();
      assert.equal(app.waiting(), 1);
      browser.emptyElsewhere();
      app.answer(keptView(keptPool(9)));
      await settleAll();
    });
    assert.deepEqual(browser.writes, []);
    assert.equal(browser.held(), null);
    assert.deepEqual(told, []);
  });

  test("keeps the page from writing even when it is allowed to only afterward", async () => {
    const { keeper, browser } = madeUpKeeping({ held: STORED });
    browser.emptyElsewhere();
    keeper.allow();
    await pageServed(appGiving(keptPool(9), null), async () => {
      keeper.keep(null, 9);
      await settleAll();
    });
    assert.deepEqual(browser.writes, []);
    assert.equal(browser.held(), null);
  });

  test("hands the app nothing afterward: what was kept is gone", async () => {
    const { keeper, browser } = madeUpKeeping({ held: STORED });
    keeper.allow();
    browser.emptyElsewhere();
    assert.equal(await keeper.hand(null), null);
  });
});

/**
 * Lets the reads of the pool's past and of a wallet's end, one after
 * the other, each with its keeping done before the next.
 *
 * @param made - The keeping told of them.
 */
async function readsEnd(made: MadeUpKeeping): Promise<void> {
  const app = appGiving(keptPool(9), keptWallet(2, 6));
  await pageServed(app, async () => {
    made.keeper.keep(null, 9);
    await settleAll();
    made.keeper.keep(dummyAddress(2), 6);
    await settleAll();
  });
}

describe("createPastKeeper: a deletion the page has not been told of", () => {
  /** What the storage of these tests holds. */
  const STORED = { pool: keptPool(5), wallets: [keptWallet(1, 3)] };

  test("stops the writing once a read ends: a past was kept, and none is there now", async () => {
    const made = madeUpKeeping({ held: STORED });
    made.keeper.allow();
    made.browser.emptyUnheard();
    await readsEnd(made);
    assert.deepEqual(made.browser.writes, []);
    assert.equal(made.browser.held(), null);
    assert.deepEqual(made.told, []);
    assert.equal(made.keeper.facts().deleted, true);
  });

  test("stops a read whose keeping was under way", async () => {
    const { keeper, browser, told } = madeUpKeeping({ held: STORED });
    const app = pageHeld();
    keeper.allow();
    await pageServed(app.server, async () => {
      keeper.keep(null, 9);
      await settleAll();
      assert.equal(app.waiting(), 1);
      browser.emptyUnheard();
      app.answer(keptView(keptPool(9)));
      await settleAll();
    });
    assert.deepEqual(browser.writes, []);
    assert.equal(browser.held(), null);
    assert.deepEqual(told, []);
  });

  test("is told in the figures as soon as they are asked for, and stops the writing from then on", async () => {
    const made = madeUpKeeping({ held: STORED });
    made.keeper.allow();
    made.browser.emptyUnheard();
    const facts = made.keeper.facts();
    assert.equal(facts.deleted, true);
    assert.equal(facts.characters, 0);
    await readsEnd(made);
    assert.deepEqual(made.browser.writes, []);
    assert.equal(made.browser.held(), null);
  });

  test("is seen for a past the page wrote itself since it was opened", async () => {
    const made = madeUpKeeping();
    made.keeper.allow();
    await readsEnd(made);
    assert.equal(made.browser.writes.length, 2);
    made.browser.emptyUnheard();
    await pageServed(appGiving(keptPool(12), null), async () => {
      made.keeper.keep(null, 12);
      await settleAll();
    });
    assert.equal(made.browser.writes.length, 2);
    assert.equal(made.browser.held(), null);
    assert.equal(made.keeper.facts().deleted, true);
  });

  test("is not seen in a storage that held nothing before: the page writes there as always", async () => {
    const made = madeUpKeeping();
    made.keeper.allow();
    assert.equal(made.keeper.facts().deleted, false);
    await readsEnd(made);
    assert.deepEqual(made.browser.held(), {
      pool: keptPool(9),
      wallets: [keptWallet(2, 6)],
    });
    assert.equal(made.keeper.facts().deleted, false);
  });
});

describe("createPastKeeper: how long a stop lasts", () => {
  /** Each way what is kept can be deleted, as a test does it. */
  const DELETIONS: ReadonlyArray<
    readonly [string, (made: MadeUpKeeping) => void]
  > = [
    ["in this tab", ({ keeper }) => keeper.forget()],
    ["in another tab", ({ browser }) => browser.emptyElsewhere()],
    ["with no news of it yet", ({ browser }) => browser.emptyUnheard()],
  ];

  for (const [where, deleteAll] of DELETIONS) {
    test(`a deletion ${where} stops this page alone: the storage holds nothing of it, and the page opened again keeps the past as before`, async () => {
      const first = madeUpKeeping({
        held: { pool: keptPool(5), wallets: [keptWallet(1, 3)] },
      });
      first.keeper.allow();
      deleteAll(first);
      await readsEnd(first);
      assert.equal(first.keeper.facts().deleted, true);
      assert.equal(first.browser.held(), null);

      const again = keepingOver(first.browser);
      again.keeper.allow();
      assert.equal(again.keeper.facts().deleted, false);
      await readsEnd(again);
      assert.deepEqual(again.browser.held(), {
        pool: keptPool(9),
        wallets: [keptWallet(2, 6)],
      });
      assert.equal(again.keeper.facts().deleted, false);
    });
  }
});
