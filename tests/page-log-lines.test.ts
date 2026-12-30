/**
 * Tests of what the page's log says of the app's answers
 * (`app/staking/ui/log-lines.ts`): a read of the pool and the wallet,
 * the Stats figures, the pool's past, a wallet's past, a transaction, and
 * the providers of the chain's past. Each line is compared whole.
 *
 * What is described is made up (`helpers/page-views.ts`).
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  activityLine,
  historyLine,
  overviewLine,
  providersLine,
  statsLine,
  txLine,
} from "../app/staking/ui/log-lines.ts";
import type { HistoryProvidersView } from "../lib/rpc/history-providers.ts";
import type { TxSummary } from "../lib/staking/plan.ts";
import type { OverviewView } from "../lib/staking/service.ts";
import type { StatsView } from "../lib/staking/stats.ts";
import type { HistoryView, PoolPastView } from "../lib/staking/view-types.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import {
  pagePool,
  pageSpan,
  pageStake,
  pageTx,
  pageWallet,
} from "./helpers/page-views.ts";

/** The wallet of these tests. */
const WALLET = dummyAddress(2);

/** A moment, and how a line writes it. */
const MOMENT = Date.UTC(2026, 11, 26, 12);
const WRITTEN = "2026-12-26T12:00:00.000Z";

/**
 * Makes an answer with the pool and the wallet.
 *
 * @param changes - What a test sets itself.
 * @returns The answer, with no wallet and no price.
 */
function overview(changes: Partial<OverviewView> = {}): OverviewView {
  return {
    pool: pagePool({ slot: "387000001", staked: "1234500000" }),
    accounts: [],
    wallet: null,
    transaction: null,
    prices: {},
    ...changes,
  };
}

/** A new stake of 1,000 made-up tokens, for a year. */
const STAKE: TxSummary = {
  kind: "stake",
  nonce: 3,
  tokens: { symbol: "GOPHER", decimals: 6, amount: "1000000000" },
  stakeTokens: null,
  rewards: [],
  lockupSeconds: 365 * 86_400,
  unwraps: false,
};

/** The figures a line of the Stats section names. */
const FIGURES: Pick<StatsView, "slot" | "openStakes" | "stakers" | "holders"> =
  { slot: "387000001", openStakes: 226, stakers: 177, holders: 1403 };

describe("a read of the pool, in the page's log", () => {
  test("says the slot, what is staked, and how many prices are known", () => {
    const { token } = pagePool();
    const line = overviewLine(
      overview({
        prices: { [token.mint]: { usd: 4, at: MOMENT, source: "made up" } },
      }),
    );
    assert.equal(
      line,
      `[overview] slot= 387000001, pool staked= 1,234.5 ${token.symbol}, ` +
        "prices= 1, wallet= none connected",
    );
  });

  test("names the connected wallet, with its open stakes and its tokens", () => {
    const { symbol } = pagePool().token;
    const wallet = pageWallet({
      address: WALLET,
      stakes: [pageStake(), pageStake({ nonce: 1 })],
      staked: "500000000",
      tokens: { address: dummyAddress(3), exists: true, amount: "2500000" },
    });
    assert.equal(
      overviewLine(overview({ wallet })),
      `[overview] slot= 387000001, pool staked= 1,234.5 ${symbol}, ` +
        `prices= 0, wallet= ${WALLET}, open stakes= 2, staked= 500 ` +
        `${symbol}, liquid= 2.5 ${symbol}`,
    );
  });
});

describe("a read of the Stats figures, in the page's log", () => {
  test("says each count", () => {
    assert.equal(
      statsLine(FIGURES as StatsView),
      "[stats] slot= 387000001, open stakes= 226, stakers= 177, " +
        "holders= 1403",
    );
  });
});

describe("a read of the pool's past, in the page's log", () => {
  /** The pool's past, with two days that had a transaction. */
  const PAST: PoolPastView = {
    activity: {
      days: [
        { day: "2026-12-24", transactions: 3 },
        { day: "2026-12-26", transactions: 1 },
      ],
      from: "2026-12-01",
      to: "2026-12-26",
      complete: true,
      readAt: MOMENT,
    },
    openedAt: Date.UTC(2026, 11, 1),
    behind: null,
    keep: { pool: null, wallet: null },
  };

  test("says how many days had a transaction, whether it is whole, and when it was read", () => {
    assert.equal(
      activityLine(PAST),
      "[stats] the pool's past: days with a transaction= 2, whole= true, " +
        `read ${WRITTEN}`,
    );
  });

  test("says why nothing later could be read", () => {
    const behind = "No history provider answers just now.";
    assert.equal(
      activityLine({ ...PAST, behind }),
      `${activityLine(PAST)}, and no later: ${behind}`,
    );
  });
});

describe("a wallet's past, in the page's log", () => {
  test("says whose it is, how many stakes were found, and how many are open", () => {
    const view: HistoryView = {
      wallet: WALLET,
      chainTime: MOMENT,
      stakes: [pageSpan({ open: false }), pageSpan({ open: true, nonce: 1 })],
      complete: false,
      numbersRead: 5,
      readAt: MOMENT,
    };
    assert.equal(
      historyLine(view),
      `[history] wallet= ${WALLET}: stakes= 2, open= 1, stake numbers ` +
        `looked at= 5, whole= false, read ${WRITTEN}`,
    );
  });
});

describe("a transaction, in the page's log", () => {
  test("is named by what it does, its wallet and the app's id for it", () => {
    const view = pageTx(STAKE, { wallet: WALLET });
    assert.equal(
      txLine(view, "prepared", ", state= awaiting-signature"),
      "[tx] prepared: stake 4, 1,000 GOPHER for 365 days, wallet= " +
        `${WALLET}, id= tx-1, state= awaiting-signature`,
    );
  });

  test("is named by its signature too, once it has one", () => {
    const view = pageTx(STAKE, {
      wallet: WALLET,
      state: "landed",
      signature: "made-up-signature",
    });
    assert.equal(
      txLine(view, "landed"),
      `[tx] landed: stake 4, 1,000 GOPHER for 365 days, wallet= ${WALLET}, ` +
        "id= tx-1, signature= made-up-signature",
    );
  });

  test("never holds the transaction's bytes", () => {
    const view = pageTx(STAKE, { unsigned: "made-up-bytes" });
    assert.equal(txLine(view, "prepared").includes("made-up-bytes"), false);
  });
});

describe("the providers of the chain's past, in the page's log", () => {
  test("are named in the order they are asked, and nothing else is said of them", () => {
    const view = {
      providers: [
        { name: "one.example", keyPage: "https://one.example.invalid/keys" },
        { name: "Two" },
      ],
      holdRemainingMs: 0,
    } as unknown as HistoryProvidersView;
    assert.equal(
      providersLine(view),
      "[rpc] the chain's past is asked of, in order: one.example, Two",
    );
  });
});
