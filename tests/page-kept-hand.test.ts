/**
 * Tests of what the page hands back to the app of the chain's past
 * that its browser kept (`hand` of `createPastKeeper`,
 * `app/staking/ui/kept-past.ts`).
 *
 * Before the page asks for the Stats figures, for a wallet's stakes
 * over time or for a calendar file, it hands the app what it kept: the
 * pool's past, and the connected wallet's. The app answers with the
 * wallet's stakes over time as it holds them, with no read of the
 * wallet's past. The app checks what it is handed: the page passes it
 * on as it stands. A hand-over that fails is no trouble: the past is
 * then read from the network, so the call gives `null`. It rejects
 * only when the page itself ended it.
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

describe("createPastKeeper: hand", () => {
  test("posts the pool's kept past, the wallet and the wallet's kept past, and gives the history the app answers with", async () => {
    const { keeper } = keeping(STORED);
    await pageServed(pageAnswering(TAKEN), async (sent) => {
      assert.deepEqual(await keeper.hand(WALLET), HISTORY);
      assert.deepEqual(linesAndBodies(sent), [
        [
          "POST /api/kept/hand",
          { pool: keptPool(5), wallet: WALLET, walletPast: keptWallet(2, 4) },
        ],
      ]);
    });
  });

  test("sends the hand-over as a change from the app's own page, in JSON", async () => {
    const { keeper } = keeping(STORED);
    await pageServed(pageAnswering(TAKEN), async (sent) => {
      await keeper.hand(WALLET);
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
      await keeper.hand(WALLET);
      own = { historyProviders: [{ name: "A provider" }] };
      await keeper.hand(WALLET);
      assert.deepEqual(linesAndBodies(sent), [
        ["POST /api/kept/hand", { wallet: WALLET, own: {} }],
        ["POST /api/kept/hand", { wallet: WALLET, own }],
      ]);
    });
  });

  test("hands the pool's kept past alone when no wallet is connected", async () => {
    const { keeper } = keeping(STORED);
    await pageServed(pageAnswering(NOTHING_HELD), async (sent) => {
      assert.equal(await keeper.hand(null), null);
      assert.deepEqual(linesAndBodies(sent), [
        ["POST /api/kept/hand", { pool: keptPool(5) }],
      ]);
    });
  });

  test("hands the pool's kept past and names the wallet when nothing is kept of that wallet", async () => {
    const { keeper } = keeping(STORED);
    const stranger = dummyAddress(9);
    await pageServed(pageAnswering(NOTHING_HELD), async (sent) => {
      assert.equal(await keeper.hand(stranger), null);
      assert.deepEqual(linesAndBodies(sent), [
        ["POST /api/kept/hand", { pool: keptPool(5), wallet: stranger }],
      ]);
    });
  });

  test("hands a wallet's kept past where no pool's past is kept", async () => {
    const { keeper } = keeping({ pool: null, wallets: [keptWallet(2, 4)] });
    await pageServed(pageAnswering(TAKEN), async (sent) => {
      assert.deepEqual(await keeper.hand(WALLET), HISTORY);
      assert.deepEqual(linesAndBodies(sent), [
        [
          "POST /api/kept/hand",
          { wallet: WALLET, walletPast: keptWallet(2, 4) },
        ],
      ]);
    });
  });

  test("names the wallet alone when nothing is kept: the app answers with what it holds", async () => {
    const { keeper } = keeping();
    await pageServed(pageAnswering(TAKEN), async (sent) => {
      assert.deepEqual(await keeper.hand(WALLET), HISTORY);
      assert.deepEqual(linesAndBodies(sent), [
        ["POST /api/kept/hand", { wallet: WALLET }],
      ]);
    });
  });

  test("posts nothing when nothing is kept and no wallet is connected", async () => {
    const { keeper } = keeping();
    await pageServed(pageAnswering(TAKEN), async (sent) => {
      assert.equal(await keeper.hand(null), null);
      assert.deepEqual(sent, []);
    });
  });

  test("takes a stored value of another shape for nothing kept, and hands none of it", async () => {
    const { keeper } = keeping({
      pool: { read: 5, counts: [1] },
      wallets: [keptWallet(2, 4)],
    });
    await pageServed(pageAnswering(NOTHING_HELD), async (sent) => {
      assert.equal(await keeper.hand(null), null);
      assert.deepEqual(sent, []);
      await keeper.hand(WALLET);
      assert.deepEqual(linesAndBodies(sent), [
        ["POST /api/kept/hand", { wallet: WALLET }],
      ]);
    });
  });

  test("gives null when the app holds nothing of the wallet's past", async () => {
    const { keeper } = keeping(STORED);
    await pageServed(pageAnswering(NOTHING_HELD), async () => {
      assert.equal(await keeper.hand(WALLET), null);
    });
  });

  test("gives null, and throws nothing, when the app cannot be reached", async () => {
    const { keeper } = keeping(STORED);
    await pageServed(pageUnreachable(), async (sent) => {
      assert.equal(await keeper.hand(WALLET), null);
      assert.equal(await keeper.hand(null), null);
      assert.equal(sent.length, 2);
    });
  });

  test("gives null when the app refuses what it was handed, or fails", async () => {
    const { keeper } = keeping(STORED);
    for (const status of [400, 500, 503]) {
      const app = pageAnswering({ error: "Not this time." }, status);
      await pageServed(app, async () => {
        assert.equal(await keeper.hand(WALLET), null, `status ${status}`);
      });
    }
  });

  test("gives null when the app's answer cannot be read", async () => {
    const { keeper } = keeping(STORED);
    const app = (): Promise<Response> =>
      Promise.resolve(new Response("<html>not JSON</html>"));
    await pageServed(app, async () => {
      assert.equal(await keeper.hand(WALLET), null);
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
      await assert.rejects(keeper.hand(null, ending.signal), isAbort);
    });
  });

  test("writes nothing to the storage, whatever the app answers", async () => {
    const { keeper, browser } = keeping(STORED);
    await pageServed(pageAnswering(TAKEN), async () => {
      await keeper.hand(WALLET);
      await keeper.hand(null);
    });
    assert.deepEqual(browser.writes, []);
    assert.deepEqual(browser.held(), STORED);
  });

  test("hands what a read that ended has kept since", async () => {
    const { keeper } = keeping();
    keeper.allow();
    const kept = keptView(keptPool(9), keptWallet(2, 6));
    await pageServed(pageAnswering(kept), async () => {
      keeper.keep(WALLET, 6);
      await settleAll();
    });
    await pageServed(pageAnswering(TAKEN), async (sent) => {
      await keeper.hand(WALLET);
      assert.deepEqual(linesAndBodies(sent), [
        [
          "POST /api/kept/hand",
          { pool: keptPool(9), wallet: WALLET, walletPast: keptWallet(2, 6) },
        ],
      ]);
    });
  });

  test("hands nothing once the person deleted what was kept", async () => {
    const { keeper } = keeping(STORED);
    keeper.forget();
    await pageServed(pageAnswering(NOTHING_HELD), async (sent) => {
      assert.equal(await keeper.hand(null), null);
      assert.deepEqual(sent, []);
      await keeper.hand(WALLET);
      assert.deepEqual(linesAndBodies(sent), [
        ["POST /api/kept/hand", { wallet: WALLET }],
      ]);
    });
  });
});

describe("createPastKeeper: hand, in a browser that keeps nothing", () => {
  /** Each way a browser keeps nothing. */
  const WAYS: ReadonlyArray<readonly [string, KeepingChanges]> = [
    ["with no storage for the page", { available: false }],
    ["with no character allowed", { limits: { wallets: 5, characters: 0 } }],
  ];

  for (const [way, changes] of WAYS) {
    test(`hands nothing ${way}`, async () => {
      const { keeper } = keeping(STORED, changes);
      await pageServed(pageAnswering(TAKEN), async (sent) => {
        assert.equal(await keeper.hand(null), null);
        assert.deepEqual(sent, []);
        assert.deepEqual(await keeper.hand(WALLET), HISTORY);
        assert.deepEqual(linesAndBodies(sent), [
          ["POST /api/kept/hand", { wallet: WALLET }],
        ]);
      });
    });
  }
});
