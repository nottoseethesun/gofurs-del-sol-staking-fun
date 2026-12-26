/**
 * Tests for one stake in full, as text
 * (`detailOf` of `app/staking/ui/stake-detail.ts`): what was staked
 * and for how long, its weight and its shares, its dates, its
 * transactions, and what it earned in each of the pool's reward
 * tokens. A value the page does not have is written as `---`.
 *
 * The panel that puts this text in the page needs a page, and is not
 * tested here.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { detailOf, type StakeDetail } from "../app/staking/ui/stake-detail.ts";
import { drawnStakes } from "../app/staking/ui/stake-facts.ts";
import type { PoolView, StakeSpanView } from "../lib/staking/view-types.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import {
  DAY_SECONDS,
  STAKED_TEXT,
  assertBothZones,
  gofurs,
  poolOf,
  sol,
  stakeOf,
} from "./helpers/timeline-stakes.ts";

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
 * Writes a stake in full.
 *
 * @param stake - The stake.
 * @param pool - The pool.
 * @returns The stake's facts, as text.
 */
function detail(stake: StakeSpanView, pool: PoolView = POOL): StakeDetail {
  const [facts] = drawnStakes(pool, [stake], NOW).stakes;
  assert.ok(facts !== undefined);
  return detailOf(facts, pool, STAKED_TEXT);
}

describe("detailOf, of a stake whose every fact is known", () => {
  const shown = detail(PAST);

  test("the panel is headed with the stake's name and its state", () => {
    assert.equal(shown.title, "Stake 1, staked 2024-11-25");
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
    assertBothZones(shown.unlocks, "2024-12-25 15:42 UTC");
    assertBothZones(shown.ended, "2025-03-05 09:30 UTC");
  });

  test("the end of a lock-up that is over is called the day it unlocked", () => {
    assert.equal(shown.unlocksLabel, "Unlocked on");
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
        heading: "Rewards in SOL",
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
    assert.equal(shown.title, "Stake 3, staked 2026-12-10");
    assert.equal(shown.state, "locked");
    assert.equal(shown.unlocksLabel, "Unlocks on");
    assertBothZones(shown.unlocks, "2027-01-09 20:15 UTC");
    assert.equal(shown.ended, "Not unstaked");
    assert.equal(shown.withdraw, null);
    assert.equal(shown.noWithdraw, "Not unstaked");
  });

  test("an open stake whose lock-up is over says when it unlocked", () => {
    const shown = detail(stakeOf(1, Date.UTC(2026, 5, 1, 8)));
    assert.equal(shown.state, "unlocked");
    assert.equal(shown.unlocksLabel, "Unlocked on");
    assertBothZones(shown.unlocks, "2026-07-01 08:00 UTC");
    assert.equal(shown.ended, "Not unstaked");
    assert.equal(shown.noWithdraw, "Not unstaked");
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

  test("an unstaked stake with no unstake found has missing values for its time and its transaction", () => {
    const shown = detail(
      stakeOf(0, Date.UTC(2025, 0, 10, 8, 30), { open: false, endedAt: null }),
    );
    assert.equal(shown.state, "unstaked");
    assert.equal(shown.ended, "---");
    assert.equal(shown.withdraw, null);
    assert.equal(shown.noWithdraw, "---");
    assert.equal(shown.deposit, null);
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
        heading: "Rewards in SOL",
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
        heading: "Rewards in SOL",
        paid: null,
        claimable: null,
        earned: null,
      },
    ]);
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
        ["Rewards in SOL", "3100000"],
        ["Rewards in $gofurs", "310000"],
      ],
    );
    assert.deepEqual(detail(stake, poolOf([])).rewards, []);
  });

  test("the staked token's rewards are headed with the name the page gives the token", () => {
    const [facts] = drawnStakes(POOL, [LOCKED], NOW).stakes;
    assert.ok(facts !== undefined);
    const shown = detailOf(facts, POOL, "the staked token");
    assert.deepEqual(
      shown.rewards.map((reward) => reward.heading),
      ["Rewards in the staked token", "Rewards in SOL"],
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
