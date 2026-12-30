/**
 * Tests of what the page hands to the app of the chain's past that its
 * browser kept (`ofPool`, `ofWallet` and `hand` of `createPastKeeper`,
 * `app/staking/ui/kept-past.ts`).
 *
 * When the page asks for the pool's past, for a wallet's stakes over time
 * or for a calendar file, what it kept of that past goes along in the
 * request's body. It is passed on as it stands: the app checks it.
 *
 * While nothing of a wallet's is shown yet, the page first hands over the
 * wallet's kept past by itself. The app answers with the wallet's stakes
 * over time as it then holds them, with no read of the wallet's past. A
 * hand-over that fails is no trouble: the past is then read from the
 * network, so the call gives `null`. It rejects only when the page itself
 * ended it.
 *
 * The browser's storage is a made-up one (`helpers/page-kept.ts`), and a
 * stand-in answers for the app (`helpers/page-requests.ts`). What the
 * keeping writes is tested in `page-kept-keeper.test.ts`, and what it logs
 * in `page-kept-log.test.ts`.
 *
 * @module
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, mock, test } from "node:test";
import type { OwnSettings } from "../lib/config/own-settings.ts";
import type { HistoryView, KeptTakenView } from "../lib/staking/view-types.ts";
import { isAbort } from "../lib/ui/api.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import { settleAll } from "./helpers/fake-clock.ts";
import {
  keptPool,
  keptView,
  keptWallet,
  madeUpKeeping,
  type KeepingChanges,
  type MadeUpKeeping,
} from "./helpers/page-kept.ts";
import { pageLogged } from "./helpers/page-log.ts";
import {
  pageAnswering,
  pageServed,
  pageSilent,
  pageUnreachable,
  type PageRequest,
} from "./helpers/page-requests.ts";
import { underWay } from "./helpers/service-fakes.ts";

/** The connected wallet of these tests. */
const WALLET = dummyAddress(2);

/** What the storage of these tests holds: the pool's past, and two wallets'. */
const STORED = {
  pool: keptPool(5),
  wallets: [keptWallet(1, 3), keptWallet(2, 4)],
};

/** A wallet's stakes over time, as the app answers with them. */
const HISTORY: HistoryView = {
  wallet: WALLET,
  chainTime: 1_790_000_500,
  stakes: [],
  complete: true,
  numbersRead: 1,
  readAt: 1_790_000_600_000,
};

/** The app's answer when it holds the wallet's stakes over time. */
const TAKEN: KeptTakenView = { history: HISTORY };

/** The app's answer when it holds nothing of a wallet's past. */
const NOTHING_HELD: KeptTakenView = { history: null };

/**
 * Builds a keeping over a made-up storage.
 *
 * @param held - What the storage holds; nothing when left out.
 * @param changes - What the keeping uses, where a test sets it.
 * @returns The keeping and its storage.
 */
function keeping(held?: unknown, changes: KeepingChanges = {}): MadeUpKeeping {
  return madeUpKeeping(held === undefined ? {} : { held }, changes);
}

/**
 * Lists what the page sent: each request's line and what it carried.
 *
 * @param sent - The requests.
 * @returns A line and a body for each.
 */
function linesAndBodies(
  sent: ReadonlyArray<PageRequest>,
): Array<readonly [string, unknown]> {
  return sent.map(({ line, body }) => [line, body]);
}

beforeEach(() => {
  pageLogged();
});

afterEach(() => {
  mock.restoreAll();
});

/** Each way a browser keeps nothing. */
const KEEPS_NOTHING: ReadonlyArray<readonly [string, KeepingChanges]> = [
  ["with no storage for the page", { available: false }],
  ["with no character allowed", { limits: { wallets: 5, characters: 0 } }],
];

describe("createPastKeeper: what goes along with a read of the past", () => {
  test("is the pool's kept past with a read of the pool's, and the wallet's with a read of the wallet's", () => {
    const { keeper } = keeping(STORED);
    assert.deepEqual(keeper.ofPool(), { pool: keptPool(5) });
    assert.deepEqual(keeper.ofWallet(WALLET), { walletPast: keptWallet(2, 4) });
  });

  test("is nothing where nothing is kept of it", () => {
    const { keeper } = keeping({ pool: null, wallets: [keptWallet(2, 4)] });
    assert.deepEqual(keeper.ofPool(), {});
    assert.deepEqual(keeper.ofWallet(dummyAddress(9)), {});
    assert.deepEqual(keeping().keeper.ofPool(), {});
    assert.deepEqual(keeping().keeper.ofWallet(WALLET), {});
  });

  test("is nothing where the stored value has another shape", () => {
    const { keeper } = keeping({
      pool: { read: 5, counts: [1] },
      wallets: [keptWallet(2, 4)],
    });
    assert.deepEqual(keeper.ofPool(), {});
    assert.deepEqual(keeper.ofWallet(WALLET), {});
  });

  test("is what a read that ended has kept since", () => {
    const { keeper } = keeping();
    keeper.allow();
    keeper.keep(keptView(keptPool(9), keptWallet(2, 6)));
    assert.deepEqual(keeper.ofPool(), { pool: keptPool(9) });
    assert.deepEqual(keeper.ofWallet(WALLET), { walletPast: keptWallet(2, 6) });
  });

  test("is nothing once the person deleted what was kept", () => {
    const { keeper } = keeping(STORED);
    keeper.forget();
    assert.deepEqual(keeper.ofPool(), {});
    assert.deepEqual(keeper.ofWallet(WALLET), {});
  });

  for (const [way, changes] of KEEPS_NOTHING) {
    test(`is nothing in a browser ${way}`, () => {
      const { keeper } = keeping(STORED, changes);
      assert.deepEqual(keeper.ofPool(), {});
      assert.deepEqual(keeper.ofWallet(WALLET), {});
    });
  }
});

describe("createPastKeeper: hand", () => {
  test("posts the wallet and its kept past, and gives the history the app answers with", async () => {
    const { keeper } = keeping(STORED);
    await pageServed(pageAnswering(TAKEN), async (sent) => {
      assert.deepEqual(await keeper.hand(WALLET, underWay()), HISTORY);
      assert.deepEqual(linesAndBodies(sent), [
        [
          "POST /api/kept/hand",
          { wallet: WALLET, walletPast: keptWallet(2, 4) },
        ],
      ]);
    });
  });

  test("sends the hand-over as a change from the app's own page, in JSON", async () => {
    const { keeper } = keeping(STORED);
    await pageServed(pageAnswering(TAKEN), async (sent) => {
      await keeper.hand(WALLET, underWay());
      assert.equal(sent[0]?.headers.get("x-gofurs"), "1");
      assert.equal(sent[0]?.headers.get("content-type"), "application/json");
    });
  });

  test("sends along what the person set, as it stands at each hand-over", async () => {
    let own: OwnSettings = {};
    const { keeper } = keeping(undefined, {
      settings: { along: () => ({ own }) },
    });
    await pageServed(pageAnswering(TAKEN), async (sent) => {
      await keeper.hand(WALLET, underWay());
      own = { historyProviders: [{ name: "A provider" }] };
      await keeper.hand(WALLET, underWay());
      assert.deepEqual(linesAndBodies(sent), [
        ["POST /api/kept/hand", { wallet: WALLET, own: {} }],
        ["POST /api/kept/hand", { wallet: WALLET, own }],
      ]);
    });
  });

  test("names the wallet alone when nothing is kept of it: the app answers with what it holds", async () => {
    const stranger = dummyAddress(9);
    await pageServed(pageAnswering(TAKEN), async (sent) => {
      await keeping(STORED).keeper.hand(stranger, underWay());
      const { keeper } = keeping();
      assert.deepEqual(await keeper.hand(WALLET, underWay()), HISTORY);
      assert.deepEqual(linesAndBodies(sent), [
        ["POST /api/kept/hand", { wallet: stranger }],
        ["POST /api/kept/hand", { wallet: WALLET }],
      ]);
    });
  });

  test("gives null when the app holds nothing of the wallet's past", async () => {
    const { keeper } = keeping(STORED);
    await pageServed(pageAnswering(NOTHING_HELD), async () => {
      assert.equal(await keeper.hand(WALLET, underWay()), null);
    });
  });

  test("gives null, and throws nothing, when the app cannot be reached", async () => {
    const { keeper } = keeping(STORED);
    await pageServed(pageUnreachable(), async (sent) => {
      assert.equal(await keeper.hand(WALLET, underWay()), null);
      assert.equal(sent.length, 1);
    });
  });

  test("gives null when the app refuses what it was handed, or fails", async () => {
    const { keeper } = keeping(STORED);
    for (const status of [400, 500, 503]) {
      const app = pageAnswering({ error: "Not this time." }, status);
      await pageServed(app, async () => {
        const handed = await keeper.hand(WALLET, underWay());
        assert.equal(handed, null, `status ${status}`);
      });
    }
  });

  test("gives null when the app's answer cannot be read", async () => {
    const { keeper } = keeping(STORED);
    const app = (): Promise<Response> =>
      Promise.resolve(new Response("<html>not JSON</html>"));
    await pageServed(app, async () => {
      assert.equal(await keeper.hand(WALLET, underWay()), null);
    });
  });

  test("rejects when its signal ends the call while the app has not answered", async () => {
    const { keeper } = keeping(STORED);
    await pageServed(pageSilent(), async (sent) => {
      const ending = new AbortController();
      const handed = keeper.hand(WALLET, ending.signal);
      await settleAll();
      assert.equal(sent.length, 1);
      ending.abort();
      await assert.rejects(handed, isAbort);
    });
  });

  test("rejects when its signal had ended the call before it began", async () => {
    const { keeper } = keeping(STORED);
    await pageServed(pageSilent(), async () => {
      const ending = new AbortController();
      ending.abort();
      await assert.rejects(keeper.hand(WALLET, ending.signal), isAbort);
    });
  });

  test("writes nothing to the storage, whatever the app answers", async () => {
    const { keeper, browser } = keeping(STORED);
    keeper.allow();
    await pageServed(pageAnswering(TAKEN), async () => {
      await keeper.hand(WALLET, underWay());
    });
    assert.deepEqual(browser.writes, []);
    assert.deepEqual(browser.held(), STORED);
  });
});
