/**
 * Tests for the days of the two stake timelines
 * (`app/staking/ui/timeline-layout.ts`): the stretches of time the
 * pool's timeline sums its stakes over, the span an axis of days
 * shows, where that axis has its marks, and how a mark and a day are
 * written.
 *
 * Every day is a day in UTC, whatever the time zone of the machine.
 * Each expected figure is worked by hand from the rule, in the test
 * that holds it.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  dayText,
  dayTicks,
  monthStarts,
  stretchAt,
  stretchesOf,
  tickText,
  timeRange,
  type Counted,
  type Stretch,
  type TickStep,
} from "../app/staking/ui/timeline-layout.ts";
import { DAY } from "./helpers/timeline-stakes.ts";

/** Marks a day apart. */
const DAYS: TickStep = { unit: "day", every: 1 };

/** Marks a week apart. */
const WEEKS: TickStep = { unit: "day", every: 7 };

/** Marks a month apart. */
const MONTHS: TickStep = { unit: "month", every: 1 };

/** Marks a quarter of a year apart. */
const QUARTERS: TickStep = { unit: "month", every: 3 };

/** Marks a year apart. */
const YEARS: TickStep = { unit: "month", every: 12 };

/**
 * Names a moment in UTC.
 *
 * @param year - The year.
 * @param month - The month, from 1 for January.
 * @param day - The day of the month.
 * @param hour - The hour of the day; midnight when omitted.
 * @returns The moment, in milliseconds since 1970.
 */
function utc(year: number, month: number, day: number, hour = 0): number {
  return Date.UTC(year, month - 1, day, hour);
}

/**
 * Makes a stake as the pool's timeline sums it. Its times are counted
 * in days from the first stake: the layout only compares them.
 *
 * @param from - When it was made.
 * @param to - When it stops counting.
 * @param amounts - What it adds to each sum.
 * @returns The stake.
 */
function counted(
  from: number,
  to: number,
  amounts: ReadonlyArray<bigint>,
): Counted {
  return { from, to, amounts };
}

describe("stretchesOf", () => {
  test("time is cut where a stake starts or ends, and each stretch sums the stakes staked in it", () => {
    /*- Three stakes, listed out of order: days 0 to 10, days 4 to 20
        and days 4 to 10. Today, day 7, cuts time too. */
    const stretches = stretchesOf(
      [
        counted(4, 20, [3n, 2n]),
        counted(0, 10, [5n, 1n]),
        counted(4, 10, [1n, 0n]),
      ],
      [7],
    );
    assert.deepEqual(stretches, [
      { from: 0, to: 4, stakes: 1, sums: [5n, 1n] },
      { from: 4, to: 7, stakes: 3, sums: [9n, 3n] },
      { from: 7, to: 10, stakes: 3, sums: [9n, 3n] },
      { from: 10, to: 20, stakes: 1, sums: [3n, 2n] },
    ]);
  });

  test("a stake that starts when another ends takes its place in the next stretch", () => {
    const stretches = stretchesOf(
      [counted(0, 10, [5n, 1n]), counted(10, 15, [2n, 2n])],
      [],
    );
    assert.deepEqual(stretches, [
      { from: 0, to: 10, stakes: 1, sums: [5n, 1n] },
      { from: 10, to: 15, stakes: 1, sums: [2n, 2n] },
    ]);
  });

  test("the time between two stakes is a stretch with no stake, so that none is left out", () => {
    const stretches = stretchesOf(
      [counted(0, 10, [5n, 1n]), counted(12, 15, [2n, 0n])],
      [],
    );
    assert.deepEqual(stretches, [
      { from: 0, to: 10, stakes: 1, sums: [5n, 1n] },
      { from: 10, to: 12, stakes: 0, sums: [0n, 0n] },
      { from: 12, to: 15, stakes: 1, sums: [2n, 0n] },
    ]);
  });

  test("a moment given beside the stakes cuts time, even outside every stake", () => {
    const stretches = stretchesOf([counted(0, 10, [5n, 1n])], [-5, 30]);
    assert.deepEqual(stretches, [
      { from: -5, to: 0, stakes: 0, sums: [0n, 0n] },
      { from: 0, to: 10, stakes: 1, sums: [5n, 1n] },
      { from: 10, to: 30, stakes: 0, sums: [0n, 0n] },
    ]);
  });

  test("a stake that counts for no time is left out, and cuts nothing", () => {
    const stretches = stretchesOf(
      [
        counted(0, 10, [5n, 1n]),
        counted(5, 5, [100n, 100n]),
        counted(9, 8, [50n, 50n]),
      ],
      [],
    );
    assert.deepEqual(stretches, [
      { from: 0, to: 10, stakes: 1, sums: [5n, 1n] },
    ]);
  });

  test("no stakes have no stretches", () => {
    assert.deepEqual(stretchesOf([], []), []);
    assert.deepEqual(stretchesOf([], [7]), []);
  });

  test("two moments with no stake between them are one stretch with nothing to sum", () => {
    assert.deepEqual(stretchesOf([], [9, 3]), [
      { from: 3, to: 9, stakes: 0, sums: [] },
    ]);
  });
});

describe("stretchAt", () => {
  /** Four stretches side by side, from day 0 to day 20. */
  const stretches: ReadonlyArray<Stretch> = [
    { from: 0, to: 4, stakes: 1, sums: [5n] },
    { from: 4, to: 7, stakes: 3, sums: [9n] },
    { from: 7, to: 10, stakes: 3, sums: [9n] },
    { from: 10, to: 20, stakes: 1, sums: [3n] },
  ];

  test("a moment inside a stretch finds it", () => {
    assert.equal(stretchAt(stretches, 3.9), stretches[0]);
    assert.equal(stretchAt(stretches, 6), stretches[1]);
    assert.equal(stretchAt(stretches, 8.5), stretches[2]);
    assert.equal(stretchAt(stretches, 19.5), stretches[3]);
  });

  test("the moment a stretch starts belongs to it, and the moment it ends to the next", () => {
    assert.equal(stretchAt(stretches, 0), stretches[0]);
    assert.equal(stretchAt(stretches, 4), stretches[1]);
    assert.equal(stretchAt(stretches, 7), stretches[2]);
    assert.equal(stretchAt(stretches, 10), stretches[3]);
  });

  test("a moment outside every stretch finds none", () => {
    assert.equal(stretchAt(stretches, -1), undefined);
    assert.equal(stretchAt(stretches, 20), undefined);
    assert.equal(stretchAt(stretches, 25), undefined);
  });

  test("no stretches hold no moment", () => {
    assert.equal(stretchAt([], 5), undefined);
  });
});

describe("timeRange", () => {
  test("the axis keeps 4% of the span clear at each end", () => {
    /*- 4% of 25 days is a day, and 4% of 100 days is four. */
    assert.deepEqual(timeRange(utc(2026, 1, 1), utc(2026, 1, 26)), {
      min: utc(2025, 12, 31),
      max: utc(2026, 1, 27),
    });
    assert.deepEqual(timeRange(utc(2026, 1, 1), utc(2026, 4, 11)), {
      min: utc(2025, 12, 28),
      max: utc(2026, 4, 15),
    });
  });

  test("a single moment gets two days around it, and their 4% at each end", () => {
    /*- A day at each side, and 4% of two days more: 1.08 days, which
        are 93,312,000 milliseconds. */
    const moment = utc(2026, 12, 25, 12);
    assert.deepEqual(timeRange(moment, moment), {
      min: moment - 93_312_000,
      max: moment + 93_312_000,
    });
  });

  test("a span shorter than two days lies in the middle of two days", () => {
    /*- One day: half a day more at each side, and 4% of two days:
        0.58 of a day, which is 50,112,000 milliseconds. */
    const from = utc(2026, 12, 25, 12);
    const to = from + DAY;
    assert.deepEqual(timeRange(from, to), {
      min: from - 50_112_000,
      max: to + 50_112_000,
    });
  });

  test("a span of two days is kept as it is, with its 4% at each end", () => {
    const from = utc(2026, 12, 25);
    assert.deepEqual(timeRange(from, from + 2 * DAY), {
      min: from - 6_912_000,
      max: from + 2 * DAY + 6_912_000,
    });
  });
});

describe("dayTicks", () => {
  test("an axis with room for every day is marked at the start of each day", () => {
    /*- Three days over 600 pixels: 200 pixels a day, and a day's mark
        needs 105. */
    assert.deepEqual(dayTicks(utc(2026, 12, 23), utc(2026, 12, 26), 600), {
      step: DAYS,
      at: [
        utc(2026, 12, 23),
        utc(2026, 12, 24),
        utc(2026, 12, 25),
        utc(2026, 12, 26),
      ],
    });
  });

  test("the marks stand at midnight in UTC, not where the axis starts", () => {
    const ticks = dayTicks(utc(2026, 12, 23, 6), utc(2026, 12, 25, 18), 600);
    assert.deepEqual(ticks, {
      step: DAYS,
      at: [utc(2026, 12, 24), utc(2026, 12, 25)],
    });
  });

  test("the axis of a single moment is marked at the two midnights around it", () => {
    const moment = utc(2026, 12, 25, 12);
    const range = timeRange(moment, moment);
    assert.deepEqual(dayTicks(range.min, range.max, 300), {
      step: DAYS,
      at: [utc(2026, 12, 25), utc(2026, 12, 26)],
    });
  });

  test("six weeks over 714 pixels are marked every week, on its Monday", () => {
    /*- 17 pixels a day: marks 4 days apart would be 68 pixels apart,
        too close for the 105 a day's mark needs, and a week's are 119
        apart. 2026-11-01 is a Sunday. */
    const ticks = dayTicks(utc(2026, 11, 1), utc(2026, 12, 13), 714);
    assert.deepEqual(ticks, {
      step: WEEKS,
      at: [
        utc(2026, 11, 2),
        utc(2026, 11, 9),
        utc(2026, 11, 16),
        utc(2026, 11, 23),
        utc(2026, 11, 30),
        utc(2026, 12, 7),
      ],
    });
    for (const at of ticks.at) {
      assert.equal(new Date(at).getUTCDay(), 1, "a Monday");
    }
  });

  test("a year over 1,000 pixels is marked at the start of each month", () => {
    /*- The shortest month, February, is 28 of 365 days: 77 pixels,
        and a month's mark needs 75. */
    const ticks = dayTicks(utc(2026, 1, 1), utc(2027, 1, 1), 1000);
    assert.deepEqual(ticks.step, MONTHS);
    assert.deepEqual(ticks.at, [
      utc(2026, 1, 1),
      utc(2026, 2, 1),
      utc(2026, 3, 1),
      utc(2026, 4, 1),
      utc(2026, 5, 1),
      utc(2026, 6, 1),
      utc(2026, 7, 1),
      utc(2026, 8, 1),
      utc(2026, 9, 1),
      utc(2026, 10, 1),
      utc(2026, 11, 1),
      utc(2026, 12, 1),
      utc(2027, 1, 1),
    ]);
  });

  test("two years over 640 pixels are marked every quarter: January, April, July and October", () => {
    /*- 24 months are more marks than 640 pixels hold at 75 each. The
        axis starts in the middle of a quarter, so its first mark is
        the start of the next one. */
    const ticks = dayTicks(utc(2025, 2, 15), utc(2027, 2, 15), 640);
    assert.deepEqual(ticks, {
      step: QUARTERS,
      at: [
        utc(2025, 4, 1),
        utc(2025, 7, 1),
        utc(2025, 10, 1),
        utc(2026, 1, 1),
        utc(2026, 4, 1),
        utc(2026, 7, 1),
        utc(2026, 10, 1),
        utc(2027, 1, 1),
      ],
    });
  });

  test("four years on a narrow page are marked at the start of each year", () => {
    /*- 300 pixels hold 5 marks of 75 pixels: half years would be 8
        marks. A year's mark needs 60. */
    const ticks = dayTicks(utc(2024, 11, 1), utc(2028, 12, 1), 300);
    assert.deepEqual(ticks, {
      step: YEARS,
      at: [utc(2025, 1, 1), utc(2026, 1, 1), utc(2027, 1, 1), utc(2028, 1, 1)],
    });
  });

  test("ten years on a narrow page are marked every other year", () => {
    /*- 320 pixels hold 6 marks of 60 pixels, and ten years would be
        ten marks. */
    const ticks = dayTicks(utc(2021, 6, 1), utc(2031, 6, 1), 320);
    assert.deepEqual(ticks, {
      step: { unit: "month", every: 24 },
      at: [
        utc(2022, 1, 1),
        utc(2024, 1, 1),
        utc(2026, 1, 1),
        utc(2028, 1, 1),
        utc(2030, 1, 1),
      ],
    });
  });

  test("one mark alone has room on any axis that has a width", () => {
    const ticks = dayTicks(utc(2026, 12, 24, 6), utc(2026, 12, 25, 6), 100);
    assert.deepEqual(ticks, { step: DAYS, at: [utc(2026, 12, 25)] });
  });

  test("an axis of no width has no marks", () => {
    const ticks = dayTicks(utc(2026, 12, 23), utc(2026, 12, 26), 0);
    assert.deepEqual(ticks.at, []);
  });

  test("a span of thousands of years has no marks: no step fits", () => {
    const ticks = dayTicks(utc(1970, 1, 1), utc(6970, 1, 1), 100);
    assert.deepEqual(ticks, {
      step: { unit: "month", every: 1200 },
      at: [],
    });
  });
});

describe("tickText", () => {
  test("the first mark of days names its year, and the marks after it do not", () => {
    assert.equal(tickText(utc(2026, 12, 23), DAYS, null), "Dec 23, 2026");
    assert.equal(
      tickText(utc(2026, 12, 24), DAYS, utc(2026, 12, 23)),
      "Dec 24",
    );
  });

  test("the first mark of a later year names that year", () => {
    assert.equal(
      tickText(utc(2027, 1, 1), DAYS, utc(2026, 12, 31)),
      "Jan 1, 2027",
    );
    assert.equal(
      tickText(utc(2027, 1, 4), WEEKS, utc(2026, 12, 28)),
      "Jan 4, 2027",
    );
    assert.equal(
      tickText(utc(2027, 1, 1), MONTHS, utc(2026, 12, 1)),
      "Jan 2027",
    );
  });

  test("a mark of months is its month, with its year on the first", () => {
    assert.equal(tickText(utc(2026, 11, 1), MONTHS, null), "Nov 2026");
    assert.equal(tickText(utc(2026, 12, 1), MONTHS, utc(2026, 11, 1)), "Dec");
    assert.equal(tickText(utc(2025, 4, 1), QUARTERS, null), "Apr 2025");
    assert.equal(tickText(utc(2025, 7, 1), QUARTERS, utc(2025, 4, 1)), "Jul");
  });

  test("a mark of years is its year alone", () => {
    assert.equal(tickText(utc(2027, 1, 1), YEARS, null), "2027");
    assert.equal(tickText(utc(2028, 1, 1), YEARS, utc(2027, 1, 1)), "2028");
    assert.equal(
      tickText(utc(2030, 1, 1), { unit: "month", every: 60 }, null),
      "2030",
    );
  });

  test("a mark is written in UTC, whatever the machine's time zone", () => {
    /*- An hour either side of the turn of the year, in UTC. */
    const before = Date.UTC(2026, 11, 31, 23);
    const after = Date.UTC(2027, 0, 1, 1);
    assert.equal(tickText(before, DAYS, null), "Dec 31, 2026");
    assert.equal(tickText(after, DAYS, before), "Jan 1, 2027");
    assert.equal(tickText(after, MONTHS, before), "Jan 2027");
    assert.equal(tickText(after, YEARS, before), "2027");
  });
});

describe("dayText", () => {
  test("a day is written with its month and its year", () => {
    assert.equal(dayText(utc(2026, 3, 5)), "Mar 5, 2026");
    assert.equal(dayText(utc(2024, 11, 25, 15)), "Nov 25, 2024");
  });

  test("a day lasts from midnight to midnight in UTC", () => {
    const lastMoment = Date.UTC(2026, 2, 5, 23, 59, 59, 999);
    assert.equal(dayText(lastMoment), "Mar 5, 2026");
    assert.equal(dayText(lastMoment + 1), "Mar 6, 2026");
  });
});

describe("monthStarts", () => {
  test("each month that begins in the span is listed, the earliest first", () => {
    assert.deepEqual(monthStarts(utc(2026, 1, 15), utc(2026, 3, 20)), [
      utc(2026, 2, 1),
      utc(2026, 3, 1),
    ]);
  });

  test("a month that begins at either end of the span is listed", () => {
    assert.deepEqual(monthStarts(utc(2026, 2, 1), utc(2026, 4, 1)), [
      utc(2026, 2, 1),
      utc(2026, 3, 1),
      utc(2026, 4, 1),
    ]);
  });

  test("the months run on over the end of a year", () => {
    assert.deepEqual(monthStarts(utc(2026, 11, 20), utc(2027, 2, 10)), [
      utc(2026, 12, 1),
      utc(2027, 1, 1),
      utc(2027, 2, 1),
    ]);
  });

  test("a span inside one month has no start of a month", () => {
    assert.deepEqual(monthStarts(utc(2026, 2, 2), utc(2026, 2, 28)), []);
  });

  test("a span that ends before it starts has none", () => {
    assert.deepEqual(monthStarts(utc(2026, 6, 1), utc(2026, 1, 1)), []);
  });
});
