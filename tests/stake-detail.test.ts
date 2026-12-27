/**
 * Tests for one stake in full, as text
 * (`detailOf` of `app/staking/ui/stake-detail.ts`): what was staked
 * and for how long, its weight and its shares, its dates, its
 * transactions, and what it earned in each of the pool's reward
 * tokens. A value the page does not have is written as `---`.
 *
 * Each amount has its value in US dollars, at today's prices whatever
 * the stake's days are. In these tests a GOFURS is worth 2 dollars,
 * and a SOL 100.
 *
 * The panel that puts this text in the page needs a page, and is not
 * tested here.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { Piece } from "../app/staking/ui/marks.ts";
import { detailOf, type StakeDetail } from "../app/staking/ui/stake-detail.ts";
import { drawnStakes } from "../app/staking/ui/stake-facts.ts";
import type { Prices } from "../app/staking/ui/usd.ts";
import type { PoolView, StakeSpanView } from "../lib/staking/view-types.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import {
  DAY_SECONDS,
  PRICE_SOURCE,
  STAKED_TEXT,
  assertBothZones,
  cents,
  gofurs,
  poolOf,
  pricesToday,
  sol,
  stakeOf,
} from "./helpers/timeline-stakes.ts";
import { lostStake } from "./helpers/timeline-wallet.ts";

/** The chain's clock: 2026-12-25 12:00 UTC. */
const NOW = Date.UTC(2026, 11, 25, 12);

/** The pool: it pays the staked token, and SOL. */
const POOL = poolOf([gofurs(), sol()]);

/**
 * A stake made 2024-11-25 15:42 UTC and unstaked 2025-03-05 09:30
 * UTC, with every fact known.
 */
const PAST = stakeOf(0, Date.UTC(2024, 10, 25, 15, 42), {
  receipt: dummyAddress(7),
  open: false,
  endedAt: Date.UTC(2025, 2, 5, 9, 30),
  weight: 1.29,
  shares: "2580000",
  paid: ["250000", "3000000"],
  claims: 2,
  depositSignature: "made-up-deposit",
  withdrawSignature: "made-up-withdraw",
});

/** A stake made 2026-12-10 20:15 UTC, locked until 2027-01-09. */
const LOCKED = stakeOf(2, Date.UTC(2026, 11, 10, 20, 15), {
  claimable: ["4123", "420"],
});

/**
 * Takes a value that the page writes as it is.
 *
 * @param piece - The value.
 * @returns Its text.
 */
function asText(piece: Piece): string {
  assert.ok(typeof piece === "string");
  return piece;
}

/**
 * Writes a stake in full.
 *
 * @param stake - The stake.
 * @param pool - The pool.
 * @param prices - Today's prices.
 * @returns The stake's facts, as text.
 */
function detail(
  stake: StakeSpanView,
  pool: PoolView = POOL,
  prices: Prices = pricesToday(),
): StakeDetail {
  const drawn = drawnStakes(pool, [stake], NOW, prices);
  const [facts] = drawn.stakes;
  assert.ok(facts !== undefined);
  return detailOf(facts, drawn, STAKED_TEXT);
}

describe("detailOf, of a stake whose every fact is known", () => {
  const shown = detail(PAST);

  test("the panel is headed with the stake's name and its state", () => {
    assert.equal(shown.title, "Stake 1, Staked 2024-11-25");
    assert.equal(shown.state, "unstaked");
  });

  test("the amount staked is given with its token, for the page to mark", () => {
    assert.deepEqual(shown.amount, { amount: "2000000", token: gofurs() });
  });

  test("the lock-up is written in days, the weight as a factor, and the shares with the token's decimal places", () => {
    assert.equal(shown.lockup, "30 days");
    assert.equal(shown.weight, "×1.29");
    assert.equal(shown.shares, "2.58 shares");
  });

  test("every time is written in UTC and in local time", () => {
    assertBothZones(shown.deposited, "2024-11-25 15:42 UTC");
    assertBothZones(asText(shown.unlocks), "2024-12-25 15:42 UTC");
    assertBothZones(shown.ended, "2025-03-05 09:30 UTC");
  });

  test("the end of a lock-up that is over is called the day it unlocked", () => {
    assert.equal(shown.unlocksLabel, "Unlocked On");
  });

  test("the receipt and the transactions are given as they are, for the page to link", () => {
    assert.equal(shown.receipt, dummyAddress(7));
    assert.equal(shown.deposit, "made-up-deposit");
    assert.equal(shown.withdraw, "made-up-withdraw");
    assert.equal(shown.claims, "2");
  });

  test("each reward token has what was paid, what may be claimed now, and the two together", () => {
    assert.deepEqual(shown.rewards, [
      {
        heading: "Rewards in $gofurs",
        paid: { amount: "250000", token: gofurs() },
        claimable: { amount: "0", token: gofurs() },
        earned: { amount: "250000", token: gofurs() },
      },
      {
        heading: "Rewards in $sol",
        paid: { amount: "3000000", token: sol() },
        claimable: { amount: "0", token: sol() },
        earned: { amount: "3000000", token: sol() },
      },
    ]);
    assert.equal(shown.paidKnown, true);
  });
});

describe("detailOf, of an open stake", () => {
  test("a locked stake says when it unlocks, and that it is not unstaked", () => {
    const shown = detail(LOCKED);
    assert.equal(shown.title, "Stake 3, Staked 2026-12-10");
    assert.equal(shown.state, "locked");
    assert.equal(shown.unlocksLabel, "Unlocks On");
    /*- A time still to come, for the page to write with its day. */
    assert.deepEqual(shown.unlocks, { ahead: Date.UTC(2027, 0, 9, 20, 15) });
    assert.equal(shown.ended, "Not Unstaked");
    assert.equal(shown.withdraw, null);
    assert.equal(shown.noWithdraw, "Not Unstaked");
  });

  test("an open stake whose lock-up is over says when it unlocked", () => {
    const shown = detail(stakeOf(1, Date.UTC(2026, 5, 1, 8)));
    assert.equal(shown.state, "unlocked");
    assert.equal(shown.unlocksLabel, "Unlocked On");
    assertBothZones(asText(shown.unlocks), "2026-07-01 08:00 UTC");
    assert.equal(shown.ended, "Not Unstaked");
    assert.equal(shown.noWithdraw, "Not Unstaked");
  });

  test("what it was paid and what it may claim now are added in each token", () => {
    const stake = stakeOf(1, Date.UTC(2026, 5, 1, 8), {
      paid: ["100000", "9007199254740993"],
      claimable: ["60000", "2"],
    });
    assert.deepEqual(
      detail(stake).rewards.map((reward) => reward.earned),
      [
        { amount: "160000", token: gofurs() },
        { amount: "9007199254740995", token: sol() },
      ],
    );
  });
});

describe("detailOf, of what the page does not have", () => {
  test("a weight, shares and a count of claims that are not known are missing values", () => {
    const shown = detail(
      stakeOf(0, NOW, { weight: null, shares: null, claims: null }),
    );
    assert.equal(shown.weight, "---");
    assert.equal(shown.shares, "---");
    assert.equal(shown.claims, "---");
  });

  test("an unstaked stake with no unstake found has missing values for its time, its transaction and what it was paid", () => {
    const shown = detail(lostStake());
    assert.equal(shown.state, "unstaked");
    assert.equal(shown.ended, "---");
    assert.equal(shown.withdraw, null);
    assert.equal(shown.noWithdraw, "---");
    assert.equal(shown.deposit, null);
    assert.equal(shown.claims, "---");
    assert.equal(shown.paidKnown, false);
    assert.deepEqual(
      shown.rewards.map(({ paid, earned }) => [paid, earned]),
      [
        [null, null],
        [null, null],
      ],
    );
  });

  test("while a stake's past is not read, what it was paid and what it earned are not known", () => {
    const shown = detail(
      stakeOf(0, NOW, { paid: null, claimable: ["60000", "100000"] }),
    );
    assert.equal(shown.paidKnown, false);
    assert.deepEqual(shown.rewards, [
      {
        heading: "Rewards in $gofurs",
        paid: null,
        claimable: { amount: "60000", token: gofurs() },
        earned: null,
      },
      {
        heading: "Rewards in $sol",
        paid: null,
        claimable: { amount: "100000", token: sol() },
        earned: null,
      },
    ]);
  });

  test("an amount the stake does not list for a reward vault is not known", () => {
    const shown = detail(stakeOf(0, NOW, { paid: ["250000"], claimable: [] }));
    assert.equal(shown.paidKnown, true);
    assert.deepEqual(shown.rewards, [
      {
        heading: "Rewards in $gofurs",
        paid: { amount: "250000", token: gofurs() },
        claimable: null,
        earned: null,
      },
      {
        heading: "Rewards in $sol",
        paid: null,
        claimable: null,
        earned: null,
      },
    ]);
  });
});

describe("detailOf, of what the amounts are worth", () => {
  /** What stands before the prices the values use. */
  const LEAD =
    "Values in US dollars use today's prices, whatever the stake's dates: ";

  test("a stake of the past is valued at today's prices, each amount on its own", () => {
    /*- 2 tokens; 0.25 paid and nothing to claim; 0.003 SOL paid and
        nothing to claim. */
    const { worth } = detail(PAST);
    assert.equal(worth.amount, "≈ $4.00");
    assert.deepEqual(worth.rewards, [
      { paid: "≈ $0.50", claimable: "≈ $0.00", earned: "≈ $0.50" },
      { paid: "≈ $0.30", claimable: "≈ $0.00", earned: "≈ $0.30" },
    ]);
  });

  test("so are an open stake, and one with days still to come", () => {
    const open = stakeOf(1, Date.UTC(2026, 5, 1, 8), {
      amount: "3500000",
      paid: ["100000", "0"],
      claimable: ["60000", "5000000"],
    });
    const { worth } = detail(open);
    assert.equal(worth.amount, "≈ $7.00");
    assert.deepEqual(worth.rewards, [
      { paid: "≈ $0.20", claimable: "≈ $0.12", earned: "≈ $0.32" },
      { paid: "≈ $0.00", claimable: "≈ $0.50", earned: "≈ $0.50" },
    ]);
    const locked = detail(LOCKED).worth;
    assert.equal(locked.amount, "≈ $4.00");
    assert.equal(locked.rewards[0]?.earned, "≈ <$0.01");
  });

  test("the panel names each price it uses, and when they are from", () => {
    const { prices } = detail(PAST).worth;
    const read =
      `1 GOFURS ≈ $2.00 (${PRICE_SOURCE})\u00a0· 1 SOL ≈ $100.00 ` +
      `(${PRICE_SOURCE})\u00a0· prices from `;
    assert.ok(prices.startsWith(`${LEAD}${read}`), prices);
    assert.ok(prices.endsWith("."), prices);
    assertBothZones(
      prices.slice(LEAD.length + read.length, -1),
      "2026-12-25 11:00 UTC",
    );
  });

  test("an amount that is not known has no value", () => {
    const { worth } = detail(
      stakeOf(0, NOW, { paid: null, claimable: ["60000", "5000000"] }),
    );
    assert.deepEqual(worth.rewards, [
      { paid: "---", claimable: "≈ $0.12", earned: "---" },
      { paid: "---", claimable: "≈ $0.50", earned: "---" },
    ]);
  });

  test("a token with no price has no value, and the panel says which", () => {
    const pool = poolOf([cents()]);
    const { worth } = detail(
      stakeOf(0, NOW, { paid: ["700"], claimable: ["0"] }),
      pool,
    );
    assert.equal(worth.amount, "≈ $4.00");
    /*- Nothing at all is worth nothing, whatever its price is. */
    assert.deepEqual(worth.rewards, [
      { paid: "---", claimable: "≈ $0.00", earned: "---" },
    ]);
    assert.match(worth.prices, /· no price for CENT\u00a0·/);
  });

  test("with no price read, the panel says so in place of the prices", () => {
    const { worth } = detail(PAST, POOL, {});
    assert.equal(worth.amount, "---");
    assert.equal(
      worth.prices,
      "No price has been read yet, so no value in US dollars is shown. " +
        "Staking works the same without it.",
    );
  });
});

describe("detailOf, of other pools and figures", () => {
  test("the rewards follow the pool's order of vaults, and a pool with none has none", () => {
    const stake = stakeOf(0, NOW, {
      paid: ["3000000", "250000"],
      claimable: ["100000", "60000"],
    });
    const turned = detail(stake, poolOf([sol(), gofurs()]));
    assert.deepEqual(
      turned.rewards.map((reward) => [reward.heading, reward.earned?.amount]),
      [
        ["Rewards in $sol", "3100000"],
        ["Rewards in $gofurs", "310000"],
      ],
    );
    assert.deepEqual(detail(stake, poolOf([])).rewards, []);
  });

  test("the staked token's rewards are headed with the name the page gives the token", () => {
    const drawn = drawnStakes(POOL, [LOCKED], NOW, pricesToday());
    const [facts] = drawn.stakes;
    assert.ok(facts !== undefined);
    const shown = detailOf(facts, drawn, "the staked token");
    assert.deepEqual(
      shown.rewards.map((reward) => reward.heading),
      ["Rewards in the staked token", "Rewards in $sol"],
    );
  });

  test("one day of lock-up is a day, and a long one has its thousands grouped", () => {
    assert.equal(
      detail(stakeOf(0, NOW, { lockupSeconds: DAY_SECONDS })).lockup,
      "1 day",
    );
    assert.equal(
      detail(stakeOf(0, NOW, { lockupSeconds: 1095 * DAY_SECONDS })).lockup,
      "1,095 days",
    );
  });

  test("shares keep every decimal place, and large figures have their thousands grouped", () => {
    const shown = detail(
      stakeOf(0, NOW, { shares: "1234567890123", claims: 1204, weight: 2 }),
    );
    assert.equal(shown.shares, "1,234,567.890123 shares");
    assert.equal(shown.claims, "1,204");
    assert.equal(shown.weight, "×2");
  });
});
