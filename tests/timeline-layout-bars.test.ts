/**
 * Tests for where the bars of the two stake timelines lie
 * (`app/staking/ui/timeline-layout.ts`): when a stake's bar ends, how
 * stakes that are staked at the same time stand on each other, where
 * the pins of the other reward token stand, and how a bar's height is
 * divided between the tokens staked and what they earned.
 *
 * Each expected figure is worked by hand from the rule, in the test
 * that holds it. Where a test places stakes, its times are counted in
 * days from the first stake: the layout only compares them.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  barEnd,
  barPieces,
  highestTop,
  pinsOf,
  splitBar,
  type BarPiece,
  type Span,
} from "../app/staking/ui/timeline-layout.ts";
import { DAY } from "./helpers/timeline-stakes.ts";

/** The chain's clock: 2026-12-25 12:00 UTC. */
const NOW = Date.UTC(2026, 11, 25, 12);

/**
 * Makes a stake as the layout places it: none of its days still to
 * come, and rank 0.
 *
 * @param from - When it was made.
 * @param to - When its bar ends.
 * @param height - How high its bar is.
 * @param over - The fields that differ.
 * @returns The stake.
 */
function span(
  from: number,
  to: number,
  height: number,
  over: Partial<Span> = {},
): Span {
  return { from, to, plannedFrom: to, height, rank: 0, ...over };
}

/**
 * Lists one stake's pieces, in the order the layout gave them.
 *
 * @param pieces - Every stake's pieces.
 * @param at - The stake's place in the list of stakes.
 * @returns That stake's pieces.
 */
function piecesOf(
  pieces: ReadonlyArray<BarPiece>,
  at: number,
): Array<BarPiece> {
  return pieces.filter((piece) => piece.span === at);
}

describe("barEnd", () => {
  test("a stake that was unstaked before today ends when it was unstaked", () => {
    const stake = {
      open: false,
      unlocksAt: NOW - 50 * DAY,
      endedAt: NOW - 40 * DAY,
    };
    assert.equal(barEnd(stake, NOW), NOW - 40 * DAY);
  });

  test("a stake that was unstaked today ends at that moment", () => {
    const hourAgo = NOW - 3_600_000;
    const stake = { open: false, unlocksAt: NOW - 9 * DAY, endedAt: hourAgo };
    assert.equal(barEnd(stake, NOW), hourAgo);
  });

  test("a stake unstaked before its lock-up ended ends when it was unstaked", () => {
    const stake = {
      open: false,
      unlocksAt: NOW + 20 * DAY,
      endedAt: NOW - 2 * DAY,
    };
    assert.equal(barEnd(stake, NOW), NOW - 2 * DAY);
  });

  test("a stake that is still locked ends when its lock-up ends", () => {
    const stake = { open: true, unlocksAt: NOW + 30 * DAY, endedAt: null };
    assert.equal(barEnd(stake, NOW), NOW + 30 * DAY);
  });

  test("an open stake whose lock-up is over runs on to now", () => {
    const stake = { open: true, unlocksAt: NOW - 10 * DAY, endedAt: null };
    assert.equal(barEnd(stake, NOW), NOW);
  });

  test("an open stake whose lock-up ends this moment ends now", () => {
    const stake = { open: true, unlocksAt: NOW, endedAt: null };
    assert.equal(barEnd(stake, NOW), NOW);
  });

  test("a stake that is no longer open, whose unstake was not found, ends now", () => {
    const stake = { open: false, unlocksAt: NOW - 10 * DAY, endedAt: null };
    assert.equal(barEnd(stake, NOW), NOW);
  });
});

describe("barPieces", () => {
  test("no stakes have no pieces", () => {
    assert.deepEqual(barPieces([]), []);
  });

  test("a stake alone is one piece that stands on the axis", () => {
    assert.deepEqual(barPieces([span(0, 10, 3)]), [
      { span: 0, from: 0, to: 10, base: 0, planned: false },
    ]);
  });

  test("a stake that is still locked is cut at now: its days to come are a piece of their own", () => {
    /*- Made on day 0, locked until day 10, and today is day 4. */
    const pieces = barPieces([span(0, 10, 3, { plannedFrom: 4 })]);
    assert.deepEqual(pieces, [
      { span: 0, from: 0, to: 4, base: 0, planned: false },
      { span: 0, from: 4, to: 10, base: 0, planned: true },
    ]);
  });

  test("a stake whose days are all still to come is one piece of that kind", () => {
    const pieces = barPieces([span(5, 10, 1, { plannedFrom: 5 })]);
    assert.deepEqual(pieces, [
      { span: 0, from: 5, to: 10, base: 0, planned: true },
    ]);
  });

  test("a younger stake stands on an older one, and comes down when the older one ends", () => {
    /*- The older: days 0 to 6, 2 tokens. The younger: days 2 to 10,
        5 tokens. Time is cut at days 0, 2, 6 and 10. From day 2 to
        day 6 the younger stands on the older's 2 tokens. From day 6
        nothing is under it. */
    const pieces = barPieces([span(0, 6, 2), span(2, 10, 5)]);
    assert.deepEqual(piecesOf(pieces, 0), [
      { span: 0, from: 0, to: 6, base: 0, planned: false },
    ]);
    assert.deepEqual(piecesOf(pieces, 1), [
      { span: 1, from: 2, to: 6, base: 2, planned: false },
      { span: 1, from: 6, to: 10, base: 0, planned: false },
    ]);
    assert.equal(pieces.length, 3);
  });

  test("a piece runs on over a cut that changes nothing of it", () => {
    /*- The younger stake starts on day 2 and ends on day 6: both cut
        time, and neither moves the older stake under it. */
    const pieces = barPieces([span(0, 10, 2), span(2, 6, 5)]);
    assert.deepEqual(piecesOf(pieces, 0), [
      { span: 0, from: 0, to: 10, base: 0, planned: false },
    ]);
    assert.deepEqual(piecesOf(pieces, 1), [
      { span: 1, from: 2, to: 6, base: 2, planned: false },
    ]);
  });

  test("the stake on top comes down by the height of the one that ends under it", () => {
    /*- Three stakes: days 0 to 12 of 1 token, days 1 to 5 of 2
        tokens, days 3 to 9 of 4 tokens. The third stands on 1 + 2
        tokens until day 5, when the second ends, and on 1 token from
        then on. */
    const pieces = barPieces([span(0, 12, 1), span(1, 5, 2), span(3, 9, 4)]);
    assert.deepEqual(piecesOf(pieces, 0), [
      { span: 0, from: 0, to: 12, base: 0, planned: false },
    ]);
    assert.deepEqual(piecesOf(pieces, 1), [
      { span: 1, from: 1, to: 5, base: 1, planned: false },
    ]);
    assert.deepEqual(piecesOf(pieces, 2), [
      { span: 2, from: 3, to: 5, base: 3, planned: false },
      { span: 2, from: 5, to: 9, base: 1, planned: false },
    ]);
  });

  test("of two stakes made at the same moment, the one of lower rank is under the other", () => {
    const pieces = barPieces([
      span(0, 5, 1, { rank: 2 }),
      span(0, 5, 4, { rank: 1 }),
    ]);
    assert.deepEqual(piecesOf(pieces, 1), [
      { span: 1, from: 0, to: 5, base: 0, planned: false },
    ]);
    assert.deepEqual(piecesOf(pieces, 0), [
      { span: 0, from: 0, to: 5, base: 4, planned: false },
    ]);
  });

  test("of two stakes made at the same moment with the same rank, the first listed is under the other", () => {
    const pieces = barPieces([span(0, 5, 1), span(0, 5, 4)]);
    assert.deepEqual(piecesOf(pieces, 0), [
      { span: 0, from: 0, to: 5, base: 0, planned: false },
    ]);
    assert.deepEqual(piecesOf(pieces, 1), [
      { span: 1, from: 0, to: 5, base: 1, planned: false },
    ]);
  });

  test("the older stake is under the younger, whatever their order in the list", () => {
    /*- The younger is listed first, with the lower rank: age decides
        before rank does. */
    const pieces = barPieces([
      span(2, 10, 5, { rank: 0 }),
      span(0, 6, 2, { rank: 1 }),
    ]);
    assert.deepEqual(piecesOf(pieces, 1), [
      { span: 1, from: 0, to: 6, base: 0, planned: false },
    ]);
    assert.deepEqual(piecesOf(pieces, 0), [
      { span: 0, from: 2, to: 6, base: 2, planned: false },
      { span: 0, from: 6, to: 10, base: 0, planned: false },
    ]);
  });

  test("a stake that ends when it starts has no piece, and lifts no other", () => {
    const pieces = barPieces([span(0, 10, 2), span(3, 3, 7)]);
    assert.deepEqual(pieces, [
      { span: 0, from: 0, to: 10, base: 0, planned: false },
    ]);
  });

  test("two locked stakes are both cut at now, and the younger stays on the older", () => {
    /*- Today is day 5. The older is locked until day 12, the younger
        until day 9. */
    const pieces = barPieces([
      span(0, 12, 2, { plannedFrom: 5 }),
      span(3, 9, 1, { plannedFrom: 5 }),
    ]);
    assert.deepEqual(piecesOf(pieces, 0), [
      { span: 0, from: 0, to: 5, base: 0, planned: false },
      { span: 0, from: 5, to: 12, base: 0, planned: true },
    ]);
    assert.deepEqual(piecesOf(pieces, 1), [
      { span: 1, from: 3, to: 5, base: 2, planned: false },
      { span: 1, from: 5, to: 9, base: 2, planned: true },
    ]);
  });

  test("a locked stake comes down at now, when the open stake under it ends there", () => {
    /*- Today is day 6. The older stake's lock-up is over, so its bar
        ends today. The younger is locked until day 10: its days to
        come stand on the axis. */
    const pieces = barPieces([
      span(0, 6, 2),
      span(2, 10, 3, { plannedFrom: 6 }),
    ]);
    assert.deepEqual(piecesOf(pieces, 0), [
      { span: 0, from: 0, to: 6, base: 0, planned: false },
    ]);
    assert.deepEqual(piecesOf(pieces, 1), [
      { span: 1, from: 2, to: 6, base: 2, planned: false },
      { span: 1, from: 6, to: 10, base: 0, planned: true },
    ]);
  });
});

describe("highestTop", () => {
  test("no pieces reach no height", () => {
    assert.equal(highestTop([], []), 0);
  });

  test("a stake alone reaches its own height", () => {
    const spans = [span(0, 10, 3)];
    assert.equal(highestTop(spans, barPieces(spans)), 3);
  });

  test("the top counts what a stake stands on", () => {
    /*- The 4 tokens of the third stake stand on 1 + 2 tokens from day
        3 to day 5: 7 tokens high. */
    const spans = [span(0, 12, 1), span(1, 5, 2), span(3, 9, 4)];
    assert.equal(highestTop(spans, barPieces(spans)), 7);
  });

  test("stakes that follow each other reach the height of the highest alone", () => {
    const spans = [span(0, 4, 3), span(4, 8, 5), span(8, 12, 2)];
    assert.equal(highestTop(spans, barPieces(spans)), 5);
  });
});

describe("pinsOf", () => {
  test("a pin stands where its stake's bar ends, as high as what the stake earned", () => {
    assert.deepEqual(pinsOf([span(0, 6, 2)], [0.002]), [
      { span: 0, at: 6, height: 0.002 },
    ]);
  });

  test("the highest pin comes first, so that a lower pin at the same place is drawn over it", () => {
    const spans = [span(0, 6, 2), span(2, 10, 5), span(4, 10, 1)];
    assert.deepEqual(pinsOf(spans, [0.002, 0.001, 0.005]), [
      { span: 2, at: 10, height: 0.005 },
      { span: 0, at: 6, height: 0.002 },
      { span: 1, at: 10, height: 0.001 },
    ]);
  });

  test("a stake that earned nothing in the other token has no pin", () => {
    const spans = [span(0, 6, 2), span(2, 10, 5)];
    assert.deepEqual(pinsOf(spans, [0, 0.004]), [
      { span: 1, at: 10, height: 0.004 },
    ]);
  });

  test("a stake with no figure has no pin", () => {
    const spans = [span(0, 6, 2), span(2, 10, 5)];
    assert.deepEqual(pinsOf(spans, [0.004]), [
      { span: 0, at: 6, height: 0.004 },
    ]);
    assert.deepEqual(pinsOf(spans, []), []);
  });
});

describe("splitBar", () => {
  test("a bar on the axis is the earned part, a gap of 2 pixels, and the staked part", () => {
    /*- 100 pixels, 30 of them earned: 100 - 30 - 2 = 68 are left for
        the tokens staked. */
    assert.deepEqual(splitBar(100, 30, false), {
      earned: 30,
      gap: 2,
      staked: 68,
      lift: 0,
    });
  });

  test("a bar that stands on another leaves 2 more pixels clear under it", () => {
    /*- The bar's top stays where it is, so the staked part gives up
        the gap under the bar too: 100 - 2 - 30 - 2 = 66. */
    assert.deepEqual(splitBar(100, 30, true), {
      earned: 30,
      gap: 2,
      staked: 66,
      lift: 2,
    });
  });

  test("a small reward is drawn 3 pixels high, so that it shows", () => {
    assert.deepEqual(splitBar(100, 1, false), {
      earned: 3,
      gap: 2,
      staked: 95,
      lift: 0,
    });
    assert.deepEqual(splitBar(100, 0.01, false), {
      earned: 3,
      gap: 2,
      staked: 95,
      lift: 0,
    });
  });

  test("a reward of 3 pixels or more is drawn as high as it is", () => {
    assert.equal(splitBar(100, 3, false).earned, 3);
    assert.equal(splitBar(100, 3.5, false).earned, 3.5);
  });

  test("on a low bar a small reward takes a quarter of the bar at most", () => {
    /*- 12 pixels on another bar: 10 are left above the gap under it,
        and 8 of those above the gap between the parts. A quarter of
        8 is 2, so the reward is drawn 2 pixels high and not 3. */
    assert.deepEqual(splitBar(12, 0.2, true), {
      earned: 2,
      gap: 2,
      staked: 6,
      lift: 2,
    });
    /*- 6 pixels on the axis: a quarter of 6 - 2 is 1. */
    assert.deepEqual(splitBar(6, 0.2, false), {
      earned: 1,
      gap: 2,
      staked: 3,
      lift: 0,
    });
  });

  test("a reward that would be drawn thinner than a pixel is left out", () => {
    /*- 5 pixels on the axis: a quarter of 5 - 2 is 0.75 of a pixel.
        The whole bar is then the tokens staked. */
    assert.deepEqual(splitBar(5, 0.2, false), {
      earned: 0,
      gap: 0,
      staked: 5,
      lift: 0,
    });
  });

  test("a bar that earned nothing has no earned part and no gap", () => {
    assert.deepEqual(splitBar(40, 0, false), {
      earned: 0,
      gap: 0,
      staked: 40,
      lift: 0,
    });
    assert.deepEqual(splitBar(40, 0, true), {
      earned: 0,
      gap: 0,
      staked: 38,
      lift: 2,
    });
  });

  test("the earned part leaves the staked part a pixel, however much was earned", () => {
    /*- 20 pixels on another bar: 18 above the gap under it. The gap
        between the parts takes 2 and the staked part keeps 1, so the
        earned part has 15 at most. */
    assert.deepEqual(splitBar(20, 19.5, true), {
      earned: 15,
      gap: 2,
      staked: 1,
      lift: 2,
    });
  });

  test("a bar of 3 pixels or less is not lifted off the bar under it", () => {
    assert.deepEqual(splitBar(3, 0, true), {
      earned: 0,
      gap: 0,
      staked: 3,
      lift: 0,
    });
    assert.deepEqual(splitBar(2, 1, true), {
      earned: 0,
      gap: 0,
      staked: 2,
      lift: 0,
    });
  });

  test("a bar too low for two parts is the staked part alone", () => {
    /*- 4 pixels on another bar: 2 above the gap under it, which is no
        room for a gap between two parts. */
    assert.deepEqual(splitBar(4, 1, true), {
      earned: 0,
      gap: 0,
      staked: 2,
      lift: 2,
    });
  });

  test("a bar of some height is drawn a pixel high at least", () => {
    assert.deepEqual(splitBar(0.3, 0, false), {
      earned: 0,
      gap: 0,
      staked: 1,
      lift: 0,
    });
  });

  test("a bar of no height has no parts", () => {
    const nothing = { earned: 0, gap: 0, staked: 0, lift: 0 };
    assert.deepEqual(splitBar(0, 0, false), nothing);
    assert.deepEqual(splitBar(0, 5, true), nothing);
    assert.deepEqual(splitBar(-2, 1, true), nothing);
    assert.deepEqual(splitBar(Number.NaN, 1, false), nothing);
  });

  test("the parts and the gaps of a bar of a pixel or more add up to its height", () => {
    const bars: ReadonlyArray<readonly [number, number, boolean]> = [
      [100, 30, false],
      [100, 30, true],
      [100, 0.5, true],
      [12, 0.2, true],
      [7.5, 2.25, false],
      [4, 1, true],
      [1, 0, false],
    ];
    for (const [height, earned, lifted] of bars) {
      const split = splitBar(height, earned, lifted);
      assert.equal(
        split.earned + split.gap + split.staked + split.lift,
        height,
        `a bar of ${height} pixels`,
      );
    }
  });
});
