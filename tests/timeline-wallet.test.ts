/**
 * Tests for what the timeline of a wallet's stakes draws
 * (`app/staking/ui/stake-timeline.ts`): the note under its title, the
 * bars and the pins of a draw, what the axes show, and how a stake is
 * found again at the next draw.
 *
 * The rule: each stake is a bar over its days, as high as its tokens
 * with what it earned in the staked token on top. Stakes that are
 * staked at the same time stand on each other, the oldest at the
 * bottom. The days of an open stake that are still to come are a piece
 * of their own. What a stake earned in another token is a pin at the
 * end of its bar.
 *
 * Three stakes are drawn at the chain's clock, 2026-12-25 12:00 UTC:
 * one that was unstaked, one whose lock-up is over, and one that is
 * still locked.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { drawnStakes } from "../app/staking/ui/stake-facts.ts";
import {
  barsOf,
  buttonsOf,
  frameOf,
  noteOf,
  placeOf,
  shownOf,
  type Shown,
} from "../app/staking/ui/stake-timeline.ts";
import type { Bar } from "../app/staking/ui/timeline-chart.ts";
import type { PoolView, StakeSpanView } from "../lib/staking/view-types.ts";
import {
  STAKED_TEXT,
  TIED,
  cents,
  gofurs,
  marksOf,
  poolOf,
  pricesToday,
  sol,
  stakeOf,
} from "./helpers/timeline-stakes.ts";

/** The chain's clock: 2026-12-25 12:00 UTC. */
const NOW = Date.UTC(2026, 11, 25, 12);

/** When the first stake was made: 2026-09-01 00:00 UTC. */
const SEP_1 = Date.UTC(2026, 8, 1);

/** When the second stake was made: 2026-10-01 00:00 UTC. */
const OCT_1 = Date.UTC(2026, 9, 1);

/** When the first stake was unstaked: 2026-10-11 00:00 UTC. */
const OCT_11 = Date.UTC(2026, 9, 11);

/** When the third stake was made: 2026-12-05 12:00 UTC. */
const DEC_5 = Date.UTC(2026, 11, 5, 12);

/** When the third stake's lock-up ends: 2027-01-04 12:00 UTC. */
const JAN_4 = Date.UTC(2027, 0, 4, 12);

/** The pool: it pays the staked token, and SOL. */
const POOL = poolOf([gofurs(), sol()]);

/** Today's prices. */
const PRICES = pricesToday();

/**
 * Stake 1: 2 tokens, unstaked after 40 days. It was paid 0.5 of the
 * staked token and 0.003 SOL.
 */
const PAST = stakeOf(0, SEP_1, {
  open: false,
  endedAt: OCT_11,
  paid: ["500000", "3000000"],
});

/**
 * Stake 2: 3 tokens, its lock-up over on 2026-10-31 and still staked.
 * It may claim 0.25 of the staked token.
 */
const UNLOCKED = stakeOf(1, OCT_1, {
  amount: "3000000",
  claimable: ["250000", "0"],
});

/** Stake 3: 2 tokens, still locked. It may claim 0.001 SOL. */
const LOCKED = stakeOf(2, DEC_5, { claimable: ["0", "1000000"] });

/** The first sentences of the note under the chart's title. */
const NOTE =
  "Each bar is one stake over its days: the tokens staked, with what " +
  "they earned on top. No reward is projected, since the pool " +
  "schedules none.";

/** What the note says of the pins, in a pool that pays SOL too. */
const PIN_NOTE = "A pin at a bar's end is the SOL its stake earned.";

/** The note's last sentence: which prices the values use. */
const USD_NOTE =
  "Values in US dollars use today's prices, for past, present and " +
  "future days alike.";

/**
 * Makes a stake as it is before the wallet's past transactions are
 * read: what it was paid is not known.
 *
 * @param stake - The stake.
 * @returns The stake, its payments unread.
 */
function unread(stake: StakeSpanView): StakeSpanView {
  return { ...stake, paid: null, claims: null };
}

/**
 * Works out what the chart shows for some stakes.
 *
 * @param stakes - The wallet's stakes, oldest first.
 * @param pool - The pool.
 * @returns What the chart shows.
 */
function shownFor(
  stakes: ReadonlyArray<StakeSpanView> = [PAST, UNLOCKED, LOCKED],
  pool: PoolView = POOL,
): Shown {
  return shownOf({ pool, stakes, now: NOW, prices: PRICES }, marksOf(pool));
}

/**
 * Lists the bars of one stake.
 *
 * @param shown - What the chart shows.
 * @param stake - The stake's place among the stakes.
 * @returns The bars of the stake's pieces, in order of time.
 */
function barsOfStake(shown: Shown, stake: number): Array<Bar> {
  return barsOf(shown).filter((_bar, at) => shown.pieces[at]?.span === stake);
}

describe("noteOf", () => {
  test("the note says what a bar is, that no reward is projected, and which prices the values use", () => {
    const pool = poolOf([gofurs()]);
    assert.equal(
      noteOf(drawnStakes(pool, [UNLOCKED], NOW, PRICES)),
      `${NOTE} ${USD_NOTE}`,
    );
  });

  test("a pool that pays another token has a sentence on the pins", () => {
    const drawn = drawnStakes(POOL, [PAST, UNLOCKED], NOW, PRICES);
    assert.equal(noteOf(drawn), `${NOTE} ${PIN_NOTE} ${USD_NOTE}`);
  });

  test("while some stakes' past is not read, the note says what the chart shows of those", () => {
    const drawn = drawnStakes(POOL, [PAST, unread(UNLOCKED)], NOW, PRICES);
    assert.equal(
      noteOf(drawn),
      `${NOTE} ${PIN_NOTE} What some of the stakes were paid is not read ` +
        "yet: of those, the chart shows only what the open ones may " +
        "claim now. " +
        USD_NOTE,
    );
  });

  test("while no stake's past is read, the note says the chart shows only what may be claimed now", () => {
    const drawn = drawnStakes(
      POOL,
      [unread(UNLOCKED), unread(LOCKED)],
      NOW,
      PRICES,
    );
    assert.equal(
      noteOf(drawn),
      `${NOTE} ${PIN_NOTE} What the stakes were paid is not read yet, so ` +
        `the chart shows only what they may claim now. ${USD_NOTE}`,
    );
  });

  test("with no stakes the note says nothing of what is not read", () => {
    assert.equal(
      noteOf(drawnStakes(POOL, [], NOW, PRICES)),
      `${NOTE} ${PIN_NOTE} ${USD_NOTE}`,
    );
  });
});

describe("shownOf, of a wallet's stakes", () => {
  test("each stake has its days, and a height of its tokens with what it earned in them", () => {
    /*- The unstaked stake ends at its unstake, and the unlocked one at
        today. Only the locked one has days to come: from today on. */
    assert.deepEqual(shownFor().spans, [
      { from: SEP_1, to: OCT_11, plannedFrom: OCT_11, height: 2.5, rank: 0 },
      { from: OCT_1, to: NOW, plannedFrom: NOW, height: 3.25, rank: 1 },
      { from: DEC_5, to: JAN_4, plannedFrom: NOW, height: 2, rank: 2 },
    ]);
  });

  test("a younger stake stands on an older one while both are staked, and on the axis afterward", () => {
    const { pieces } = shownFor();
    assert.deepEqual(
      pieces.filter((piece) => piece.span === 0),
      [{ span: 0, from: SEP_1, to: OCT_11, base: 0, planned: false }],
    );
    assert.deepEqual(
      pieces.filter((piece) => piece.span === 1),
      [
        { span: 1, from: OCT_1, to: OCT_11, base: 2.5, planned: false },
        { span: 1, from: OCT_11, to: NOW, base: 0, planned: false },
      ],
    );
  });

  test("the days of a locked stake that are still to come are a piece of their own", () => {
    assert.deepEqual(
      shownFor().pieces.filter((piece) => piece.span === 2),
      [
        { span: 2, from: DEC_5, to: NOW, base: 3.25, planned: false },
        { span: 2, from: NOW, to: JAN_4, base: 0, planned: true },
      ],
    );
  });

  test("a stake that earned in the other token has a pin at its bar's end, the highest pin first", () => {
    assert.deepEqual(shownFor().pins, [
      { span: 0, at: OCT_11, height: 0.003 },
      { span: 2, at: JAN_4, height: 0.001 },
    ]);
  });

  test("a pin counts in the other token's own decimal places", () => {
    /*- 150 of the token's smallest unit, of which a whole token has a
        hundred. */
    const paid = { ...PAST, paid: ["0", "150"] };
    const shown = shownFor([paid], poolOf([gofurs(), cents()]));
    assert.deepEqual(shown.pins, [{ span: 0, at: OCT_11, height: 1.5 }]);
  });

  test("a pool that pays no other token has no pin", () => {
    assert.deepEqual(shownFor([PAST], poolOf([gofurs()])).pins, []);
    assert.deepEqual(shownFor([PAST], poolOf([])).pins, []);
  });

  test("the stakes are named, and their amounts written, as the timeline does", () => {
    const shown = shownFor();
    assert.equal(shown.drawn.now, NOW);
    assert.deepEqual(
      shown.drawn.stakes.map((facts) => facts.name),
      [
        "Stake 1, Staked 2026-09-01",
        "Stake 2, Staked 2026-10-01",
        "Stake 3, Staked 2026-12-05",
      ],
    );
    assert.equal(shown.words.staked(1_234_567n), `${STAKED_TEXT}${TIED}1.23`);
    assert.equal(shown.words.other(420n), `0.00000042${TIED}SOL`);
  });

  test("no stakes give nothing to draw", () => {
    const shown = shownFor([]);
    assert.deepEqual(shown.spans, []);
    assert.deepEqual(shown.pieces, []);
    assert.deepEqual(shown.pins, []);
    assert.deepEqual(barsOf(shown), []);
  });
});

describe("barsOf, of a wallet", () => {
  test("each piece is a bar of its stake's tokens, with what the stake earned on top", () => {
    const shown = shownFor();
    assert.deepEqual(barsOfStake(shown, 0), [
      {
        from: SEP_1,
        to: OCT_11,
        base: 0,
        staked: 2,
        earned: 0.5,
        planned: false,
      },
    ]);
    assert.deepEqual(barsOfStake(shown, 1), [
      {
        from: OCT_1,
        to: OCT_11,
        base: 2.5,
        staked: 3,
        earned: 0.25,
        planned: false,
      },
      {
        from: OCT_11,
        to: NOW,
        base: 0,
        staked: 3,
        earned: 0.25,
        planned: false,
      },
    ]);
    assert.deepEqual(barsOfStake(shown, 2), [
      {
        from: DEC_5,
        to: NOW,
        base: 3.25,
        staked: 2,
        earned: 0,
        planned: false,
      },
      { from: NOW, to: JAN_4, base: 0, staked: 2, earned: 0, planned: true },
    ]);
  });

  test("there is a bar for each piece, in the pieces' order", () => {
    const shown = shownFor();
    assert.deepEqual(
      barsOf(shown).map((bar) => [bar.from, bar.to, bar.base, bar.planned]),
      shown.pieces.map((piece) => [
        piece.from,
        piece.to,
        piece.base,
        piece.planned,
      ]),
    );
    assert.equal(shown.pieces.length, 5);
  });

  test("an unstaked stake whose payments are not known has no top part and no pin", () => {
    const shown = shownFor([{ ...unread(PAST), endedAt: null }]);
    assert.deepEqual(
      barsOf(shown).map((bar) => [bar.staked, bar.earned]),
      [[2, 0]],
    );
    assert.deepEqual(shown.pins, []);
  });

  test("what a stake may claim now is its top part while its past is not read", () => {
    const shown = shownFor([unread(UNLOCKED)]);
    assert.deepEqual(barsOf(shown), [
      {
        from: OCT_1,
        to: NOW,
        base: 0,
        staked: 3,
        earned: 0.25,
        planned: false,
      },
    ]);
  });
});

describe("frameOf, of a wallet", () => {
  test("the axis of days runs from the first stake's start to the end of the last bar, with clear edges", () => {
    /*- 125.5 days, and 4% of them clear at each end: 5.02 days. */
    assert.deepEqual(frameOf(shownFor()).range, {
      min: SEP_1 - 433_728_000,
      max: JAN_4 + 433_728_000,
    });
  });

  test("today is on the axis of days when every stake ended before it", () => {
    /*- 115.5 days from the stake's start to today: 4.62 days clear. */
    assert.deepEqual(frameOf(shownFor([PAST])).range, {
      min: SEP_1 - 399_168_000,
      max: NOW + 399_168_000,
    });
  });

  test("the axis of tokens reaches the top of the highest stack of bars", () => {
    /*- The second stake, 3.25 high, on the first, 2.5 high. */
    assert.equal(frameOf(shownFor()).top, 5.75);
  });

  test("the other token's axis is named for what the pins stand for, and reaches the highest pin", () => {
    assert.deepEqual(frameOf(shownFor()).other, {
      title: "$sol Earned",
      top: 0.003,
    });
  });

  test("while no stake's past is read, the other token's axis says the pins are what may be claimed now", () => {
    const shown = shownFor([unread(UNLOCKED), unread(LOCKED)]);
    assert.deepEqual(frameOf(shown).other, {
      title: "$sol to Claim Now",
      top: 0.001,
    });
  });

  test("with no pin there is no axis for the other token", () => {
    assert.equal(frameOf(shownFor([UNLOCKED])).other, null);
    assert.equal(frameOf(shownFor([PAST], poolOf([gofurs()]))).other, null);
  });
});

describe("buttonsOf", () => {
  test("each stake has a button with its name, in the stakes' order", () => {
    assert.deepEqual(
      buttonsOf(shownFor().drawn).map(({ name, ended }) => [name, ended]),
      [
        ["Stake 1, Staked 2026-09-01", true],
        ["Stake 2, Staked 2026-10-01", false],
        ["Stake 3, Staked 2026-12-05", false],
      ],
    );
    assert.deepEqual(buttonsOf(shownFor([]).drawn), []);
  });

  test("a stake that is unstaked between two draws changes its button", () => {
    const since = { ...UNLOCKED, open: false, endedAt: NOW };
    const [before] = buttonsOf(shownFor([UNLOCKED]).drawn);
    const [after] = buttonsOf(shownFor([since]).drawn);
    assert.equal(before?.key, after?.key);
    assert.deepEqual([before?.ended, after?.ended], [false, true]);
  });

  test("a button stays as it is while only the stake's figures change", () => {
    const since = { ...LOCKED, claimable: ["5", "2000000"] };
    assert.deepEqual(
      buttonsOf(shownFor([since]).drawn),
      buttonsOf(shownFor([LOCKED]).drawn),
    );
  });
});

describe("placeOf", () => {
  test("a stake is found again by its receipt and the moment it was made", () => {
    assert.equal(placeOf(UNLOCKED, shownFor().drawn), 1);
    assert.equal(
      placeOf(PAST, drawnStakes(POOL, [LOCKED, PAST], NOW, PRICES)),
      1,
    );
  });

  test("a stake whose figures changed since is the same stake", () => {
    const since = { ...LOCKED, open: false, endedAt: NOW, amount: "1" };
    assert.equal(placeOf(since, shownFor().drawn), 2);
  });

  test("a later stake that uses the receipt again is another stake", () => {
    const again = stakeOf(1, OCT_11);
    assert.equal(again.receipt, UNLOCKED.receipt);
    assert.equal(placeOf(again, shownFor().drawn), null);
  });

  test("a stake that is no longer among the stakes has no place", () => {
    assert.equal(
      placeOf(PAST, drawnStakes(POOL, [UNLOCKED], NOW, PRICES)),
      null,
    );
  });

  test("no stake has no place", () => {
    assert.equal(placeOf(undefined, shownFor().drawn), null);
  });
});
