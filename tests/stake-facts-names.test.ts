/**
 * Tests for what the timeline of a wallet's stakes works out of each
 * stake (`app/staking/ui/stake-facts.ts`): its key, its name, its
 * state, what it earned, and where its bar lies.
 *
 * A wallet uses a stake's number again once that stake is unstaked.
 * So a stake's name is its number and the day it was made, in UTC, and
 * no two stakes of a draw share a name. A stake earned what it was
 * paid and what it may claim now. Nothing is projected: a bar is as
 * high from its first day to its last.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  drawnStakes,
  earnedWord,
  keyOf,
  paidKnown,
  spansOf,
} from "../app/staking/ui/stake-facts.ts";
import type { StakeSpanView } from "../lib/staking/view-types.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import {
  DAY,
  gofurs,
  poolOf,
  pricesToday,
  sol,
  stakeOf,
} from "./helpers/timeline-stakes.ts";

/** The chain's clock: 2026-12-25 12:00 UTC. */
const NOW = Date.UTC(2026, 11, 25, 12);

/** An hour, in milliseconds. */
const HOUR = 3_600_000;

/** The pool: it pays the staked token, and SOL. */
const POOL = poolOf([gofurs(), sol()]);

/** Today's prices. */
const PRICES = pricesToday();

/**
 * Names a moment of a day: 15:42 in UTC.
 *
 * @param year - The year.
 * @param month - The month, from 1 for January.
 * @param day - The day of the month.
 * @returns The moment, in milliseconds since 1970.
 */
function on(year: number, month: number, day: number): number {
  return Date.UTC(year, month - 1, day, 15, 42);
}

/**
 * Names the stakes of a draw.
 *
 * @param stakes - The stakes.
 * @returns Each stake's name, in the stakes' order.
 */
function namesOf(stakes: ReadonlyArray<StakeSpanView>): Array<string> {
  return drawnStakes(POOL, stakes, NOW, PRICES).stakes.map(
    (facts) => facts.name,
  );
}

describe("keyOf", () => {
  test("a stake's key is its receipt's address and the moment it was made", () => {
    const stake = stakeOf(6, 1_700_000_000_000);
    assert.equal(keyOf(stake), `${dummyAddress(106)}:1700000000000`);
  });

  test("two stakes that used the same number, and so the same receipt, have keys of their own", () => {
    const first = stakeOf(1, on(2024, 12, 15));
    const again = stakeOf(1, on(2025, 4, 4));
    assert.equal(first.receipt, again.receipt);
    assert.notEqual(keyOf(first), keyOf(again));
  });

  test("a stake that is read again keeps its key, whatever else changed", () => {
    const made = on(2025, 4, 4);
    const before = stakeOf(2, made, { paid: null });
    const after = stakeOf(2, made, {
      open: false,
      endedAt: made + 40 * DAY,
      paid: ["250000", "3000000"],
      claims: 2,
    });
    assert.equal(keyOf(before), keyOf(after));
  });
});

describe("drawnStakes, naming the stakes", () => {
  test("stake numbers that are used again give eleven stakes eleven names", () => {
    /*- The numbers a wallet used as it unstaked and staked again:
        1, 2, 3, 2, 3, 1, 2, 4, 3, 4, 5. */
    const names = namesOf([
      stakeOf(0, on(2024, 11, 25)),
      stakeOf(1, on(2024, 12, 15)),
      stakeOf(2, on(2025, 1, 24)),
      stakeOf(1, on(2025, 4, 4)),
      stakeOf(2, on(2025, 5, 14)),
      stakeOf(0, on(2025, 6, 23)),
      stakeOf(1, on(2025, 8, 12)),
      stakeOf(3, on(2025, 10, 1)),
      stakeOf(2, on(2025, 12, 10)),
      stakeOf(3, on(2026, 7, 28)),
      stakeOf(4, on(2026, 11, 15)),
    ]);
    assert.deepEqual(names, [
      "Stake 1, staked 2024-11-25",
      "Stake 2, staked 2024-12-15",
      "Stake 3, staked 2025-01-24",
      "Stake 2, staked 2025-04-04",
      "Stake 3, staked 2025-05-14",
      "Stake 1, staked 2025-06-23",
      "Stake 2, staked 2025-08-12",
      "Stake 4, staked 2025-10-01",
      "Stake 3, staked 2025-12-10",
      "Stake 4, staked 2026-07-28",
      "Stake 5, staked 2026-11-15",
    ]);
    assert.equal(new Set(names).size, 11);
  });

  test("a name's number is one more than the stake's number on the chain, which starts at 0", () => {
    assert.deepEqual(namesOf([stakeOf(0, on(2026, 3, 5))]), [
      "Stake 1, staked 2026-03-05",
    ]);
    assert.deepEqual(namesOf([stakeOf(9, on(2026, 3, 5))]), [
      "Stake 10, staked 2026-03-05",
    ]);
  });

  test("the day in a name is the day in UTC, whatever the machine's time zone", () => {
    /*- Half an hour either side of midnight in UTC. */
    const names = namesOf([
      stakeOf(0, Date.UTC(2026, 2, 5, 23, 30)),
      stakeOf(1, Date.UTC(2026, 2, 6, 0, 30)),
    ]);
    assert.deepEqual(names, [
      "Stake 1, staked 2026-03-05",
      "Stake 2, staked 2026-03-06",
    ]);
  });

  test("stakes with the same number made on the same day are told apart by the time, in UTC", () => {
    const names = namesOf([
      stakeOf(0, Date.UTC(2026, 8, 16, 15, 42)),
      stakeOf(1, Date.UTC(2026, 8, 16, 18, 0)),
      stakeOf(0, Date.UTC(2026, 8, 16, 20, 42)),
      stakeOf(0, Date.UTC(2026, 8, 17, 9, 0)),
    ]);
    assert.deepEqual(names, [
      "Stake 1, staked 2026-09-16 15:42 UTC",
      "Stake 2, staked 2026-09-16",
      "Stake 1, staked 2026-09-16 20:42 UTC",
      "Stake 1, staked 2026-09-17",
    ]);
  });

  test("stakes with the same number made in the same minute are told apart by the seconds", () => {
    const names = namesOf([
      stakeOf(0, Date.UTC(2026, 8, 16, 15, 42, 0)),
      stakeOf(0, Date.UTC(2026, 8, 16, 20, 42, 0)),
      stakeOf(0, Date.UTC(2026, 8, 16, 20, 42, 20)),
    ]);
    assert.deepEqual(names, [
      "Stake 1, staked 2026-09-16 15:42 UTC",
      "Stake 1, staked 2026-09-16 20:42:00 UTC",
      "Stake 1, staked 2026-09-16 20:42:20 UTC",
    ]);
  });

  test("the names are in the stakes' order as given, each with its own stake", () => {
    const stakes = [
      stakeOf(1, on(2025, 4, 4)),
      stakeOf(0, on(2024, 11, 25)),
      stakeOf(1, on(2024, 12, 15)),
    ];
    const drawn = drawnStakes(POOL, stakes, NOW, PRICES);
    assert.deepEqual(
      drawn.stakes.map((facts) => facts.name),
      [
        "Stake 2, staked 2025-04-04",
        "Stake 1, staked 2024-11-25",
        "Stake 2, staked 2024-12-15",
      ],
    );
    drawn.stakes.forEach((facts, at) => {
      assert.equal(facts.stake, stakes[at]);
    });
  });

  test("a stake whose time is no time has the sign of a missing value for its day", () => {
    assert.deepEqual(namesOf([stakeOf(0, Number.NaN)]), [
      "Stake 1, staked ---",
    ]);
  });
});

describe("drawnStakes, working out each stake", () => {
  test("a draw of no stakes keeps the pool, the clock and the places of its rewards", () => {
    assert.deepEqual(drawnStakes(POOL, [], NOW, PRICES), {
      pool: POOL,
      now: NOW,
      places: { same: 0, other: 1, otherToken: sol() },
      prices: PRICES,
      stakes: [],
    });
  });

  test("an open stake is locked until its lock-up ends, and its bar ends then", () => {
    const stake = stakeOf(0, NOW - 10 * DAY, { unlocksAt: NOW + 1 });
    const [facts] = drawnStakes(POOL, [stake], NOW, PRICES).stakes;
    assert.equal(facts?.state, "locked");
    assert.equal(facts?.end, NOW + 1);
  });

  test("an open stake is unlocked from the moment its lock-up ends, and its bar runs to now", () => {
    const drawn = drawnStakes(
      POOL,
      [
        stakeOf(0, NOW - 30 * DAY, { unlocksAt: NOW }),
        stakeOf(1, NOW - 90 * DAY, { unlocksAt: NOW - 60 * DAY }),
      ],
      NOW,
      PRICES,
    );
    assert.deepEqual(
      drawn.stakes.map((facts) => [facts.state, facts.end]),
      [
        ["unlocked", NOW],
        ["unlocked", NOW],
      ],
    );
  });

  test("a stake that is no longer open is unstaked, and its bar ends when it was unstaked", () => {
    const drawn = drawnStakes(
      POOL,
      [
        stakeOf(0, NOW - 100 * DAY, {
          open: false,
          unlocksAt: NOW - 70 * DAY,
          endedAt: NOW - 60 * DAY,
        }),
        stakeOf(1, NOW - 10 * DAY, {
          open: false,
          unlocksAt: NOW + 20 * DAY,
          endedAt: NOW - 2 * DAY,
        }),
      ],
      NOW,
      PRICES,
    );
    assert.deepEqual(
      drawn.stakes.map((facts) => [facts.state, facts.end]),
      [
        ["unstaked", NOW - 60 * DAY],
        ["unstaked", NOW - 2 * DAY],
      ],
    );
  });

  test("a stake that is no longer open, whose unstake was not found, is unstaked and ends now", () => {
    const stake = stakeOf(0, NOW - 100 * DAY, { open: false, endedAt: null });
    const [facts] = drawnStakes(POOL, [stake], NOW, PRICES).stakes;
    assert.equal(facts?.state, "unstaked");
    assert.equal(facts?.end, NOW);
  });

  test("a stake earned what it was paid and what it may claim now, in each token", () => {
    const stake = stakeOf(0, NOW - 10 * DAY, {
      paid: ["250000", "3000000"],
      claimable: ["60000", "100000"],
    });
    const [facts] = drawnStakes(POOL, [stake], NOW, PRICES).stakes;
    assert.equal(facts?.earned, 310_000n);
    assert.equal(facts?.other, 3_100_000n);
  });

  test("while a stake's past is not read, it earned what it may claim now", () => {
    const stake = stakeOf(0, NOW - 10 * DAY, {
      paid: null,
      claimable: ["60000", "100000"],
    });
    const [facts] = drawnStakes(POOL, [stake], NOW, PRICES).stakes;
    assert.equal(facts?.earned, 60_000n);
    assert.equal(facts?.other, 100_000n);
  });

  test("what an unstaked stake earned is not known while its payments are not", () => {
    const stake = stakeOf(0, NOW - 100 * DAY, {
      open: false,
      endedAt: null,
      paid: null,
    });
    const [facts] = drawnStakes(POOL, [stake], NOW, PRICES).stakes;
    assert.equal(facts?.earned, null);
    assert.equal(facts?.other, null);
  });

  test("each token's amounts are read at its vault's place in the pool's order", () => {
    const stake = stakeOf(0, NOW - 10 * DAY, {
      paid: ["3000000", "250000"],
      claimable: ["100000", "60000"],
    });
    const turned = poolOf([sol(), gofurs()]);
    const [facts] = drawnStakes(turned, [stake], NOW, PRICES).stakes;
    assert.equal(facts?.earned, 310_000n);
    assert.equal(facts?.other, 3_100_000n);
  });

  test("an amount the stake does not list counts as nothing", () => {
    const stake = stakeOf(0, NOW - 10 * DAY, {
      paid: ["250000"],
      claimable: [],
    });
    const [facts] = drawnStakes(POOL, [stake], NOW, PRICES).stakes;
    assert.equal(facts?.earned, 250_000n);
    assert.equal(facts?.other, 0n);
  });

  test("in a pool with no reward vault a stake earned nothing", () => {
    const stake = stakeOf(0, NOW - 10 * DAY, {
      paid: ["250000", "3000000"],
      claimable: ["60000", "100000"],
    });
    const [facts] = drawnStakes(poolOf([]), [stake], NOW, PRICES).stakes;
    assert.equal(facts?.earned, 0n);
    assert.equal(facts?.other, 0n);
  });

  test("an amount too large for a number keeps every digit", () => {
    const stake = stakeOf(0, NOW - 10 * DAY, {
      paid: ["9007199254740993", "0"],
      claimable: ["2", "0"],
    });
    const [facts] = drawnStakes(POOL, [stake], NOW, PRICES).stakes;
    assert.equal(facts?.earned, 9_007_199_254_740_995n);
  });
});

describe("spansOf", () => {
  /**
   * Places the bar of one stake.
   *
   * @param stake - The stake.
   * @returns Where its bar lies.
   */
  const spanOf = (stake: StakeSpanView): unknown =>
    spansOf(drawnStakes(POOL, [stake], NOW, PRICES))[0];

  test("a stake unstaked before today lies from the day it was made to its unstake, with no days to come", () => {
    const stake = stakeOf(0, NOW - 100 * DAY, {
      open: false,
      unlocksAt: NOW - 70 * DAY,
      endedAt: NOW - 60 * DAY,
    });
    assert.deepEqual(spanOf(stake), {
      from: NOW - 100 * DAY,
      to: NOW - 60 * DAY,
      plannedFrom: NOW - 60 * DAY,
      height: 2,
      rank: 0,
    });
  });

  test("a stake unstaked today ends at that moment, with no days to come", () => {
    const stake = stakeOf(1, NOW - 40 * DAY, {
      open: false,
      unlocksAt: NOW - 10 * DAY,
      endedAt: NOW - HOUR,
    });
    assert.deepEqual(spanOf(stake), {
      from: NOW - 40 * DAY,
      to: NOW - HOUR,
      plannedFrom: NOW - HOUR,
      height: 2,
      rank: 1,
    });
  });

  test("a stake that is still locked lies to the end of its lock-up, and its days from now on are still to come", () => {
    /*- Made 10 days ago and locked for 30: 20 days are to come. */
    assert.deepEqual(spanOf(stakeOf(2, NOW - 10 * DAY)), {
      from: NOW - 10 * DAY,
      to: NOW + 20 * DAY,
      plannedFrom: NOW,
      height: 2,
      rank: 2,
    });
  });

  test("an open stake whose lock-up is over lies to now, with no days to come", () => {
    /*- Made 90 days ago and locked for 30. */
    assert.deepEqual(spanOf(stakeOf(3, NOW - 90 * DAY)), {
      from: NOW - 90 * DAY,
      to: NOW,
      plannedFrom: NOW,
      height: 2,
      rank: 3,
    });
  });

  test("a stake made after the chain's clock was read has all its days still to come", () => {
    assert.deepEqual(spanOf(stakeOf(4, NOW + HOUR)), {
      from: NOW + HOUR,
      to: NOW + HOUR + 30 * DAY,
      plannedFrom: NOW + HOUR,
      height: 2,
      rank: 4,
    });
  });

  test("a bar never ends before it starts", () => {
    /*- An unstake dated before the stake was made is no span of
        time: the bar ends where it starts, and so is not drawn. */
    const stake = stakeOf(5, NOW - 5 * DAY, {
      open: false,
      endedAt: NOW - 6 * DAY,
    });
    assert.deepEqual(spanOf(stake), {
      from: NOW - 5 * DAY,
      to: NOW - 5 * DAY,
      plannedFrom: NOW - 5 * DAY,
      height: 2,
      rank: 5,
    });
  });

  test("a bar is as high as the tokens staked and what they earned in the same token", () => {
    /*- 2 tokens staked, 0.25 paid and 0.06 to claim: 2.31. What was
        earned in SOL adds nothing to the bar. */
    const stake = stakeOf(0, NOW - 10 * DAY, {
      paid: ["250000", "3000000"],
      claimable: ["60000", "100000"],
    });
    const [span] = spansOf(drawnStakes(POOL, [stake], NOW, PRICES));
    assert.equal(span?.height, 2.31);
  });

  test("while a stake's past is not read, its bar has what it may claim now on top", () => {
    const stake = stakeOf(0, NOW - 10 * DAY, {
      amount: "3250000",
      paid: null,
      claimable: ["500000", "100000"],
    });
    const [span] = spansOf(drawnStakes(POOL, [stake], NOW, PRICES));
    assert.equal(span?.height, 3.75);
  });

  test("the bar of an unstaked stake whose payments are not known is what was staked", () => {
    const stake = stakeOf(0, NOW - 100 * DAY, {
      open: false,
      endedAt: null,
      paid: null,
    });
    const [span] = spansOf(drawnStakes(POOL, [stake], NOW, PRICES));
    assert.equal(span?.height, 2);
  });

  test("each stake has a span, in the stakes' order, ranked by its number", () => {
    const drawn = drawnStakes(
      POOL,
      [stakeOf(3, NOW - 50 * DAY), stakeOf(0, NOW - 20 * DAY)],
      NOW,
      PRICES,
    );
    assert.deepEqual(
      spansOf(drawn).map((span) => [span.from, span.rank]),
      [
        [NOW - 50 * DAY, 3],
        [NOW - 20 * DAY, 0],
      ],
    );
    assert.deepEqual(spansOf(drawnStakes(POOL, [], NOW, PRICES)), []);
  });
});

describe("paidKnown and earnedWord", () => {
  const read = stakeOf(0, NOW - 50 * DAY);
  const unread = stakeOf(1, NOW - 20 * DAY, { paid: null });

  test("when every stake's past is read, all is known, and the figures are what the stakes earned", () => {
    const drawn = drawnStakes(
      POOL,
      [read, stakeOf(2, NOW - 5 * DAY)],
      NOW,
      PRICES,
    );
    assert.equal(paidKnown(drawn), "all");
    assert.equal(earnedWord(drawn), "earned");
  });

  test("when no stake's past is read, none is known, and the figures are what the stakes may claim now", () => {
    const drawn = drawnStakes(POOL, [unread], NOW, PRICES);
    assert.equal(paidKnown(drawn), "none");
    assert.equal(earnedWord(drawn), "to claim now");
  });

  test("when some stakes' past is read, some is known, and the figures are still called earned", () => {
    const drawn = drawnStakes(POOL, [read, unread], NOW, PRICES);
    assert.equal(paidKnown(drawn), "some");
    assert.equal(earnedWord(drawn), "earned");
  });

  test("of no stakes all is known", () => {
    const drawn = drawnStakes(POOL, [], NOW, PRICES);
    assert.equal(paidKnown(drawn), "all");
    assert.equal(earnedWord(drawn), "earned");
  });
});
