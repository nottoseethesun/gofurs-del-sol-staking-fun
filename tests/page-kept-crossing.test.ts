/**
 * Tests of a write of the page's that crossed a deletion made in
 * another tab (`createPastKeeper` in `app/staking/ui/kept-past.ts`).
 *
 * A browser may tell a page of another tab's deletion a moment late,
 * and show the page the deleted value until then. A page that writes
 * in that moment puts a past back that the person has just deleted.
 * These tests pin what it does as the news arrives: it removes its own
 * write, whatever the storage held before, and leaves what another
 * page wrote.
 *
 * `spec/stored-history.pml` checks the same in every order of events
 * (`deletedIsGone`). The browser's store and the app are made up
 * (`helpers/page-kept.ts`).
 *
 * @module
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, mock, test } from "node:test";
import { dummyAddress } from "./helpers/addresses.ts";
import { settleAll } from "./helpers/fake-clock.ts";
import {
  appGiving,
  keptPool,
  keptWallet,
  madeUpKeeping,
  type MadeUpKeeping,
} from "./helpers/page-kept.ts";
import { pageLogged } from "./helpers/page-log.ts";
import { pageServed } from "./helpers/page-requests.ts";

/** What the storage held before the page of these tests was opened. */
const STORED = { pool: keptPool(5), wallets: [keptWallet(1, 3)] };

beforeEach(() => {
  pageLogged();
});

afterEach(() => {
  mock.restoreAll();
});

/**
 * Has the page write the pool's past, read at a later time than the
 * one it held.
 *
 * @param made - The page's keeping.
 * @param at - When the pool's past was read.
 */
async function writes(made: MadeUpKeeping, at: number): Promise<void> {
  made.keeper.allow();
  await pageServed(appGiving(keptPool(at), null), async () => {
    made.keeper.keep(null, at);
    await settleAll();
  });
}

describe("createPastKeeper: a write that crossed a deletion in another tab", () => {
  test("is removed as the page hears of the deletion, and the page writes nothing more", async () => {
    const made = madeUpKeeping({ held: STORED });
    await writes(made, 9);
    assert.deepEqual(made.browser.held(), { ...STORED, pool: keptPool(9) });
    made.browser.hearEmptied();
    assert.equal(made.browser.held(), null);
    assert.equal(made.browser.clears(), 1);
    assert.equal(made.keeper.facts().deleted, true);
    await writes(made, 12);
    assert.equal(made.browser.writes.length, 1);
    assert.equal(made.browser.held(), null);
  });

  test("is removed too where the page had found nothing stored", async () => {
    const made = madeUpKeeping();
    made.browser.emptyUnheard();
    await writes(made, 9);
    assert.notEqual(made.browser.held(), null);
    made.browser.hearEmptied();
    assert.equal(made.browser.held(), null);
    assert.equal(made.keeper.facts().deleted, true);
  });

  test("is removed though the page has looked at the storage since", async () => {
    const made = madeUpKeeping({ held: STORED });
    await writes(made, 9);
    assert.equal(made.keeper.facts().poolAt, 9);
    made.browser.hearEmptied();
    assert.equal(made.browser.held(), null);
  });

  test("is removed though the browser had room for a part of it alone", async () => {
    const made = madeUpKeeping({
      held: { pool: null, wallets: [keptWallet(1, 3), keptWallet(2, 2)] },
      ends: (wallets) => (wallets > 1 ? "full" : "kept"),
    });
    await writes(made, 9);
    assert.deepEqual(made.browser.held(), {
      pool: keptPool(9),
      wallets: [keptWallet(1, 3)],
    });
    made.browser.hearEmptied();
    assert.equal(made.browser.held(), null);
  });
});

describe("createPastKeeper: what a page leaves in the storage as it hears of a deletion", () => {
  test("is what another page has stored over this page's write", async () => {
    const made = madeUpKeeping({ held: STORED });
    await writes(made, 9);
    const others = { pool: keptPool(11), wallets: [] };
    made.browser.put(others);
    made.browser.hearEmptied();
    assert.deepEqual(made.browser.held(), others);
    assert.equal(made.browser.clears(), 0);
    assert.equal(made.keeper.facts().deleted, true);
  });

  test("is what another page has stored anew, though it is the very past this page wrote", async () => {
    const made = madeUpKeeping({ held: STORED });
    await writes(made, 9);
    const same = made.browser.held();
    made.browser.emptyUnheard();
    made.browser.put(same);
    made.browser.hearEmptied();
    assert.deepEqual(made.browser.held(), same);
    assert.equal(made.browser.clears(), 0);
  });

  test("is what another page has stored, where this page wrote nothing", () => {
    const made = madeUpKeeping({ held: STORED });
    made.keeper.allow();
    made.browser.hearEmptied();
    assert.deepEqual(made.browser.held(), STORED);
    assert.equal(made.browser.clears(), 0);
    assert.equal(made.keeper.facts().deleted, true);
  });

  test("is nothing of its own to remove, where the deletion came after its write", async () => {
    const made = madeUpKeeping({ held: STORED });
    await writes(made, 9);
    made.browser.emptyElsewhere();
    assert.equal(made.browser.held(), null);
    assert.equal(made.browser.clears(), 0);
    assert.equal(made.keeper.facts().deleted, true);
  });
});

describe("createPastKeeper: a wallet's past written as a deletion crossed", () => {
  test("goes with the rest of the page's write", async () => {
    const made = madeUpKeeping({ held: STORED });
    made.keeper.allow();
    await pageServed(appGiving(null, keptWallet(2, 6)), async () => {
      made.keeper.keep(dummyAddress(2), 6);
      await settleAll();
    });
    assert.deepEqual(made.browser.held(), {
      pool: keptPool(5),
      wallets: [keptWallet(2, 6), keptWallet(1, 3)],
    });
    made.browser.hearEmptied();
    assert.equal(made.browser.held(), null);
  });
});
