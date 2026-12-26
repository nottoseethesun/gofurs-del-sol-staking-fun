/**
 * Tests for the staking program's arithmetic, as the app repeats it
 * (`lib/staking/math.ts`): a stake's weight, its effective stake, the
 * staking tokens it mints and the rewards it may claim.
 *
 * The expected figures are worked out by hand from the program's
 * rules, as `docs/blockchain-contract-info.md` gives them: the weight
 * is a straight line between the pool's two weights, every division
 * drops its remainder, and a reward is shared by effective stake.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  SCALE,
  SCALE_SQUARED,
  U64_MAX,
  claimableOf,
  digitShift,
  effectiveStakeOf,
  fractionOf,
  lockupRecorded,
  rewardsPerStakeNow,
  stakeTokensOf,
  stakeWeight,
  type WeightRule,
} from "../lib/staking/math.ts";

/** Seconds in a day. */
const DAY = 86_400n;

/** The GOFURS pool's rule: a weight of 1 at 60 days, 2 at 1,095 days. */
const GOFURS_RULE: WeightRule = {
  baseWeight: 1_000_000_000n,
  maxWeight: 2_000_000_000n,
  minDuration: 60n * DAY,
  maxDuration: 1_095n * DAY,
};

/** Another pool's rule: 1.5 at 30 days, 4 at 130 days. */
const OTHER_RULE: WeightRule = {
  baseWeight: 1_500_000_000n,
  maxWeight: 4_000_000_000n,
  minDuration: 30n * DAY,
  maxDuration: 130n * DAY,
};

/** 10 whole tokens of six decimal places. */
const TEN_TOKENS = 10_000_000n;

/** 1,000 shares: 1,000 whole tokens at a weight of 1. */
const THOUSAND_SHARES = 1_000n * 1_000_000n * SCALE;

describe("the scales", () => {
  test("a weight of 1 is 10^9, and rewards are counted to 10^18", () => {
    assert.equal(SCALE, 10n ** 9n);
    assert.equal(SCALE_SQUARED, 10n ** 18n);
    assert.equal(U64_MAX, 18_446_744_073_709_551_615n);
  });
});

describe("a stake's weight", () => {
  test("the shortest lock-up weighs the base weight, the longest the top", () => {
    assert.equal(stakeWeight(GOFURS_RULE, 60n * DAY), 1_000_000_000n);
    assert.equal(stakeWeight(GOFURS_RULE, 1_095n * DAY), 2_000_000_000n);
    assert.equal(stakeWeight(OTHER_RULE, 30n * DAY), 1_500_000_000n);
    assert.equal(stakeWeight(OTHER_RULE, 130n * DAY), 4_000_000_000n);
  });

  test("between them the weight rises in a straight line, remainder dropped", () => {
    /*- The pool's span is 1,035 days. A lock-up's part of the span is
        kept to nine decimal places, and the rest is dropped:
           90 days: ⌊ 30 × 10^9 ÷ 1,035⌋ =  28,985,507
          180 days: ⌊120 × 10^9 ÷ 1,035⌋ = 115,942,028
          365 days: ⌊305 × 10^9 ÷ 1,035⌋ = 294,685,990
          730 days: ⌊670 × 10^9 ÷ 1,035⌋ = 647,342,995
        The top weight is 1 above the base, so each is added to 10^9.
        The document's table rounds them: 1.029, 1.116, 1.295, 1.647. */
    const rows: ReadonlyArray<readonly [bigint, bigint]> = [
      [90n, 1_028_985_507n],
      [180n, 1_115_942_028n],
      [365n, 1_294_685_990n],
      [730n, 1_647_342_995n],
    ];
    for (const [days, weight] of rows) {
      assert.equal(stakeWeight(GOFURS_RULE, days * DAY), weight);
    }
  });

  test("another pool's weights and lock-ups give another line", () => {
    /*- 80 days is half of the way from 30 to 130, and 55 a quarter.
        The weights are 2.5 apart: 1.5 + 1.25 and 1.5 + 0.625. */
    assert.equal(stakeWeight(OTHER_RULE, 80n * DAY), 2_750_000_000n);
    assert.equal(stakeWeight(OTHER_RULE, 55n * DAY), 2_125_000_000n);
  });

  test("the program's two divisions are kept, each dropping its remainder", () => {
    /*- A third of the way from 1 to 10 would be 4. The program first
        cuts the third to 0.333333333, then multiplies by 9:
          10^9 + ⌊333,333,333 × 9 × 10^9 ÷ 10^9⌋ = 3,999,999,997.
        Two thirds: 10^9 + 666,666,666 × 9 = 6,999,999,994. */
    const rule: WeightRule = {
      baseWeight: 1_000_000_000n,
      maxWeight: 10_000_000_000n,
      minDuration: 0n,
      maxDuration: 3n,
    };
    assert.equal(stakeWeight(rule, 1n), 3_999_999_997n);
    assert.equal(stakeWeight(rule, 2n), 6_999_999_994n);
    assert.equal(stakeWeight(rule, 3n), 10_000_000_000n);
  });

  test("a lock-up longer than the pool's longest weighs the top weight", () => {
    assert.equal(stakeWeight(GOFURS_RULE, 1_095n * DAY + 1n), 2_000_000_000n);
    assert.equal(stakeWeight(GOFURS_RULE, 5_000n * DAY), 2_000_000_000n);
  });

  test("a lock-up shorter than the pool's shortest is refused", () => {
    assert.throws(
      () => stakeWeight(GOFURS_RULE, 60n * DAY - 1n),
      (error: unknown) =>
        error instanceof RangeError &&
        error.message === "the lock-up is shorter than the pool's shortest",
    );
    assert.throws(() => stakeWeight(GOFURS_RULE, 0n), RangeError);
  });

  test("a pool with one lock-up only gives every stake the base weight", () => {
    const rule: WeightRule = {
      baseWeight: 1_250_000_000n,
      maxWeight: 3_000_000_000n,
      minDuration: 90n * DAY,
      maxDuration: 90n * DAY,
    };
    assert.equal(stakeWeight(rule, 90n * DAY), 1_250_000_000n);
    assert.equal(stakeWeight(rule, 400n * DAY), 1_250_000_000n);
  });

  test("a weight never falls below the base weight", () => {
    /*- One second past the shortest lock-up adds
        ⌊⌊10^9 ÷ 89,424,000⌋ × 10^9 ÷ 10^9⌋ = 11 to the base. */
    assert.equal(stakeWeight(GOFURS_RULE, 60n * DAY + 1n), 1_000_000_011n);
    const flat: WeightRule = { ...GOFURS_RULE, maxWeight: 1_000_000_000n };
    assert.equal(stakeWeight(flat, 500n * DAY), 1_000_000_000n);
  });
});

describe("the lock-up the program records", () => {
  test("a lock-up within the pool's range is recorded as asked", () => {
    assert.equal(lockupRecorded(GOFURS_RULE, 60n * DAY), 60n * DAY);
    assert.equal(lockupRecorded(GOFURS_RULE, 365n * DAY), 365n * DAY);
    assert.equal(lockupRecorded(GOFURS_RULE, 1_095n * DAY), 1_095n * DAY);
  });

  test("a lock-up longer than the pool's longest counts as the longest", () => {
    assert.equal(lockupRecorded(GOFURS_RULE, 1_095n * DAY + 1n), 1_095n * DAY);
    assert.equal(lockupRecorded(GOFURS_RULE, 9_999n * DAY), 1_095n * DAY);
    assert.equal(lockupRecorded(OTHER_RULE, 131n * DAY), 130n * DAY);
  });
});

describe("a stake's effective stake", () => {
  test("it is the tokens staked times the weight", () => {
    assert.equal(effectiveStakeOf(TEN_TOKENS, 1_000_000_000n), 10n ** 16n);
    /*- 10,000,000 × 1,294,685,990, the weight of 365 days. */
    assert.equal(
      effectiveStakeOf(TEN_TOKENS, 1_294_685_990n),
      12_946_859_900_000_000n,
    );
    assert.equal(effectiveStakeOf(0n, 2_000_000_000n), 0n);
  });

  test("10 tokens have the shares the document's table gives", () => {
    /*- Shares are the effective stake over 10^9, the fraction dropped:
        10 tokens times 1.028985507 are 10.28985507, shown as 10.289855. */
    const rows: ReadonlyArray<readonly [bigint, bigint]> = [
      [60n, 10_000_000n],
      [90n, 10_289_855n],
      [180n, 11_159_420n],
      [365n, 12_946_859n],
      [730n, 16_473_429n],
      [1_095n, 20_000_000n],
    ];
    for (const [days, shares] of rows) {
      const weight = stakeWeight(GOFURS_RULE, days * DAY);
      assert.equal(effectiveStakeOf(TEN_TOKENS, weight) / SCALE, shares);
    }
  });
});

describe("the staking tokens a stake mints", () => {
  test("no digit is dropped while the largest stake still fits 64 bits", () => {
    assert.equal(digitShift(1_000_000_000n), 0);
    assert.equal(digitShift(500_000_000n), 0);
  });

  test("a top weight above 1 drops a digit for each power of ten it needs", () => {
    /*- Every token staked at the top weight must fit 64 bits. A top
        weight of up to 10 needs one digit dropped, up to 100 two. */
    assert.equal(digitShift(1_000_000_001n), 1);
    assert.equal(digitShift(2_000_000_000n), 1);
    assert.equal(digitShift(10_000_000_000n), 1);
    assert.equal(digitShift(10_000_000_001n), 2);
    assert.equal(digitShift(100_000_000_000n), 2);
    assert.equal(digitShift(1_000_000_000_000n), 3);
  });

  test("10 tokens staked for 365 days mint 12.94685 staking tokens", () => {
    /*- 12,946,859,900,000,000 ÷ 10^9 is 12,946,859, the fraction
        dropped. The pool's top weight is 2, so one more digit goes. */
    assert.equal(
      stakeTokensOf(12_946_859_900_000_000n, 2_000_000_000n),
      1_294_685n,
    );
  });

  test("80 tokens at the top weight of 2 mint 160 staking tokens", () => {
    const effective = effectiveStakeOf(80_000_000n, 2_000_000_000n);
    assert.equal(stakeTokensOf(effective, 2_000_000_000n), 16_000_000n);
  });

  test("a pool whose top weight is 1 mints a staking token for each token", () => {
    const effective = effectiveStakeOf(123_456_789n, 1_000_000_000n);
    assert.equal(stakeTokensOf(effective, 1_000_000_000n), 123_456_789n);
  });

  test("the largest stake at the top weight still fits 64 bits", () => {
    const effective = effectiveStakeOf(U64_MAX, 2_000_000_000n);
    const minted = stakeTokensOf(effective, 2_000_000_000n);
    assert.equal(minted, (2n * U64_MAX) / 10n);
    assert.ok(minted <= U64_MAX);
  });
});

describe("a reward vault's rewards per effective stake", () => {
  test("what arrived since the last count is shared over every stake", () => {
    /*- The document's example: the stakes add up to 1,000 shares and
        50 SOL arrive. 50 × 10^9 lamports × 10^18 ÷ 10^18 effective
        stake is 50 × 10^9: 0.05 SOL for a share of 10^15. */
    assert.equal(
      rewardsPerStakeNow(
        { rewardsPerEffectiveStake: 0n, lastAmount: 0n },
        50_000_000_000n,
        THOUSAND_SHARES,
      ),
      50_000_000_000n,
    );
  });

  test("the rise is added to what the pool had counted", () => {
    /*- The vault held 20 SOL at the last count and holds 70 now. */
    assert.equal(
      rewardsPerStakeNow(
        { rewardsPerEffectiveStake: 7n, lastAmount: 20_000_000_000n },
        70_000_000_000n,
        THOUSAND_SHARES,
      ),
      50_000_000_007n,
    );
  });

  test("the division drops its remainder", () => {
    const counted = { rewardsPerEffectiveStake: 100n, lastAmount: 0n };
    /*- ⌊10 × 10^18 ÷ (3 × 10^18)⌋ = 3, and ⌊1 × 10^18 ÷ (3 × 10^18)⌋ = 0. */
    assert.equal(rewardsPerStakeNow(counted, 10n, 3n * SCALE_SQUARED), 103n);
    assert.equal(rewardsPerStakeNow(counted, 1n, 3n * SCALE_SQUARED), 100n);
  });

  test("a vault that holds no more than was counted adds nothing", () => {
    const counted = { rewardsPerEffectiveStake: 42n, lastAmount: 5_000n };
    assert.equal(rewardsPerStakeNow(counted, 5_000n, THOUSAND_SHARES), 42n);
    assert.equal(rewardsPerStakeNow(counted, 4_999n, THOUSAND_SHARES), 42n);
    assert.equal(rewardsPerStakeNow(counted, 0n, THOUSAND_SHARES), 42n);
  });

  test("a pool with no stake counts nothing, whatever its vault holds", () => {
    const counted = { rewardsPerEffectiveStake: 42n, lastAmount: 0n };
    assert.equal(rewardsPerStakeNow(counted, 9_000_000_000n, 0n), 42n);
  });
});

describe("what a stake may claim", () => {
  test("it is the count's rise since the receipt, times its effective stake", () => {
    /*- The document's example: a stake of 12.946859 shares, after 0.05
        SOL a share: 50 × 10^9 × 12,946,859,900,000,000 ÷ 10^18 lamports,
        which is 0.647342995 SOL. */
    assert.equal(
      claimableOf(50_000_000_000n, 0n, 12_946_859_900_000_000n),
      647_342_995n,
    );
  });

  test("only the rise since the receipt's own count is paid", () => {
    /*- A receipt that recorded 30 × 10^9 claims the other 20 × 10^9:
        20 × 10^9 × 10^15 ÷ 10^18 = 20,000,000 for one share. */
    assert.equal(
      claimableOf(50_000_000_000n, 30_000_000_000n, 10n ** 15n),
      20_000_000n,
    );
  });

  test("a stake made after a reward arrived claims none of it", () => {
    assert.equal(claimableOf(50_000_000_000n, 50_000_000_000n, 10n ** 17n), 0n);
    assert.equal(claimableOf(49_999_999_999n, 50_000_000_000n, 10n ** 17n), 0n);
  });

  test("a part of the reward's smallest unit is dropped", () => {
    /*- 3 × 5 × 10^17 ÷ 10^18 is 1.5, paid as 1. */
    assert.equal(claimableOf(3n, 0n, 5n * 10n ** 17n), 1n);
    assert.equal(claimableOf(1n, 0n, SCALE_SQUARED - 1n), 0n);
    assert.equal(claimableOf(1n, 0n, SCALE_SQUARED), 1n);
  });

  test("a stake with no effective stake claims nothing", () => {
    assert.equal(claimableOf(50_000_000_000n, 0n, 0n), 0n);
  });

  test("all stakes together never claim more than arrived", () => {
    /*- Three stakes of 1, 2 and 4 shares share 100 units. The count
        rises by ⌊100 × 10^18 ÷ (7 × 10^15)⌋ = 14,285. The stakes claim
        14, 28 and 57: 99 in all, and one unit stays in the vault. */
    const stakes = [1n, 2n, 4n].map((shares) => shares * 10n ** 15n);
    const total = stakes.reduce((sum, stake) => sum + stake, 0n);
    const now = rewardsPerStakeNow(
      { rewardsPerEffectiveStake: 0n, lastAmount: 0n },
      100n,
      total,
    );
    assert.equal(now, 14_285n);
    const claims = stakes.map((stake) => claimableOf(now, 0n, stake));
    assert.deepEqual(claims, [14n, 28n, 57n]);
  });
});

describe("a fraction as a plain number", () => {
  test("a part of a whole is the part over the whole", () => {
    assert.equal(fractionOf(1n, 4n), 0.25);
    assert.equal(fractionOf(3n, 2n), 1.5);
    assert.equal(fractionOf(7n, 7n), 1);
  });

  test("it is cut after twelve decimal places, not rounded", () => {
    assert.equal(fractionOf(1n, 3n), 0.333333333333);
    assert.equal(fractionOf(2n, 3n), 0.666666666666);
  });

  test("numbers too large for a plain number keep their leading digits", () => {
    assert.equal(fractionOf(2n ** 100n, 2n ** 102n), 0.25);
    assert.equal(fractionOf(3n * 10n ** 40n, 8n * 10n ** 40n), 0.375);
  });

  test("nothing of a whole, and any part of nothing, is 0", () => {
    assert.equal(fractionOf(0n, 5n), 0);
    assert.equal(fractionOf(5n, 0n), 0);
    assert.equal(fractionOf(-1n, 5n), 0);
    assert.equal(fractionOf(5n, -1n), 0);
  });
});
