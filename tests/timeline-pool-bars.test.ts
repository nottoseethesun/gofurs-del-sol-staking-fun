/**
 * Tests for what the pool's timeline draws
 * (`app/staking/ui/pool-timeline.ts`): the stretches of time with
 * their sums, the bars, the stepped line of the other reward token,
 * and what the axes show.
 *
 * The rule: a stake that is open today counts from the moment it was
 * made to the end of its lock-up, or to today when that is later,
 * since it is still staked. Time is cut wherever a stake starts or
 * stops counting, and at today. Each stretch between two cuts is one
 * bar: the tokens of the stakes that count in it, with what those
 * stakes may claim now on top. The bars from today on are days still
 * to come.
 *
 * The made-up stakes are those of `helpers/timeline-pool.ts`: 2 tokens
 * whose lock-up is over, and 3 and 5 tokens that are still locked.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  barsOf,
  frameOf,
  stepsOf,
  type Shown,
} from "../app/staking/ui/pool-timeline.ts";
import type { Frame } from "../app/staking/ui/timeline-chart.ts";
import {
  FIRST_MADE,
  POOL_NOW,
  SECOND_MADE,
  SECOND_UNLOCKS,
  THIRD_MADE,
  THIRD_UNLOCKS,
  firstSpan,
  openSpans,
  poolAt,
  shownFor,
  thirdSpan,
} from "./helpers/timeline-pool.ts";
import {
  DAY,
  STAKED_TEXT,
  TIED,
  cents,
  gofurs,
  sol,
} from "./helpers/timeline-stakes.ts";

/**
 * Works out what the chart's axes show for what the chart shows.
 *
 * @param shown - What the chart shows.
 * @returns What the axes show.
 */
function frameFor(shown: Shown): Frame {
  return frameOf(shown, barsOf(shown), stepsOf(shown));
}

describe("shownOf, of the pool's open stakes", () => {
  test("time is cut where a stake starts, where a lock-up ends, and at today", () => {
    assert.deepEqual(
      shownFor().stretches.map((stretch) => [stretch.from, stretch.to]),
      [
        [FIRST_MADE, SECOND_MADE],
        [SECOND_MADE, THIRD_MADE],
        [THIRD_MADE, POOL_NOW],
        [POOL_NOW, SECOND_UNLOCKS],
        [SECOND_UNLOCKS, THIRD_UNLOCKS],
      ],
    );
  });

  test("each stretch counts the stakes that are staked in it, and sums their tokens", () => {
    /*- The first stake's lock-up is over, so it counts to today and no
        further. The other two count to the ends of their lock-ups. */
    assert.deepEqual(
      shownFor().stretches.map((stretch) => [stretch.stakes, stretch.sums[0]]),
      [
        [1, 2_000_000n],
        [2, 5_000_000n],
        [3, 10_000_000n],
        [2, 8_000_000n],
        [1, 5_000_000n],
      ],
    );
  });

  test("each stretch sums what its stakes may claim now, in the staked token and in the other", () => {
    assert.deepEqual(
      shownFor().stretches.map((stretch) => stretch.sums.slice(1)),
      [
        [500_000n, 1_000_000n],
        [750_000n, 3_000_000n],
        [750_000n, 3_000_000n],
        [250_000n, 2_000_000n],
        [0n, 0n],
      ],
    );
  });

  test("a stake whose lock-up is over counts to today, since it is still staked", () => {
    assert.deepEqual(shownFor([firstSpan()]).stretches, [
      {
        from: FIRST_MADE,
        to: POOL_NOW,
        stakes: 1,
        sums: [2_000_000n, 500_000n, 1_000_000n],
      },
    ]);
  });

  test("the count and the sum are of every open stake, at the pool's own clock", () => {
    const pool = poolAt();
    const shown = shownFor(openSpans(), pool);
    assert.equal(shown.count, 3);
    assert.equal(shown.staked, 10_000_000n);
    assert.equal(shown.now, POOL_NOW);
    assert.equal(shown.pool, pool);
  });

  test("what may be claimed is read from each reward vault's own place", () => {
    /*- The pool pays SOL from its first vault and the staked token from
        its second, so the first stake's figures change places. */
    const shown = shownFor(openSpans(), poolAt([sol(), gofurs()]));
    assert.deepEqual(
      [shown.places.same, shown.places.other, shown.places.otherToken],
      [1, 0, sol()],
    );
    assert.deepEqual(shown.stretches[0]?.sums, [
      2_000_000n,
      1_000_000n,
      500_000n,
    ]);
  });

  test("a pool that pays the staked token alone sums nothing in another token", () => {
    const shown = shownFor(openSpans(), poolAt([gofurs()]));
    assert.equal(shown.places.other, null);
    assert.deepEqual(shown.stretches[0]?.sums, [2_000_000n, 500_000n, 0n]);
  });

  test("a pool that pays no reward sums nothing to claim", () => {
    const shown = shownFor(openSpans(), poolAt([]));
    assert.deepEqual(
      shown.stretches.map((stretch) => stretch.sums),
      [
        [2_000_000n, 0n, 0n],
        [5_000_000n, 0n, 0n],
        [10_000_000n, 0n, 0n],
        [8_000_000n, 0n, 0n],
        [5_000_000n, 0n, 0n],
      ],
    );
  });

  test("a stake with no figure for a reward vault adds nothing to that vault's sum", () => {
    const bare = { ...firstSpan(), claimable: [] };
    assert.deepEqual(shownFor([bare]).stretches[0]?.sums, [2_000_000n, 0n, 0n]);
  });

  test("the amounts are written as the timelines write them", () => {
    const { words } = shownFor();
    assert.equal(words.staked(1_234_567n), `${STAKED_TEXT}${TIED}1.23`);
    assert.equal(words.other(420n), `0.00000042${TIED}SOL`);
  });

  test("no open stake gives no stretch", () => {
    const shown = shownFor([]);
    assert.equal(shown.count, 0);
    assert.equal(shown.staked, 0n);
    assert.deepEqual(shown.stretches, []);
  });
});

describe("barsOf, of the pool", () => {
  test("each stretch is a bar that stands on the axis: its stakes' tokens, with what they may claim now on top", () => {
    assert.deepEqual(barsOf(shownFor()), [
      {
        from: FIRST_MADE,
        to: SECOND_MADE,
        base: 0,
        staked: 2,
        earned: 0.5,
        planned: false,
      },
      {
        from: SECOND_MADE,
        to: THIRD_MADE,
        base: 0,
        staked: 5,
        earned: 0.75,
        planned: false,
      },
      {
        from: THIRD_MADE,
        to: POOL_NOW,
        base: 0,
        staked: 10,
        earned: 0.75,
        planned: false,
      },
      {
        from: POOL_NOW,
        to: SECOND_UNLOCKS,
        base: 0,
        staked: 8,
        earned: 0.25,
        planned: true,
      },
      {
        from: SECOND_UNLOCKS,
        to: THIRD_UNLOCKS,
        base: 0,
        staked: 5,
        earned: 0,
        planned: true,
      },
    ]);
  });

  test("a stake made at the chain's clock is a bar of days still to come", () => {
    const fresh = {
      depositedAt: POOL_NOW,
      unlocksAt: POOL_NOW + 30 * DAY,
      amount: "2000000",
      claimable: ["0", "0"],
    };
    assert.deepEqual(barsOf(shownFor([fresh])), [
      {
        from: POOL_NOW,
        to: POOL_NOW + 30 * DAY,
        base: 0,
        staked: 2,
        earned: 0,
        planned: true,
      },
    ]);
  });

  test("the smallest unit of the staked token is a millionth of a token", () => {
    const dust = { ...firstSpan(), amount: "1", claimable: ["3", "0"] };
    const [bar] = barsOf(shownFor([dust]));
    assert.equal(bar?.staked, 0.000001);
    assert.equal(bar?.earned, 0.000003);
  });

  test("no open stake gives no bar", () => {
    assert.deepEqual(barsOf(shownFor([])), []);
  });
});

describe("stepsOf", () => {
  test("the line steps where each stretch starts, and ends where the last stretch does", () => {
    assert.deepEqual(stepsOf(shownFor()), [
      { x: FIRST_MADE, y: 0.001 },
      { x: SECOND_MADE, y: 0.003 },
      { x: THIRD_MADE, y: 0.003 },
      { x: POOL_NOW, y: 0.002 },
      { x: SECOND_UNLOCKS, y: 0 },
      { x: THIRD_UNLOCKS, y: 0 },
    ]);
  });

  test("the line counts in the other token's own decimal places", () => {
    /*- The first stake may claim 1,000,000 of the token's smallest
        unit, of which a whole token has a hundred. */
    const shown = shownFor([firstSpan()], poolAt([gofurs(), cents()]));
    assert.deepEqual(stepsOf(shown), [
      { x: FIRST_MADE, y: 10_000 },
      { x: POOL_NOW, y: 10_000 },
    ]);
  });

  test("a pool that pays no other token has no line", () => {
    assert.deepEqual(stepsOf(shownFor(openSpans(), poolAt([gofurs()]))), []);
    assert.deepEqual(stepsOf(shownFor(openSpans(), poolAt([]))), []);
  });

  test("no open stake gives no point", () => {
    assert.deepEqual(stepsOf(shownFor([])), []);
  });
});

describe("frameOf, of the pool", () => {
  test("the axis of days runs from the first stake's start to the end of the last lock-up, with clear edges", () => {
    /*- 116 days, and 4% of them clear at each end: 4.64 days. */
    assert.deepEqual(frameFor(shownFor()).range, {
      min: FIRST_MADE - 400_896_000,
      max: THIRD_UNLOCKS + 400_896_000,
    });
  });

  test("when every lock-up is over the axis of days ends at today", () => {
    /*- 71.5 days from the stake's start to today: 2.86 days clear. */
    assert.deepEqual(frameFor(shownFor([firstSpan()])).range, {
      min: FIRST_MADE - 247_104_000,
      max: POOL_NOW + 247_104_000,
    });
  });

  test("the axis of tokens reaches the highest bar: its tokens, and what may be claimed on top", () => {
    assert.equal(frameFor(shownFor()).top, 10.75);
  });

  test("the other token's axis is named for it, and reaches the highest step of the line", () => {
    assert.deepEqual(frameFor(shownFor()).other, {
      title: "$sol to Claim Now",
      top: 0.003,
    });
  });

  test("when nothing may be claimed in the other token, it has no axis", () => {
    assert.equal(frameFor(shownFor([thirdSpan()])).other, null);
  });

  test("a pool that pays no other token has no axis for one", () => {
    const frame = frameFor(shownFor(openSpans(), poolAt([gofurs()])));
    assert.equal(frame.other, null);
    assert.equal(frame.top, 10.75);
  });

  test("with no open stake the axis of days is two days around today, and nothing stands on it", () => {
    /*- Two days, and 4% of them clear at each end: 1.08 days each way. */
    assert.deepEqual(frameFor(shownFor([])), {
      range: { min: POOL_NOW - 93_312_000, max: POOL_NOW + 93_312_000 },
      top: 0,
      other: null,
    });
  });
});
