/**
 * Tests for the words of the timeline of a wallet's stakes
 * (`app/staking/ui/stake-facts.ts`): a stake's tooltip, when it was
 * unstaked, and the summary a screen reader says for the chart. The
 * chart's table has its tests in `stake-facts-table.test.ts`.
 *
 * The words say which figure a person is reading. A stake whose past
 * transactions are read shows what it earned. One whose past is not
 * read shows what it may claim now, and is said to. Every time is
 * written in UTC and in local time. The tests name the UTC half in
 * full, and check the shape of the local half, which depends on the
 * machine's time zone.
 *
 * Beside the amounts stands what they are worth in US dollars, at
 * today's prices whatever a stake's days are. In these tests a GOFURS
 * is worth 2 dollars, and a SOL 100.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  NOT_UNSTAKED,
  STATE_WORDS,
  drawnStakes,
  summaryOf,
  timeLines,
  tipOf,
  unstakedText,
} from "../app/staking/ui/stake-facts.ts";
import type { TimelineTip } from "../app/staking/ui/timeline-chart.ts";
import type { Prices } from "../app/staking/ui/usd.ts";
import type { PoolView, StakeSpanView } from "../lib/staking/view-types.ts";
import {
  LOCAL_DAY_LINE,
  LOCAL_LINE,
  assertBothZones,
  gofurs,
  poolOf,
  pricesToday,
  sol,
  solOf,
  staked,
  stakeOf,
  steadyLines,
  wordsOf,
} from "./helpers/timeline-stakes.ts";
import {
  WALLET_NOW as NOW,
  lockedStake,
  lostStake,
  pastStake,
  unlockedStake,
  unreadStake,
} from "./helpers/timeline-wallet.ts";

/** The pool: it pays the staked token, and SOL. */
const POOL = poolOf([gofurs(), sol()]);

/** A stake that was unstaked. */
const PAST = pastStake();

/** A stake whose lock-up is over. */
const UNLOCKED = unlockedStake();

/** A stake that is still locked. */
const LOCKED = lockedStake();

/** A stake whose past is not read. */
const UNREAD = unreadStake();

/**
 * Writes the tooltip of the first of some stakes.
 *
 * @param stakes - The stakes of the draw.
 * @param pool - The pool.
 * @param prices - Today's prices.
 * @returns The tooltip.
 */
function tipOfFirst(
  stakes: ReadonlyArray<StakeSpanView>,
  pool: PoolView = POOL,
  prices: Prices = pricesToday(),
): TimelineTip {
  const drawn = drawnStakes(pool, stakes, NOW, prices);
  const [first] = drawn.stakes;
  assert.ok(first !== undefined);
  return tipOf(first, drawn, wordsOf(pool));
}

/**
 * Says the chart's summary.
 *
 * @param stakes - The stakes of the draw.
 * @param pool - The pool.
 * @returns The summary.
 */
function summaryFor(
  stakes: ReadonlyArray<StakeSpanView>,
  pool: PoolView = POOL,
): string {
  const drawn = drawnStakes(pool, stakes, NOW, pricesToday());
  return summaryOf(drawn, wordsOf(pool));
}

describe("the words of a stake's state", () => {
  test("each state is written in plain words", () => {
    assert.deepEqual(STATE_WORDS, {
      locked: "Open, Locked",
      unlocked: "Open, Unlocked",
      unstaked: "Unstaked",
    });
    assert.equal(NOT_UNSTAKED, "Not Unstaked");
  });
});

describe("timeLines", () => {
  test("a time is two lines: the label with the time in UTC, then the local time", () => {
    const lines = timeLines("Staked On", Date.UTC(2026, 11, 25, 15, 42));
    assert.deepEqual(steadyLines(lines), [
      "Staked On 2026-12-25 15:42 UTC",
      LOCAL_LINE,
    ]);
  });

  test("each of the two lines has its own day of the week when asked to", () => {
    const at = Date.UTC(2026, 11, 25, 15, 42);
    const lines = timeLines("Unlocks On", at, { weekday: true });
    assert.deepEqual(steadyLines(lines), [
      "Unlocks On Friday, 2026-12-25 15:42 UTC",
      LOCAL_DAY_LINE,
    ]);
  });

  test("a time that is not known is one line, with the sign of a missing value", () => {
    assert.deepEqual(timeLines("Unstaked On", null), ["Unstaked On ---"]);
    assert.deepEqual(timeLines("Staked On", Number.NaN), ["Staked On ---"]);
  });
});

describe("tipOf", () => {
  test("an unstaked stake says what it earned, when it was made and when it was unstaked", () => {
    const tip = tipOfFirst([PAST, UNLOCKED, LOCKED]);
    assert.deepEqual(tip.title, ["Stake 1, Staked 2024-11-25", "Unstaked"]);
    assert.deepEqual(tip.amounts, [
      `Staked ${staked("2")}`,
      `Earned ${staked("0.25")}`,
      `Earned ${solOf("0.003")}`,
    ]);
    assert.deepEqual(steadyLines(tip.more), [
      "Staked On 2024-11-25 15:42 UTC",
      LOCAL_LINE,
      "Unstaked On 2025-03-05 09:30 UTC",
      LOCAL_LINE,
    ]);
  });

  test("an open stake whose lock-up is over says when it was unlocked", () => {
    const tip = tipOfFirst([UNLOCKED]);
    assert.deepEqual(tip.title, [
      "Stake 2, Staked 2026-06-01",
      "Open, Unlocked",
    ]);
    assert.deepEqual(tip.amounts, [
      `Staked ${staked("3.5")}`,
      `Earned ${staked("0.16")}`,
      `Earned ${solOf("0.0001")}`,
    ]);
    assert.deepEqual(steadyLines(tip.more), [
      "Staked On 2026-06-01 08:00 UTC",
      LOCAL_LINE,
      "Unlocked On 2026-07-01 08:00 UTC",
      LOCAL_LINE,
    ]);
  });

  test("a locked stake says when it unlocks, and a small reward is not written as nothing", () => {
    const tip = tipOfFirst([LOCKED]);
    assert.deepEqual(tip.title, ["Stake 3, Staked 2026-12-10", "Open, Locked"]);
    assert.deepEqual(tip.amounts, [
      `Staked ${staked("2")}`,
      `Earned ${staked("0.0041")}`,
      `Earned ${solOf("0.00000042")}`,
    ]);
    assert.deepEqual(steadyLines(tip.more), [
      "Staked On 2026-12-10 20:15 UTC",
      LOCAL_LINE,
      "Unlocks On Saturday, 2027-01-09 20:15 UTC",
      LOCAL_DAY_LINE,
    ]);
  });

  test("a stake whose past is not read says what it may claim now, not what it earned", () => {
    const tip = tipOfFirst([UNREAD, PAST]);
    assert.deepEqual(tip.amounts, [
      `Staked ${staked("2")}`,
      `To Claim Now ${staked("0.06")}`,
      `To Claim Now ${solOf("0.0001")}`,
    ]);
    assert.deepEqual(tip.worth, [
      "At today's prices, in $usd:",
      "Staked ≈ $4.00",
      "To Claim Now ≈ $0.13",
    ]);
  });

  test("a past stake, an open one and one with days to come are all valued at today's prices", () => {
    /*- 2 tokens, and 0.25 with 0.003 SOL; 3.5 tokens, and 0.16 with
        0.0001 SOL; 2 tokens, and rewards worth less than a cent. */
    assert.deepEqual(tipOfFirst([PAST]).worth, [
      "At today's prices, in $usd:",
      "Staked ≈ $4.00",
      "Earned ≈ $0.80",
    ]);
    assert.deepEqual(tipOfFirst([UNLOCKED]).worth, [
      "At today's prices, in $usd:",
      "Staked ≈ $7.00",
      "Earned ≈ $0.33",
    ]);
    assert.deepEqual(tipOfFirst([LOCKED]).worth, [
      "At today's prices, in $usd:",
      "Staked ≈ $4.00",
      "Earned ≈ <$0.01",
    ]);
  });

  test("a value whose price is not known is missing, and the others are still given", () => {
    const { mint } = gofurs();
    const gofursOnly = Object.fromEntries(
      Object.entries(pricesToday()).filter(([of]) => of === mint),
    );
    assert.deepEqual(tipOfFirst([PAST], POOL, gofursOnly).worth, [
      "At today's prices, in $usd:",
      "Staked ≈ $4.00",
      "Earned ---",
    ]);
    assert.deepEqual(tipOfFirst([PAST], POOL, {}).worth, [
      "At today's prices, in $usd:",
      "Staked ---",
      "Earned ---",
    ]);
  });

  test("an unstake that is not read leaves its time and what the stake earned missing, and not at nothing", () => {
    const tip = tipOfFirst([lostStake(), PAST]);
    assert.deepEqual(tip.title, ["Stake 5, Staked 2025-01-10", "Unstaked"]);
    assert.deepEqual(tip.amounts, [
      `Staked ${staked("2")}`,
      "Earned ---",
      "Earned ---",
    ]);
    assert.deepEqual(tip.worth, [
      "At today's prices, in $usd:",
      "Staked ≈ $4.00",
      "Earned ---",
    ]);
    assert.deepEqual(steadyLines(tip.more), [
      "Staked On 2025-01-10 08:30 UTC",
      LOCAL_LINE,
      "Unstaked On ---",
    ]);
  });

  test("a pool that pays one reward token has one line of what was earned", () => {
    const paid = stakeOf(0, Date.UTC(2026, 11, 10, 20, 15), {
      paid: ["250000"],
      claimable: ["60000"],
    });
    const same = tipOfFirst([paid], poolOf([gofurs()]));
    assert.deepEqual(same.amounts.slice(1), [`Earned ${staked("0.31")}`]);
    assert.deepEqual(same.worth.slice(1), ["Staked ≈ $4.00", "Earned ≈ $0.62"]);
    const other = tipOfFirst([paid], poolOf([sol()]));
    assert.deepEqual(other.amounts.slice(1), [`Earned ${solOf("0.00031")}`]);
    assert.deepEqual(other.worth.slice(1), [
      "Staked ≈ $4.00",
      "Earned ≈ $0.03",
    ]);
  });

  test("a pool that pays no reward has no line of what was earned", () => {
    const tip = tipOfFirst([LOCKED], poolOf([]));
    assert.deepEqual(tip.amounts, [`Staked ${staked("2")}`]);
    assert.deepEqual(tip.worth, [
      "At today's prices, in $usd:",
      "Staked ≈ $4.00",
    ]);
    assert.deepEqual(steadyLines(tip.more), [
      "Staked On 2026-12-10 20:15 UTC",
      LOCAL_LINE,
      "Unlocks On Saturday, 2027-01-09 20:15 UTC",
      LOCAL_DAY_LINE,
    ]);
  });
});

describe("unstakedText", () => {
  test("an open stake is not unstaked", () => {
    assert.equal(unstakedText(LOCKED), "Not Unstaked");
    assert.equal(unstakedText(UNLOCKED), "Not Unstaked");
  });

  test("an unstaked stake has the time of its unstake, in UTC and in local time", () => {
    assertBothZones(unstakedText(PAST), "2025-03-05 09:30 UTC");
  });

  test("an unstake that was not found is a missing value", () => {
    assert.equal(unstakedText(lostStake()), "---");
  });
});

describe("summaryOf", () => {
  test("the summary says how many stakes, over which days, how much is open and what they earned", () => {
    /*- The last day is the end of the locked stake's lock-up. Open:
        3.5 + 2 tokens. Earned: 0.25 + 0.16 + 0.004123 of the staked
        token, and 0.003 + 0.0001 + 0.00000042 SOL. */
    assert.equal(
      summaryFor([PAST, UNLOCKED, LOCKED]),
      "Timeline of 3 stakes, from Nov 25, 2024 to Jan 9, 2027, in UTC. " +
        `2 stakes open now, with ${staked("5.5")} staked. ` +
        "Earned in all, paid and still to claim: " +
        `${staked("0.41")} and ${solOf("0.0031")}.`,
    );
  });

  test("one stake is counted as one", () => {
    assert.equal(
      summaryFor([LOCKED]),
      "Timeline of 1 stake, from Dec 10, 2026 to Jan 9, 2027, in UTC. " +
        `1 stake open now, with ${staked("2")} staked. ` +
        "Earned in all, paid and still to claim: " +
        `${staked("0.0041")} and ${solOf("0.00000042")}.`,
    );
  });

  test("when no stake is open the summary says so, and its days run to today", () => {
    assert.equal(
      summaryFor([PAST]),
      "Timeline of 1 stake, from Nov 25, 2024 to Dec 25, 2026, in UTC. " +
        "None is open now. " +
        "Earned in all, paid and still to claim: " +
        `${staked("0.25")} and ${solOf("0.003")}.`,
    );
  });

  test("while no stake's past is read, the sums are what the stakes may claim now", () => {
    assert.equal(
      summaryFor([UNREAD]),
      "Timeline of 1 stake, from Dec 1, 2026 to Dec 31, 2026, in UTC. " +
        `1 stake open now, with ${staked("2")} staked. ` +
        `To claim now in all: ${staked("0.06")} and ${solOf("0.0001")}.`,
    );
  });

  test("while some stakes' past is read, the sums are said to go as far as that", () => {
    assert.equal(
      summaryFor([PAST, UNREAD]),
      "Timeline of 2 stakes, from Nov 25, 2024 to Dec 31, 2026, in UTC. " +
        `1 stake open now, with ${staked("2")} staked. ` +
        "Earned in all, as far as the past is read: " +
        `${staked("0.31")} and ${solOf("0.0031")}.`,
    );
  });

  test("a pool that pays one reward token has one sum", () => {
    assert.equal(
      summaryFor([LOCKED], poolOf([gofurs()])),
      "Timeline of 1 stake, from Dec 10, 2026 to Jan 9, 2027, in UTC. " +
        `1 stake open now, with ${staked("2")} staked. ` +
        `Earned in all, paid and still to claim: ${staked("0.0041")}.`,
    );
  });

  test("a pool that pays no reward has no sentence of what was earned", () => {
    assert.equal(
      summaryFor([LOCKED], poolOf([])),
      "Timeline of 1 stake, from Dec 10, 2026 to Jan 9, 2027, in UTC. " +
        `1 stake open now, with ${staked("2")} staked.`,
    );
  });

  test("no stakes have no summary", () => {
    assert.equal(summaryFor([]), "");
  });
});
