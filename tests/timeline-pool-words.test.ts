/**
 * Tests for the words of the pool's timeline
 * (`app/staking/ui/pool-timeline.ts`): a stretch's tooltip, the
 * chart's table, and the summary a screen reader says for the chart.
 *
 * The chart shows the stakes that are open today. A stake counts from
 * the moment it was made to the end of its lock-up, or to today when
 * that is later, since it is still staked. So a moment before today
 * has those of today's stakes that were made by then, today has every
 * one of them, and a moment after today has those that are still
 * locked then.
 *
 * Every time is written in UTC and in local time. The tests name the
 * UTC half in full, and check the shape of the local half, which
 * depends on the machine's time zone.
 *
 * The made-up stakes are those of `helpers/timeline-pool.ts`: 2 tokens
 * whose lock-up is over, and 3 and 5 tokens that are still locked.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { Cell, Row } from "../app/staking/ui/chart-figure.ts";
import {
  summaryOf,
  tableOf,
  tipOf,
  type Shown,
} from "../app/staking/ui/pool-timeline.ts";
import type { Stretch } from "../app/staking/ui/timeline-layout.ts";
import type { PoolSpanView } from "../lib/staking/pool-timeline.ts";
import {
  POOL_NOW,
  firstSpan,
  openSpans,
  poolAt,
  secondSpan,
  shownFor,
} from "./helpers/timeline-pool.ts";
import {
  DAY,
  LOCAL_LINE,
  STAKED_TEXT,
  TIED,
  assertBothZones,
  gofurs,
  sol,
  steadyLines,
} from "./helpers/timeline-stakes.ts";

/** What stands before the time of today's row. */
const TODAY = "Today: ";

/**
 * Makes a second stake whose lock-up is over: 1.5 tokens, made on
 * 2026-11-01 and locked until 2026-12-01. It may claim 0.5 of the
 * first reward token and 0.001 SOL.
 *
 * @returns The stake.
 */
function unlockedSpan(): PoolSpanView {
  return {
    depositedAt: Date.UTC(2026, 10, 1),
    unlocksAt: Date.UTC(2026, 11, 1),
    amount: "1500000",
    claimable: ["500000", "1000000"],
  };
}

/**
 * Writes an amount of the staked token as the tests expect it.
 *
 * @param number - The number.
 * @returns Such as `$gofurs 1.5`, with a space that does not break.
 */
function staked(number: string): string {
  return `${STAKED_TEXT}${TIED}${number}`;
}

/**
 * Writes an amount of SOL as the tests expect it.
 *
 * @param number - The number.
 * @returns Such as `1.5 SOL`, with a space that does not break.
 */
function solOf(number: string): string {
  return `${number}${TIED}SOL`;
}

/**
 * Reads one of the stretches the chart shows.
 *
 * @param shown - What the chart shows.
 * @param at - The stretch's place, the earliest being 0.
 * @returns The stretch.
 */
function stretchOf(shown: Shown, at: number): Stretch {
  const stretch = shown.stretches[at];
  assert.ok(stretch !== undefined);
  return stretch;
}

/**
 * Reads a cell that holds text.
 *
 * @param row - The row.
 * @param at - The cell's place in it.
 * @returns The text.
 */
function textAt(row: Row | undefined, at: number): string {
  const cell: Cell | undefined = row?.cells[at];
  assert.equal(typeof cell, "string");
  return typeof cell === "string" ? cell : "";
}

/**
 * Lists the pool's open stakes as the chart's table does.
 *
 * @param shown - What the chart shows.
 * @returns The table.
 */
function tableFor(shown: Shown = shownFor()): ReturnType<typeof tableOf> {
  return tableOf(shown, STAKED_TEXT);
}

/**
 * Reads the figures of today's row.
 *
 * @param rows - The table's rows.
 * @returns The cells after the moment, of each row that is marked as
 *   today's: a table has one such row.
 */
function todayFigures(rows: ReadonlyArray<Row>): Array<Array<Cell>> {
  return rows.filter((row) => row.marked).map((row) => row.cells.slice(1));
}

describe("tipOf, of a stretch of the pool's timeline", () => {
  test("a stretch before today says how many of today's open stakes were staked in it", () => {
    const shown = shownFor();
    const tip = tipOf(stretchOf(shown, 2), shown);
    assert.equal(tip.title, "3 of today's open stakes");
    assert.equal(tip.lead, `Staked ${staked("10")}`);
    assert.deepEqual(steadyLines(tip.more), [
      `To claim now ${staked("0.75")}`,
      `To claim now ${solOf("0.003")}`,
      "From 2026-12-10 00:00 UTC",
      LOCAL_LINE,
      "To 2026-12-25 12:00 UTC",
      LOCAL_LINE,
    ]);
  });

  test("a stretch from today on says how many stakes are still locked in it", () => {
    const shown = shownFor();
    const tip = tipOf(stretchOf(shown, 3), shown);
    assert.equal(tip.title, "2 stakes still locked");
    assert.equal(tip.lead, `Staked ${staked("8")}`);
    assert.deepEqual(steadyLines(tip.more), [
      `To claim now ${staked("0.25")}`,
      `To claim now ${solOf("0.002")}`,
      "From 2026-12-25 12:00 UTC",
      LOCAL_LINE,
      "To 2027-01-19 06:00 UTC",
      LOCAL_LINE,
    ]);
  });

  test("one stake that is still locked is counted as one, and nothing to claim is written as 0", () => {
    const shown = shownFor();
    const tip = tipOf(stretchOf(shown, 4), shown);
    assert.equal(tip.title, "1 stake still locked");
    assert.equal(tip.lead, `Staked ${staked("5")}`);
    assert.deepEqual(tip.more.slice(0, 2), [
      `To claim now ${staked("0")}`,
      `To claim now ${solOf("0")}`,
    ]);
  });

  test("a pool that pays one reward token has one line of what may be claimed", () => {
    const same = shownFor(openSpans(), poolAt([gofurs()]));
    assert.deepEqual(tipOf(stretchOf(same, 0), same).more.slice(0, 2), [
      `To claim now ${staked("0.5")}`,
      "From 2026-10-15 00:00 UTC",
    ]);
    /*- With SOL in the pool's first vault, the stake's first figure is
        500,000 lamports. */
    const other = shownFor(openSpans(), poolAt([sol()]));
    assert.deepEqual(tipOf(stretchOf(other, 0), other).more.slice(0, 2), [
      `To claim now ${solOf("0.0005")}`,
      "From 2026-10-15 00:00 UTC",
    ]);
  });

  test("a pool that pays no reward has the stretch's days alone", () => {
    const shown = shownFor(openSpans(), poolAt([]));
    assert.deepEqual(steadyLines(tipOf(stretchOf(shown, 0), shown).more), [
      "From 2026-10-15 00:00 UTC",
      LOCAL_LINE,
      "To 2026-11-20 06:00 UTC",
      LOCAL_LINE,
    ]);
  });
});

describe("tableOf, of the pool", () => {
  test("the table has a column for each figure, with the figures marked as numbers", () => {
    const table = tableFor();
    assert.equal(
      table.caption,
      "The pool's open stakes over time, at the start of each month in " +
        "UTC, and today",
    );
    assert.deepEqual(table.columns, [
      { heading: "Moment", numeric: false },
      { heading: "Stakes", numeric: true },
      { heading: "Staked", numeric: true },
      { heading: "$gofurs to claim now", numeric: true },
      { heading: "SOL to claim now", numeric: true },
    ]);
  });

  test("the start of each month the chart spans has a row, with the figures of the stakes that count then", () => {
    /*- Of the stakes open today, one was made by November and two by
        December. Two are still locked in January, and one in
        February. */
    const months = tableFor().rows.filter((row) => !row.marked);
    assert.deepEqual(
      months.map((row) => row.cells.slice(1)),
      [
        ["1", staked("2"), staked("0.5"), solOf("0.001")],
        ["2", staked("5"), staked("0.75"), solOf("0.003")],
        ["2", staked("8"), staked("0.25"), solOf("0.002")],
        ["1", staked("5"), staked("0"), solOf("0")],
      ],
    );
    const [november, december, january, february] = months;
    assertBothZones(textAt(november, 0), "2026-11-01 00:00 UTC");
    assertBothZones(textAt(december, 0), "2026-12-01 00:00 UTC");
    assertBothZones(textAt(january, 0), "2027-01-01 00:00 UTC");
    assertBothZones(textAt(february, 0), "2027-02-01 00:00 UTC");
  });

  test("today's row stands among the months in order of time, and it alone is marked", () => {
    const { rows } = tableFor();
    assert.deepEqual(
      rows.map((row) => row.marked),
      [false, false, true, false, false],
    );
    const moment = textAt(rows[2], 0);
    assert.ok(moment.startsWith(TODAY));
    assertBothZones(moment.slice(TODAY.length), "2026-12-25 12:00 UTC");
    assert.equal(
      rows.filter((row) => textAt(row, 0).startsWith(TODAY)).length,
      1,
    );
  });

  test("today's row counts every stake that is open today, whether its lock-up is over or not", () => {
    /*- All three stakes are staked today: 2 + 3 + 5 tokens, with 0.5 +
        0.25 of the staked token and 0.001 + 0.002 SOL to claim. */
    assert.deepEqual(todayFigures(tableFor().rows), [
      ["3", staked("10"), staked("0.75"), solOf("0.003")],
    ]);
  });

  test("today has its row when every lock-up is over", () => {
    /*- Two stakes, both unlocked and still staked: 2 + 1.5 tokens,
        with 0.5 + 0.5 of the staked token and 0.001 + 0.001 SOL to
        claim. */
    const shown = shownFor([firstSpan(), unlockedSpan()]);
    assert.deepEqual(todayFigures(tableFor(shown).rows), [
      ["2", staked("3.5"), staked("1"), solOf("0.002")],
    ]);
  });

  test("a stake made at the chain's clock is counted in today's row too", () => {
    /*- The first stake, unlocked and still staked, and one of 2 tokens
        that is made this moment: 4 tokens, with the first stake's 0.5
        of the staked token and 0.001 SOL to claim. */
    const fresh = {
      depositedAt: POOL_NOW,
      unlocksAt: POOL_NOW + 30 * DAY,
      amount: "2000000",
      claimable: ["0", "0"],
    };
    const shown = shownFor([firstSpan(), fresh]);
    assert.deepEqual(todayFigures(tableFor(shown).rows), [
      ["2", staked("4"), staked("0.5"), solOf("0.001")],
    ]);
  });

  test("a month that starts at the chain's clock has one row, which is today's", () => {
    const pool = poolAt([gofurs(), sol()], Date.UTC(2026, 11, 1));
    const { rows } = tableFor(shownFor([firstSpan(), secondSpan()], pool));
    assert.deepEqual(
      rows.map((row) => row.marked),
      [false, true, false],
    );
    assertBothZones(textAt(rows[0], 0), "2026-11-01 00:00 UTC");
    assertBothZones(
      textAt(rows[1], 0).slice(TODAY.length),
      "2026-12-01 00:00 UTC",
    );
    assertBothZones(textAt(rows[2], 0), "2027-01-01 00:00 UTC");
  });

  test("a pool that pays one reward token has that token's column alone", () => {
    const same = tableFor(shownFor(openSpans(), poolAt([gofurs()])));
    assert.deepEqual(
      same.columns.map((column) => column.heading),
      ["Moment", "Stakes", "Staked", "$gofurs to claim now"],
    );
    assert.deepEqual(same.rows[0]?.cells.slice(1), [
      "1",
      staked("2"),
      staked("0.5"),
    ]);
    const other = tableFor(shownFor(openSpans(), poolAt([sol()])));
    assert.deepEqual(
      other.columns.map((column) => column.heading),
      ["Moment", "Stakes", "Staked", "SOL to claim now"],
    );
    assert.deepEqual(other.rows[0]?.cells.slice(1), [
      "1",
      staked("2"),
      solOf("0.0005"),
    ]);
  });

  test("a pool that pays no reward has no column of what may be claimed", () => {
    const table = tableFor(shownFor(openSpans(), poolAt([])));
    assert.deepEqual(
      table.columns.map((column) => column.heading),
      ["Moment", "Stakes", "Staked"],
    );
    assert.deepEqual(table.rows[0]?.cells.slice(1), ["1", staked("2")]);
  });

  test("no open stake is a table with its columns and no row", () => {
    const table = tableFor(shownFor([]));
    assert.equal(table.columns.length, 5);
    assert.deepEqual(table.rows, []);
  });
});

describe("summaryOf, of the pool", () => {
  test("the summary says how many stakes are open, over which days, and how much is still locked", () => {
    assert.equal(
      summaryOf(shownFor()),
      "Timeline of the pool's 3 stakes that are open today, with " +
        `${staked("10")} staked, from Oct 15, 2026 to Feb 8, 2027, in UTC. ` +
        `2 of them are still locked today, with ${staked("8")} staked. ` +
        "The last lock-up ends on Feb 8, 2027.",
    );
  });

  test("when every lock-up is over the summary says so, and its days run to today", () => {
    assert.equal(
      summaryOf(shownFor([firstSpan(), unlockedSpan()])),
      "Timeline of the pool's 2 stakes that are open today, with " +
        `${staked("3.5")} staked, from Oct 15, 2026 to Dec 25, 2026, in ` +
        "UTC. The lock-up of every one has ended.",
    );
  });

  test("one of several that is still locked is said as one", () => {
    assert.equal(
      summaryOf(shownFor([firstSpan(), secondSpan()])),
      "Timeline of the pool's 2 stakes that are open today, with " +
        `${staked("5")} staked, from Oct 15, 2026 to Jan 19, 2027, in UTC. ` +
        `1 of them is still locked today, with ${staked("3")} staked. ` +
        "The last lock-up ends on Jan 19, 2027.",
    );
  });

  test("a pool's one open stake that is still locked is said as one", () => {
    assert.equal(
      summaryOf(shownFor([secondSpan()])),
      "Timeline of the pool's 1 stake that is open today, with " +
        `${staked("3")} staked, from Nov 20, 2026 to Jan 19, 2027, in UTC. ` +
        "It is still locked today. Its lock-up ends on Jan 19, 2027.",
    );
  });

  test("a pool's one open stake whose lock-up is over is said as one", () => {
    assert.equal(
      summaryOf(shownFor([firstSpan()])),
      "Timeline of the pool's 1 stake that is open today, with " +
        `${staked("2")} staked, from Oct 15, 2026 to Dec 25, 2026, in UTC. ` +
        "Its lock-up has ended.",
    );
  });

  test("with no open stake the summary says that none is open", () => {
    assert.equal(summaryOf(shownFor([])), "No stake is open.");
  });
});
