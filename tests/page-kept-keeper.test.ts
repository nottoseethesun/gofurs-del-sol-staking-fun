/**
 * Tests of the keeping of the chain's past in the browser
 * (`createPastKeeper` of `app/staking/ui/kept-past.ts`): what it
 * writes once a read of the past is over.
 *
 * The page then asks the app what is worth keeping, adds it to what
 * the storage holds at that moment, and writes it. Nothing is written
 * before the keeping is allowed to. A browser with no room left is
 * tried again with fewer wallets, and an app that does not answer
 * costs nothing: the next read that ends tries again.
 *
 * The browser's storage is a made-up one (`helpers/page-kept.ts`), and
 * a stand-in answers for the app (`helpers/page-requests.ts`). No page
 * exists, and no request leaves the process. What the keeping hands
 * back to the app is tested in `page-kept-hand.test.ts`. What it says
 * of itself, and how it forgets, is tested in
 * `page-kept-facts.test.ts`, and what it logs in
 * `page-kept-log.test.ts`.
 *
 * @module
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, mock, test } from "node:test";
import type { OwnSettings } from "../lib/config/own-settings.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import { settleAll } from "./helpers/fake-clock.ts";
import {
  appGiving,
  keptPool,
  keptView,
  keptWallet,
  madeUpKeeping,
  type MadeUpStore,
} from "./helpers/page-kept.ts";
import { pageLogged } from "./helpers/page-log.ts";
import {
  pageAnswering,
  pageHeld,
  pageServed,
  pageUnreachable,
  type PageRequest,
  type PageServer,
} from "./helpers/page-requests.ts";

/**
 * Lists whose pasts each write held, in the order of the writes.
 *
 * @param browser - The storage.
 * @returns For each write, the wallets it held, first to last.
 */
function walletsWritten(browser: MadeUpStore): Array<ReadonlyArray<unknown>> {
  return browser.writes.map(({ wallets }) => wallets);
}

/**
 * Lists what the keeping asked the app for, each time in the body of a
 * request for what is worth keeping, and never in an address, which a
 * server on the way may log.
 *
 * @param sent - The requests.
 * @returns What each carried, in order.
 * @throws When any of them went elsewhere.
 */
function asked(sent: ReadonlyArray<PageRequest>): Array<unknown> {
  return sent.map(({ line, body }) => {
    assert.equal(line, "POST /api/kept/take");
    return body;
  });
}

beforeEach(() => {
  pageLogged();
});

afterEach(() => {
  mock.restoreAll();
});

describe("createPastKeeper: before it is allowed to write", () => {
  test("writes nothing when a read of the past ends", async () => {
    const { keeper, browser, told } = madeUpKeeping();
    const app = appGiving(keptPool(9), keptWallet(1, 9));
    await pageServed(app, async () => {
      keeper.keep(null, 9);
      keeper.keep(dummyAddress(1), 9);
      await settleAll();
    });
    assert.deepEqual(browser.writes, []);
    assert.equal(browser.held(), null);
    assert.deepEqual(told, []);
  });

  test("writes from the moment it is allowed to", async () => {
    const { keeper, browser } = madeUpKeeping();
    await pageServed(pageAnswering(keptView(keptPool(9))), async () => {
      keeper.keep(null, 9);
      await settleAll();
      assert.deepEqual(browser.writes, []);
      keeper.allow();
      keeper.keep(null, 9);
      await settleAll();
    });
    assert.deepEqual(browser.held(), { pool: keptPool(9), wallets: [] });
  });
});

describe("createPastKeeper: keep", () => {
  test("asks the app what is worth keeping of the pool's past, and writes it once", async () => {
    const { keeper, browser, told } = madeUpKeeping();
    keeper.allow();
    await pageServed(pageAnswering(keptView(keptPool(9))), async (sent) => {
      keeper.keep(null, 9);
      await settleAll();
      assert.deepEqual(asked(sent), [{}]);
    });
    assert.equal(browser.writes.length, 1);
    assert.deepEqual(browser.held(), { pool: keptPool(9), wallets: [] });
    assert.deepEqual(told, ["kept"]);
  });

  test("asks for a wallet's past by the wallet, and writes it once", async () => {
    const { keeper, browser, told } = madeUpKeeping();
    const wallet = dummyAddress(1);
    const app = pageAnswering(keptView(null, keptWallet(1, 6)));
    keeper.allow();
    await pageServed(app, async (sent) => {
      keeper.keep(wallet, 6);
      await settleAll();
      assert.deepEqual(asked(sent), [{ wallet }]);
    });
    assert.equal(browser.writes.length, 1);
    assert.deepEqual(browser.held(), {
      pool: null,
      wallets: [keptWallet(1, 6)],
    });
    assert.deepEqual(told, ["kept"]);
  });

  test("sends along what the person set, so that the app gives what it read through the person's own list", async () => {
    const own: OwnSettings = {
      usdPriceMinutes: 5,
      historyProviders: [{ name: "A provider", key: "a-made-up-key" }],
    };
    const { keeper } = madeUpKeeping(
      {},
      { settings: { along: () => ({ own }) } },
    );
    const wallet = dummyAddress(1);
    keeper.allow();
    await pageServed(pageAnswering(keptView(null)), async (sent) => {
      keeper.keep(null, 9);
      keeper.keep(wallet, 6);
      await settleAll();
      assert.deepEqual(asked(sent), [{ own }, { wallet, own }]);
    });
  });

  test("adds what the app gives to what the storage holds, and leaves the rest of it", async () => {
    const stored = { pool: keptPool(5), wallets: [keptWallet(1, 3)] };
    const { keeper, browser } = madeUpKeeping({ held: stored });
    const app = pageAnswering(keptView(keptPool(9), keptWallet(2, 6)));
    keeper.allow();
    await pageServed(app, async () => {
      keeper.keep(dummyAddress(2), 6);
      await settleAll();
    });
    assert.deepEqual(browser.held(), {
      pool: keptPool(9),
      wallets: [keptWallet(2, 6), keptWallet(1, 3)],
    });
  });

  test("adds to what the storage holds at that moment, so what another tab wrote meanwhile stays", async () => {
    const { keeper, browser, told } = madeUpKeeping();
    const app = pageHeld();
    keeper.allow();
    await pageServed(app.server, async () => {
      keeper.keep(null, 9);
      await settleAll();
      assert.equal(app.waiting(), 1);
      browser.put({ pool: null, wallets: [keptWallet(2, 5)] });
      app.answer(keptView(keptPool(9)));
      await settleAll();
    });
    assert.deepEqual(browser.held(), {
      pool: keptPool(9),
      wallets: [keptWallet(2, 5)],
    });
    assert.equal(browser.writes.length, 1);
    assert.deepEqual(told, ["kept"]);
  });

  test("leaves a later reading that another tab wrote meanwhile, and writes nothing", async () => {
    const { keeper, browser, told } = madeUpKeeping();
    const app = pageHeld();
    const later = { pool: keptPool(12, [9, 9]), wallets: [] };
    keeper.allow();
    await pageServed(app.server, async () => {
      keeper.keep(null, 9);
      await settleAll();
      browser.put(later);
      app.answer(keptView(keptPool(9)));
      await settleAll();
    });
    assert.deepEqual(browser.held(), later);
    assert.deepEqual(browser.writes, []);
    assert.deepEqual(told, []);
  });

  test("asks nothing for a reading that is kept already", async () => {
    const stored = { pool: keptPool(9), wallets: [keptWallet(1, 5)] };
    const { keeper, browser } = madeUpKeeping({ held: stored });
    const app = appGiving(keptPool(9), keptWallet(1, 5));
    keeper.allow();
    await pageServed(app, async (sent) => {
      keeper.keep(null, 9);
      keeper.keep(dummyAddress(1), 5);
      await settleAll();
      assert.deepEqual(sent, []);
    });
    assert.deepEqual(browser.writes, []);
  });

  test("asks for a reading of another moment, and for a wallet whose past is not kept", async () => {
    const stored = { pool: keptPool(9), wallets: [keptWallet(1, 5)] };
    const { keeper } = madeUpKeeping({ held: stored });
    keeper.allow();
    await pageServed(pageAnswering(keptView(null)), async (sent) => {
      keeper.keep(null, 10);
      keeper.keep(dummyAddress(1), 6);
      keeper.keep(dummyAddress(2), 5);
      await settleAll();
      assert.deepEqual(asked(sent), [
        {},
        { wallet: dummyAddress(1) },
        { wallet: dummyAddress(2) },
      ]);
    });
  });

  test("does not ask again for a reading it has just kept", async () => {
    const { keeper, browser } = madeUpKeeping();
    keeper.allow();
    await pageServed(pageAnswering(keptView(keptPool(9))), async (sent) => {
      keeper.keep(null, 9);
      await settleAll();
      keeper.keep(null, 9);
      await settleAll();
      assert.equal(sent.length, 1);
    });
    assert.equal(browser.writes.length, 1);
  });

  test("does not write, or ask again, for a reading another tab has kept already", async () => {
    const { keeper, browser, told } = madeUpKeeping();
    keeper.allow();
    browser.put({ pool: keptPool(9), wallets: [] });
    await pageServed(pageAnswering(keptView(keptPool(9))), async (sent) => {
      keeper.keep(null, 9);
      await settleAll();
      assert.equal(sent.length, 1);
      keeper.keep(null, 9);
      await settleAll();
      assert.equal(sent.length, 1);
    });
    assert.deepEqual(browser.writes, []);
    assert.deepEqual(told, []);
  });

  test("keeps the pool's past and a wallet's when two reads end together", async () => {
    const { keeper, browser, told } = madeUpKeeping();
    const app = appGiving(keptPool(9), keptWallet(1, 6));
    keeper.allow();
    await pageServed(app, async () => {
      keeper.keep(null, 9);
      keeper.keep(dummyAddress(1), 6);
      await settleAll();
    });
    assert.deepEqual(browser.held(), {
      pool: keptPool(9),
      wallets: [keptWallet(1, 6)],
    });
    assert.deepEqual(told, ["kept", "kept"]);
  });

  test("keeps no more wallets' pasts than the limit it was given", async () => {
    const stored = {
      pool: null,
      wallets: [keptWallet(1, 3), keptWallet(2, 4)],
    };
    const { keeper, browser } = madeUpKeeping(
      { held: stored },
      { limits: { wallets: 2, characters: 100_000 } },
    );
    const app = pageAnswering(keptView(null, keptWallet(3, 6)));
    keeper.allow();
    await pageServed(app, async () => {
      keeper.keep(dummyAddress(3), 6);
      await settleAll();
    });
    assert.deepEqual(browser.held(), {
      pool: null,
      wallets: [keptWallet(3, 6), keptWallet(1, 3)],
    });
  });

  test("keeps no more characters than the limit it was given", async () => {
    const one = { pool: null, wallets: [keptWallet(3, 6)] };
    const { keeper, browser } = madeUpKeeping(
      { held: { pool: null, wallets: [keptWallet(1, 3)] } },
      { limits: { wallets: 5, characters: JSON.stringify(one).length } },
    );
    const app = pageAnswering(keptView(null, keptWallet(3, 6)));
    keeper.allow();
    await pageServed(app, async () => {
      keeper.keep(dummyAddress(3), 6);
      await settleAll();
    });
    assert.deepEqual(browser.held(), one);
  });
});

describe("createPastKeeper: a write the browser does not take", () => {
  /** What the storage of these tests holds: two wallets' pasts. */
  const STORED = {
    pool: keptPool(5),
    wallets: [keptWallet(1, 3), keptWallet(2, 4)],
  };

  /** The app, which gives a third wallet's past. */
  const THIRD = pageAnswering(keptView(null, keptWallet(3, 6)));

  test("tries again with fewer wallets while the browser has no room, and says once that it had no room for all of it", async () => {
    const { keeper, browser, told } = madeUpKeeping({
      held: STORED,
      ends: (wallets) => (wallets > 1 ? "full" : "kept"),
    });
    keeper.allow();
    await pageServed(THIRD, async () => {
      keeper.keep(dummyAddress(3), 6);
      await settleAll();
    });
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

  test("says that the browser had no room when not even the pool's past alone was taken", async () => {
    const { keeper, browser, told } = madeUpKeeping({
      held: STORED,
      ends: () => "full",
    });
    keeper.allow();
    await pageServed(THIRD, async () => {
      keeper.keep(dummyAddress(3), 6);
      await settleAll();
    });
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

  test("does not try again when the browser refuses the write", async () => {
    const { keeper, browser, told } = madeUpKeeping({
      held: STORED,
      ends: () => "refused",
    });
    keeper.allow();
    await pageServed(THIRD, async () => {
      keeper.keep(dummyAddress(3), 6);
      await settleAll();
    });
    assert.equal(browser.writes.length, 1);
    assert.deepEqual(browser.held(), STORED);
    assert.deepEqual(told, ["refused"]);
    assert.equal(keeper.facts().outcome, "refused");
  });

  test("tries the next read that ends, after a write the browser did not take", async () => {
    let room = false;
    const { keeper, browser, told } = madeUpKeeping({
      ends: () => (room ? "kept" : "refused"),
    });
    keeper.allow();
    await pageServed(pageAnswering(keptView(keptPool(9))), async () => {
      keeper.keep(null, 9);
      await settleAll();
      room = true;
      keeper.keep(null, 9);
      await settleAll();
    });
    assert.deepEqual(told, ["refused", "kept"]);
    assert.deepEqual(browser.held(), { pool: keptPool(9), wallets: [] });
    assert.equal(keeper.facts().outcome, "kept");
  });
});

describe("createPastKeeper: an app that gives nothing to keep", () => {
  /** What the storage of these tests holds. */
  const STORED = { pool: keptPool(5), wallets: [keptWallet(1, 3)] };

  /**
   * Lets a read of the pool's past end while the given app answers,
   * and checks that nothing was written.
   *
   * @param app - The app.
   */
  async function assertNothingWritten(app: PageServer): Promise<void> {
    const { keeper, browser, told } = madeUpKeeping({ held: STORED });
    keeper.allow();
    await pageServed(app, async (sent) => {
      assert.doesNotThrow(() => {
        keeper.keep(null, 9);
      });
      await settleAll();
      assert.equal(sent.length, 1);
    });
    assert.deepEqual(browser.writes, []);
    assert.deepEqual(browser.held(), STORED);
    assert.deepEqual(told, []);
    assert.equal(keeper.facts().outcome, null);
  }

  test("writes nothing, and throws nothing, when the app cannot be reached", async () => {
    await assertNothingWritten(pageUnreachable());
  });

  test("writes nothing when the app answers with an error", async () => {
    const error = { error: "The network is not answering just now." };
    await assertNothingWritten(pageAnswering(error, 503));
  });

  test("writes nothing when the app's answer cannot be read", async () => {
    await assertNothingWritten(() =>
      Promise.resolve(new Response("<html>not JSON</html>")),
    );
  });

  test("writes nothing when the app has nothing worth keeping yet", async () => {
    await assertNothingWritten(pageAnswering(keptView(null)));
  });
});
