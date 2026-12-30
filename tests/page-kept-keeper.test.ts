/**
 * Tests of the keeping of the chain's past in the browser
 * (`createPastKeeper` of `app/staking/ui/kept-past.ts`): what it
 * writes once a read of the past is over.
 *
 * The answer to such a read has what is worth keeping. The page adds that
 * to what the storage holds at that moment, and writes it, with no request
 * of its own. Nothing is written before the keeping is allowed to. A
 * browser with no room left is tried again with fewer wallets.
 *
 * The browser's storage is a made-up one (`helpers/page-kept.ts`). No page
 * exists, and no request leaves the process. What the keeping hands to the
 * app is tested in `page-kept-hand.test.ts`. What it says of itself, and
 * how it forgets, is tested in `page-kept-facts.test.ts`, and what it logs
 * in `page-kept-log.test.ts`.
 *
 * @module
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, mock, test } from "node:test";
import { dummyAddress } from "./helpers/addresses.ts";
import { settleAll } from "./helpers/fake-clock.ts";
import {
  keptPool,
  keptView,
  keptWallet,
  madeUpKeeping,
  type MadeUpStore,
} from "./helpers/page-kept.ts";
import { pageLogged } from "./helpers/page-log.ts";
import { pageServed, pageUnreachable } from "./helpers/page-requests.ts";

/**
 * Lists whose pasts each write held, in the order of the writes.
 *
 * @param browser - The storage.
 * @returns For each write, the wallets it held, first to last.
 */
function walletsWritten(browser: MadeUpStore): Array<ReadonlyArray<unknown>> {
  return browser.writes.map(({ wallets }) => wallets);
}

beforeEach(() => {
  pageLogged();
});

afterEach(() => {
  mock.restoreAll();
});

describe("createPastKeeper: before it is allowed to write", () => {
  test("writes nothing when a read of the past ends", () => {
    const { keeper, browser, told } = madeUpKeeping();
    keeper.keep(keptView(keptPool(9)));
    keeper.keep(keptView(null, keptWallet(1, 9)));
    assert.deepEqual(browser.writes, []);
    assert.equal(browser.held(), null);
    assert.deepEqual(told, []);
  });

  test("writes from the moment it is allowed to", () => {
    const { keeper, browser } = madeUpKeeping();
    keeper.keep(keptView(keptPool(9)));
    assert.deepEqual(browser.writes, []);
    keeper.allow();
    keeper.keep(keptView(keptPool(9)));
    assert.deepEqual(browser.held(), { pool: keptPool(9), wallets: [] });
  });
});

describe("createPastKeeper: keep", () => {
  test("writes the pool's past once, and at once: it asks the app for nothing", async () => {
    const { keeper, browser, told } = madeUpKeeping();
    keeper.allow();
    await pageServed(pageUnreachable(), async (sent) => {
      keeper.keep(keptView(keptPool(9)));
      assert.deepEqual(browser.held(), { pool: keptPool(9), wallets: [] });
      await settleAll();
      assert.deepEqual(sent, []);
    });
    assert.equal(browser.writes.length, 1);
    assert.deepEqual(told, ["kept"]);
  });

  test("writes a wallet's past once", () => {
    const { keeper, browser, told } = madeUpKeeping();
    keeper.allow();
    keeper.keep(keptView(null, keptWallet(1, 6)));
    assert.equal(browser.writes.length, 1);
    assert.deepEqual(browser.held(), {
      pool: null,
      wallets: [keptWallet(1, 6)],
    });
    assert.deepEqual(told, ["kept"]);
  });

  test("adds what the app gives to what the storage holds, and leaves the rest of it", () => {
    const stored = { pool: keptPool(5), wallets: [keptWallet(1, 3)] };
    const { keeper, browser } = madeUpKeeping({ held: stored });
    keeper.allow();
    keeper.keep(keptView(keptPool(9), keptWallet(2, 6)));
    assert.deepEqual(browser.held(), {
      pool: keptPool(9),
      wallets: [keptWallet(2, 6), keptWallet(1, 3)],
    });
  });

  test("adds to what the storage holds at that moment, so what another tab wrote meanwhile stays", () => {
    const { keeper, browser, told } = madeUpKeeping();
    keeper.allow();
    browser.put({ pool: null, wallets: [keptWallet(2, 5)] });
    keeper.keep(keptView(keptPool(9)));
    assert.deepEqual(browser.held(), {
      pool: keptPool(9),
      wallets: [keptWallet(2, 5)],
    });
    assert.equal(browser.writes.length, 1);
    assert.deepEqual(told, ["kept"]);
  });

  test("leaves a later reading that another tab wrote meanwhile, and writes nothing", () => {
    const { keeper, browser, told } = madeUpKeeping();
    const later = { pool: keptPool(12, [9, 9]), wallets: [] };
    keeper.allow();
    browser.put(later);
    keeper.keep(keptView(keptPool(9)));
    assert.deepEqual(browser.held(), later);
    assert.deepEqual(browser.writes, []);
    assert.deepEqual(told, []);
  });

  test("writes nothing for a reading that is kept already, by this tab or by another", () => {
    const stored = { pool: keptPool(9), wallets: [keptWallet(1, 5)] };
    const { keeper, browser, told } = madeUpKeeping();
    keeper.allow();
    browser.put(stored);
    keeper.keep(keptView(keptPool(9)));
    keeper.keep(keptView(null, keptWallet(1, 5)));
    assert.deepEqual(browser.writes, []);
    assert.deepEqual(told, []);

    keeper.keep(keptView(keptPool(10)));
    keeper.keep(keptView(keptPool(10)));
    assert.equal(browser.writes.length, 1);
  });

  test("writes nothing when the app has nothing worth keeping", () => {
    const stored = { pool: keptPool(5), wallets: [keptWallet(1, 3)] };
    const { keeper, browser, told } = madeUpKeeping({ held: stored });
    keeper.allow();
    keeper.keep(keptView(null));
    assert.deepEqual(browser.writes, []);
    assert.deepEqual(browser.held(), stored);
    assert.deepEqual(told, []);
    assert.equal(keeper.facts().outcome, null);
  });

  test("keeps no more wallets' pasts than the limit it was given", () => {
    const stored = {
      pool: null,
      wallets: [keptWallet(1, 3), keptWallet(2, 4)],
    };
    const { keeper, browser } = madeUpKeeping(
      { held: stored },
      { limits: { wallets: 2, characters: 100_000 } },
    );
    keeper.allow();
    keeper.keep(keptView(null, keptWallet(3, 6)));
    assert.deepEqual(browser.held(), {
      pool: null,
      wallets: [keptWallet(3, 6), keptWallet(1, 3)],
    });
  });

  test("keeps no more characters than the limit it was given", () => {
    const one = { pool: null, wallets: [keptWallet(3, 6)] };
    const { keeper, browser } = madeUpKeeping(
      { held: { pool: null, wallets: [keptWallet(1, 3)] } },
      { limits: { wallets: 5, characters: JSON.stringify(one).length } },
    );
    keeper.allow();
    keeper.keep(keptView(null, keptWallet(3, 6)));
    assert.deepEqual(browser.held(), one);
  });
});

describe("createPastKeeper: a write the browser does not take", () => {
  /** What the storage of these tests holds: two wallets' pasts. */
  const STORED = {
    pool: keptPool(5),
    wallets: [keptWallet(1, 3), keptWallet(2, 4)],
  };

  /** What a read gives to keep: a third wallet's past. */
  const THIRD = keptView(null, keptWallet(3, 6));

  test("tries again with fewer wallets while the browser has no room, and says once that it had no room for all of it", () => {
    const { keeper, browser, told } = madeUpKeeping({
      held: STORED,
      ends: (wallets) => (wallets > 1 ? "full" : "kept"),
    });
    keeper.allow();
    keeper.keep(THIRD);
    assert.deepEqual(walletsWritten(browser), [
      [dummyAddress(3), dummyAddress(1), dummyAddress(2)],
      [dummyAddress(3), dummyAddress(1)],
      [dummyAddress(3)],
    ]);
    assert.deepEqual(
      browser.writes.map(({ outcome }) => outcome),
      ["full", "full", "kept"],
    );
    assert.deepEqual(browser.held(), {
      pool: keptPool(5),
      wallets: [keptWallet(3, 6)],
    });
    /*- Less of it is kept than there was to keep, and the person is
        told so. */
    assert.deepEqual(told, ["full"]);
    assert.equal(keeper.facts().outcome, "full");
  });

  test("says that the browser had no room when not even the pool's past alone was taken", () => {
    const { keeper, browser, told } = madeUpKeeping({
      held: STORED,
      ends: () => "full",
    });
    keeper.allow();
    keeper.keep(THIRD);
    assert.deepEqual(walletsWritten(browser), [
      [dummyAddress(3), dummyAddress(1), dummyAddress(2)],
      [dummyAddress(3), dummyAddress(1)],
      [dummyAddress(3)],
      [],
    ]);
    assert.deepEqual(browser.held(), STORED);
    assert.deepEqual(told, ["full"]);
    assert.equal(keeper.facts().outcome, "full");
  });

  test("does not try again when the browser refuses the write", () => {
    const { keeper, browser, told } = madeUpKeeping({
      held: STORED,
      ends: () => "refused",
    });
    keeper.allow();
    keeper.keep(THIRD);
    assert.equal(browser.writes.length, 1);
    assert.deepEqual(browser.held(), STORED);
    assert.deepEqual(told, ["refused"]);
    assert.equal(keeper.facts().outcome, "refused");
  });

  test("tries the next read that ends, after a write the browser did not take", () => {
    let room = false;
    const { keeper, browser, told } = madeUpKeeping({
      ends: () => (room ? "kept" : "refused"),
    });
    keeper.allow();
    keeper.keep(keptView(keptPool(9)));
    room = true;
    keeper.keep(keptView(keptPool(9)));
    assert.deepEqual(told, ["refused", "kept"]);
    assert.deepEqual(browser.held(), { pool: keptPool(9), wallets: [] });
    assert.equal(keeper.facts().outcome, "kept");
  });
});
