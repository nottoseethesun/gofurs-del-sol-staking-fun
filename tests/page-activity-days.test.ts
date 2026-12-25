/**
 * Tests of the days of the staking activity map
 * (`app/staking/ui/activity-days.ts`): which days a view shows, how
 * they fall into weeks and months, and which step a day's count is.
 *
 * A day is a day in UTC, numbered from 1970-01-01, whatever zone the
 * machine is in. The map shows the last twelve months or one calendar
 * year, a week to a column with its Sunday first, and gives a square
 * only to a day the count covers.
 *
 * Every expected number is worked out by hand from the calendar.
 * 2024-01-01 is day 19,723: 54 years of 365 days, and 13 leap days.
 * It was a Monday, and 2024 is a leap year.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  DAY_MS,
  WEEK,
  WEEKDAYS,
  boundsOf,
  dateText,
  dayName,
  dayNumber,
  spanText,
  spansOf,
  stepOf,
  stepText,
  totalText,
  transactionsText,
  viewOf,
  weekdayOf,
  type ActivityView,
  type DaySquare,
} from "../app/staking/ui/activity-days.ts";
import type { PoolActivity } from "../lib/staking/history.ts";

/** 2024-01-01, a Monday: 54 * 365 + 13 days after 1970-01-01. */
const NEW_YEAR_2024 = 19_723;

/** 2024-02-29, a Thursday: 31 + 28 days into the year. */
const LEAP_DAY = NEW_YEAR_2024 + 59;

/** 2024-12-31, a Tuesday: the 366th day of the year. */
const LAST_OF_2024 = NEW_YEAR_2024 + 365;

/** 2025-02-03, a Monday: 31 + 3 days after the last day of 2024. */
const FEB_3_2025 = LAST_OF_2024 + 34;

/** The steps of a history whose busiest day had 124 transactions. */
const BOUNDS: ReadonlyArray<number> = [1, 4, 12, 38];

/**
 * Makes up the pool's transactions by day.
 *
 * @param from - The first day the count covers.
 * @param to - The last day it covers.
 * @param counts - The transactions of each day that had one.
 * @returns The count, as the server gives it.
 */
function activity(
  from: string,
  to: string,
  counts: Readonly<Record<string, number>> = {},
): PoolActivity {
  return {
    days: Object.entries(counts).map(([day, transactions]) => ({
      day,
      transactions,
    })),
    from,
    to,
    complete: true,
    readAt: 0,
  };
}

/**
 * A history from 2023-11-20 to 2025-02-03, with a transaction on each
 * side of two year's ends, and on the leap day.
 */
const HISTORY = activity("2023-11-20", "2025-02-03", {
  "2023-12-31": 9,
  "2024-01-01": 1,
  "2024-02-29": 4,
  "2024-12-31": 124,
  "2025-01-01": 7,
});

/**
 * Lists the squares of a view.
 *
 * @param view - The view.
 * @returns Each day that has a square, in the order of the weeks.
 */
function squaresOf(view: ActivityView): Array<DaySquare> {
  return view.weeks.flat().filter((square) => square !== null);
}

/**
 * Names the days of one week of a view.
 *
 * @param view - The view.
 * @param week - Which week, from 0.
 * @returns Each place's day, and `null` for a place with no square.
 */
function weekOf(view: ActivityView, week: number): Array<string | null> {
  return (view.weeks[week] ?? []).map((square) =>
    square === null ? null : dayName(square.at),
  );
}

/**
 * Writes the months over a view's weeks in short.
 *
 * @param view - The view.
 * @returns Such as `Jan 4, Feb 4`.
 */
function monthsOf(view: ActivityView): string {
  return view.months.map((run) => `${run.name} ${run.weeks}`).join(", ");
}

describe("dayNumber and dayName", () => {
  test("number a day by the days since 1970-01-01", () => {
    assert.equal(dayNumber("1970-01-01"), 0);
    assert.equal(dayNumber("1970-01-02"), 1);
    assert.equal(dayNumber("1969-12-31"), -1);
    assert.equal(dayNumber("2024-01-01"), NEW_YEAR_2024);
    assert.equal(dayNumber("2024-06-01"), NEW_YEAR_2024 + 152);
  });

  test("count the leap day, so that March 1 is two days after February 28", () => {
    assert.equal(dayNumber("2024-02-28"), LEAP_DAY - 1);
    assert.equal(dayNumber("2024-02-29"), LEAP_DAY);
    assert.equal(dayNumber("2024-03-01"), LEAP_DAY + 1);
    assert.equal(dayNumber("2023-03-01") - dayNumber("2023-02-28"), 1);
  });

  test("go from the last day of a year to the first of the next in one step", () => {
    assert.equal(dayNumber("2024-12-31"), LAST_OF_2024);
    assert.equal(dayNumber("2025-01-01"), LAST_OF_2024 + 1);
    assert.equal(dayNumber("2023-12-31"), NEW_YEAR_2024 - 1);
  });

  test("write a day's number back as the day", () => {
    assert.equal(dayName(0), "1970-01-01");
    assert.equal(dayName(-1), "1969-12-31");
    assert.equal(dayName(LEAP_DAY), "2024-02-29");
    assert.equal(dayName(LAST_OF_2024), "2024-12-31");
    assert.equal(dayName(LAST_OF_2024 + 1), "2025-01-01");
  });

  test("agree on every day of a leap year, in whatever zone the machine is", () => {
    assert.equal(DAY_MS, 86_400_000);
    for (let at = NEW_YEAR_2024; at <= LAST_OF_2024; at += 1) {
      assert.equal(dayNumber(dayName(at)), at, dayName(at));
    }
  });

  test("give no number for a text that is no day", () => {
    assert.ok(Number.isNaN(dayNumber("soon")));
    assert.ok(Number.isNaN(dayNumber("2024-xx-01")));
  });

  test("give no number for a day with a part missing", () => {
    for (const text of ["", "2024-06"]) {
      const at = dayNumber(text);
      assert.ok(Number.isNaN(at), `"${text}" is read as day ${at}`);
    }
  });
});

describe("weekdayOf and dateText", () => {
  test("count a week from Sunday, in seven days", () => {
    assert.equal(WEEK, 7);
    assert.equal(WEEKDAYS.length, 7);
    assert.equal(WEEKDAYS[0], "Sunday");
    assert.equal(WEEKDAYS[6], "Saturday");
  });

  test("know 1970-01-01 as a Thursday, and the days before it too", () => {
    assert.equal(weekdayOf(0), 4);
    assert.equal(weekdayOf(-1), 3);
    assert.equal(weekdayOf(-4), 0);
    assert.equal(weekdayOf(-7), 4);
  });

  test("know the days of 2024 by the calendar", () => {
    assert.equal(weekdayOf(NEW_YEAR_2024), 1);
    assert.equal(weekdayOf(LEAP_DAY), 4);
    assert.equal(weekdayOf(LAST_OF_2024), 2);
    assert.equal(weekdayOf(FEB_3_2025), 1);
  });

  test("write a day with its day of the week", () => {
    assert.equal(dateText(NEW_YEAR_2024 + 152), "Saturday 2024-06-01");
    assert.equal(dateText(LEAP_DAY), "Thursday 2024-02-29");
    assert.equal(dateText(-1), "Wednesday 1969-12-31");
  });
});

describe("spansOf", () => {
  test("offers the last twelve months, then each year the count reaches, the latest first", () => {
    assert.deepEqual(spansOf(HISTORY), ["recent", 2025, 2024, 2023]);
  });

  test("offers one year for a count that stays inside it", () => {
    const within = activity("2025-01-01", "2025-02-03");
    assert.deepEqual(spansOf(within), ["recent", 2025]);
  });

  test("offers both years of a count of two days across a year's end", () => {
    const across = activity("2024-12-31", "2025-01-01");
    assert.deepEqual(spansOf(across), ["recent", 2025, 2024]);
  });

  test("offers no year for a count that ends before it starts", () => {
    assert.deepEqual(spansOf(activity("2025-02-03", "2024-01-01")), ["recent"]);
  });

  test("offers no year for a count whose days cannot be read", () => {
    assert.deepEqual(spansOf(activity("soon", "2025-02-03")), ["recent"]);
    assert.deepEqual(spansOf(activity("2024-01-01", "soon")), ["recent"]);
  });
});

describe("boundsOf, stepOf and stepText", () => {
  /**
   * Works out the steps of a history by its busiest day.
   *
   * @param most - How many transactions that day had.
   * @returns The least count of each step.
   */
  function boundsFor(most: number): ReadonlyArray<number> {
    return boundsOf(
      activity("2024-01-01", "2024-12-31", { "2024-05-05": most }),
    );
  }

  test("divide the counts by their logarithm: 1, 4, 12 and 38 for a busiest day of 124", () => {
    /*- The fourth root of 124 is 3.34, its square root 11.14, and
        the two together 37.2. Each is rounded up. */
    assert.deepEqual(boundsFor(124), BOUNDS);
  });

  test("start a step at a power that is a whole number, and not one above it", () => {
    assert.deepEqual(boundsFor(16), [1, 2, 4, 8]);
    assert.deepEqual(boundsFor(81), [1, 3, 9, 27]);
    assert.deepEqual(boundsFor(10_000), [1, 10, 100, 1_000]);
  });

  test("keep four steps apart, each above the last, when the busiest day had few", () => {
    assert.deepEqual(boundsFor(1), [1, 2, 3, 4]);
    assert.deepEqual(boundsFor(2), [1, 2, 3, 4]);
    assert.deepEqual(
      boundsOf(activity("2024-01-01", "2024-01-01")),
      [1, 2, 3, 4],
    );
  });

  test("take the busiest day of the whole history, whatever year it is in", () => {
    assert.deepEqual(boundsOf(HISTORY), BOUNDS);
  });

  test("put a day with no transaction in step 0, and the others by their count", () => {
    const steps = [0, 1, 3, 4, 11, 12, 37, 38, 124, 5_000].map((count) =>
      stepOf(count, BOUNDS),
    );
    assert.deepEqual(steps, [0, 1, 1, 2, 2, 3, 3, 4, 4, 4]);
  });

  test("say which counts each step stands for", () => {
    const words = [1, 2, 3, 4].map((step) => stepText(step, BOUNDS));
    assert.deepEqual(words, ["1 to 3", "4 to 11", "12 to 37", "38 or more"]);
  });

  test("name a step of one count by that count alone", () => {
    const words = [1, 2, 3, 4].map((step) => stepText(step, [1, 2, 3, 4]));
    assert.deepEqual(words, ["1", "2", "3", "4 or more"]);
  });

  test("group a large count's digits in threes", () => {
    const bounds = [1, 10, 100, 1_000];
    assert.equal(stepText(3, bounds), "100 to 999");
    assert.equal(stepText(4, bounds), "1,000 or more");
  });

  test("say nothing for a step there is not", () => {
    assert.equal(stepText(0, BOUNDS), "");
    assert.equal(stepText(5, BOUNDS), "");
  });
});

describe("viewOf, for a calendar year", () => {
  test("lays a leap year out in 53 weeks, each day in its place from Sunday", () => {
    const view = viewOf(HISTORY, 2024, BOUNDS);
    const days = squaresOf(view);
    assert.equal(view.weeks.length, 53);
    assert.ok(view.weeks.every((week) => week.length === 7));
    assert.equal(days.length, 366);
    assert.deepEqual(
      days.map((square) => square.at),
      Array.from({ length: 366 }, (_day, index) => NEW_YEAR_2024 + index),
    );
    for (const week of view.weeks) {
      week.forEach((square, weekday) => {
        assert.ok(square === null || weekdayOf(square.at) === weekday);
      });
    }
  });

  test("starts on the year's first day and ends on its last, with no square for another year's days", () => {
    const view = viewOf(HISTORY, 2024, BOUNDS);
    assert.deepEqual(weekOf(view, 0), [
      null,
      "2024-01-01",
      "2024-01-02",
      "2024-01-03",
      "2024-01-04",
      "2024-01-05",
      "2024-01-06",
    ]);
    assert.deepEqual(weekOf(view, 52), [
      "2024-12-29",
      "2024-12-30",
      "2024-12-31",
      null,
      null,
      null,
      null,
    ]);
    assert.equal(view.first, NEW_YEAR_2024);
    assert.equal(view.last, LAST_OF_2024);
  });

  test("counts the transactions of the year's own days, and not those a day outside it", () => {
    const view = viewOf(HISTORY, 2024, BOUNDS);
    assert.deepEqual(view.active, [
      { at: NEW_YEAR_2024, transactions: 1, step: 1 },
      { at: LEAP_DAY, transactions: 4, step: 2 },
      { at: LAST_OF_2024, transactions: 124, step: 4 },
    ]);
    assert.equal(view.transactions, 129);
  });

  test("gives the leap day its square: a Thursday, in the ninth week", () => {
    const view = viewOf(HISTORY, 2024, BOUNDS);
    assert.deepEqual(view.weeks[8]?.[4], {
      at: LEAP_DAY,
      transactions: 4,
      step: 2,
    });
    assert.deepEqual(view.weeks[8]?.[5], {
      at: LEAP_DAY + 1,
      transactions: 0,
      step: 0,
    });
  });

  test("names each month over the weeks that end in it", () => {
    /*- The Saturdays of 2024, by month, with the year's last week,
        which ends on Tuesday December 31. */
    assert.equal(
      monthsOf(viewOf(HISTORY, 2024, BOUNDS)),
      "Jan 4, Feb 4, Mar 5, Apr 4, May 4, Jun 5, Jul 4, Aug 5, Sep 4, Oct 4, Nov 5, Dec 5",
    );
  });

  test("gives no square to a day that is yet to come", () => {
    const view = viewOf(HISTORY, 2025, BOUNDS);
    assert.equal(view.weeks.length, 53);
    assert.equal(squaresOf(view).length, 34);
    assert.equal(view.first, LAST_OF_2024 + 1);
    assert.equal(view.last, FEB_3_2025);
    assert.deepEqual(weekOf(view, 0), [
      null,
      null,
      null,
      "2025-01-01",
      "2025-01-02",
      "2025-01-03",
      "2025-01-04",
    ]);
    assert.deepEqual(weekOf(view, 5), [
      "2025-02-02",
      "2025-02-03",
      null,
      null,
      null,
      null,
      null,
    ]);
    assert.deepEqual(view.active, [
      { at: LAST_OF_2024 + 1, transactions: 7, step: 2 },
    ]);
  });

  test("gives no square to a day before the count starts", () => {
    const view = viewOf(HISTORY, 2023, BOUNDS);
    assert.equal(squaresOf(view).length, 42);
    assert.equal(view.first, dayNumber("2023-11-20"));
    assert.equal(view.last, NEW_YEAR_2024 - 1);
    assert.deepEqual(view.active, [
      { at: NEW_YEAR_2024 - 1, transactions: 9, step: 2 },
    ]);
    assert.equal(view.transactions, 9);
  });

  test("gives no square at all to a year the count does not reach", () => {
    const view = viewOf(HISTORY, 2022, BOUNDS);
    assert.equal(view.weeks.length, 53);
    assert.deepEqual(squaresOf(view), []);
    assert.equal(view.first, null);
    assert.equal(view.last, null);
    assert.deepEqual(view.active, []);
    assert.equal(view.transactions, 0);
  });
});

describe("viewOf, for the last twelve months", () => {
  test("starts the day after the same date a year earlier, and ends on the count's last day", () => {
    const view = viewOf(HISTORY, "recent", BOUNDS);
    assert.equal(view.first, dayNumber("2024-02-04"));
    assert.equal(view.last, FEB_3_2025);
    assert.equal(squaresOf(view).length, 366);
    assert.equal(view.weeks.length, 53);
    assert.deepEqual(weekOf(view, 52), [
      "2025-02-02",
      "2025-02-03",
      null,
      null,
      null,
      null,
      null,
    ]);
  });

  test("holds the transactions of both sides of the year's end", () => {
    const view = viewOf(HISTORY, "recent", BOUNDS);
    assert.deepEqual(
      view.active.map((square) => [dayName(square.at), square.transactions]),
      [
        ["2024-02-29", 4],
        ["2024-12-31", 124],
        ["2025-01-01", 7],
      ],
    );
    assert.equal(view.transactions, 135);
  });

  test("names a month twice when the twelve months start and end in it", () => {
    assert.equal(
      monthsOf(viewOf(HISTORY, "recent", BOUNDS)),
      "Feb 3, Mar 5, Apr 4, May 4, Jun 5, Jul 4, Aug 5, Sep 4, Oct 4, Nov 5, Dec 4, Jan 4, Feb 2",
    );
  });

  test("goes back from a leap day to March 1, as the year before has no such date", () => {
    const view = viewOf(activity("2020-01-01", "2024-02-29"), "recent", BOUNDS);
    assert.equal(view.first, dayNumber("2023-03-01"));
    assert.equal(view.last, LEAP_DAY);
    assert.equal(squaresOf(view).length, 366);
  });

  test("goes back over a leap day to the day itself or past it, by the date", () => {
    const toFeb28 = viewOf(
      activity("2020-01-01", "2025-02-28"),
      "recent",
      BOUNDS,
    );
    const toMar1 = viewOf(
      activity("2020-01-01", "2025-03-01"),
      "recent",
      BOUNDS,
    );
    assert.equal(toFeb28.first, LEAP_DAY);
    assert.equal(squaresOf(toFeb28).length, 366);
    assert.equal(toMar1.first, LEAP_DAY + 2);
    assert.equal(squaresOf(toMar1).length, 365);
  });

  test("goes back across the year's end from January 1", () => {
    const view = viewOf(activity("2020-01-01", "2025-01-01"), "recent", BOUNDS);
    assert.equal(view.first, NEW_YEAR_2024 + 1);
    assert.equal(view.last, LAST_OF_2024 + 1);
  });

  test("gives no square to the months before a short count starts", () => {
    const view = viewOf(activity("2024-11-11", "2025-02-03"), "recent", BOUNDS);
    assert.equal(view.first, dayNumber("2024-11-11"));
    /*- 20 days of November, December, January, and 3 of February. */
    assert.equal(squaresOf(view).length, 20 + 31 + 31 + 3);
  });
});

describe("viewOf, for a count with nothing in it", () => {
  test("shows the one day of a count that has had no transaction", () => {
    const quiet = activity("2025-02-03", "2025-02-03");
    for (const span of spansOf(quiet)) {
      const view = viewOf(quiet, span, boundsOf(quiet));
      assert.deepEqual(squaresOf(view), [
        { at: FEB_3_2025, transactions: 0, step: 0 },
      ]);
      assert.deepEqual(view.active, []);
      assert.equal(view.transactions, 0);
      assert.equal(view.first, FEB_3_2025);
      assert.equal(view.last, FEB_3_2025);
    }
  });

  test("shows no day of a count that ends before it starts", () => {
    const reversed = activity("2025-02-03", "2024-01-01", { "2024-06-01": 5 });
    const view = viewOf(reversed, "recent", BOUNDS);
    assert.deepEqual(squaresOf(view), []);
    assert.equal(view.first, null);
    assert.equal(view.last, null);
    assert.equal(view.transactions, 0);
    assert.equal(
      totalText(view, "recent"),
      "No transactions in the last 12 months",
    );
  });
});

describe("the map's words", () => {
  test("write a count of transactions", () => {
    assert.equal(transactionsText(0), "No transactions");
    assert.equal(transactionsText(1), "1 transaction");
    assert.equal(transactionsText(124), "124 transactions");
    assert.equal(transactionsText(1_234), "1,234 transactions");
  });

  test("say when a span is", () => {
    assert.equal(spanText("recent"), "in the last 12 months");
    assert.equal(spanText(2024), "in 2024");
  });

  test("sum a view up in one line", () => {
    const line = (span: "recent" | number): string =>
      totalText(viewOf(HISTORY, span, BOUNDS), span);
    assert.equal(line(2024), "129 transactions on 3 days in 2024");
    assert.equal(
      line("recent"),
      "135 transactions on 3 days in the last 12 months",
    );
    assert.equal(line(2023), "9 transactions on 1 day in 2023");
    assert.equal(line(2022), "No transactions in 2022");
  });

  test("write one transaction on one day in the singular", () => {
    const one = activity("2025-01-01", "2025-02-03", { "2025-01-15": 1 });
    assert.equal(
      totalText(viewOf(one, "recent", boundsOf(one)), "recent"),
      "1 transaction on 1 day in the last 12 months",
    );
  });

  test("group a large total's digits in threes", () => {
    const busy = activity("2025-01-01", "2025-02-03", {
      "2025-01-15": 1_200,
      "2025-01-16": 4,
    });
    assert.equal(
      totalText(viewOf(busy, 2025, boundsOf(busy)), 2025),
      "1,204 transactions on 2 days in 2025",
    );
  });

  test("say that a count with nothing in it has no transactions", () => {
    const quiet = activity("2025-02-03", "2025-02-03");
    const bounds = boundsOf(quiet);
    assert.equal(
      totalText(viewOf(quiet, "recent", bounds), "recent"),
      "No transactions in the last 12 months",
    );
    assert.equal(
      totalText(viewOf(quiet, 2025, bounds), 2025),
      "No transactions in 2025",
    );
  });
});
