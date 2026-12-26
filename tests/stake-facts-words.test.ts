/**
 * Tests for the words of the timeline of a wallet's stakes
 * (`app/staking/ui/stake-facts.ts`): a stake's tooltip, the chart's
 * table, and the summary a screen reader says for the chart.
 *
 * The words say which figure a person is reading. A stake whose past
 * transactions are read shows what it earned. One whose past is not
 * read shows what it may claim now, and is said to. Every time is
 * written in UTC and in local time. The tests name the UTC half in
 * full, and check the shape of the local half, which depends on the
 * machine's time zone.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { Cell, Row } from "../app/staking/ui/chart-figure.ts";
import {
  NOT_UNSTAKED,
  STATE_WORDS,
  drawnStakes,
  summaryOf,
  tableOf,
  timeLines,
  tipOf,
  unstakedText,
  type StakeTip,
} from "../app/staking/ui/stake-facts.ts";
import type { PoolView, StakeSpanView } from "../lib/staking/view-types.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import {
  LOCAL_LINE,
  STAKED_TEXT,
  TIED,
  appInfo,
  assertBothZones,
  gofurs,
  poolOf,
  sol,
  stakeOf,
  steadyLines,
  wordsOf,
} from "./helpers/timeline-stakes.ts";

/** The chain's clock: 2026-12-25 12:00 UTC. */
const NOW = Date.UTC(2026, 11, 25, 12);

/** The pool: it pays the staked token, and SOL. */
const POOL = poolOf([gofurs(), sol()]);

/**
 * Stake 1: made 2024-11-25 15:42 UTC, unstaked 2025-03-05 09:30 UTC.
 * It was paid 0.25 of the staked token and 0.003 SOL.
 */
const PAST = stakeOf(0, Date.UTC(2024, 10, 25, 15, 42), {
  receipt: dummyAddress(7),
  open: false,
  endedAt: Date.UTC(2025, 2, 5, 9, 30),
  paid: ["250000", "3000000"],
  claims: 2,
});

/**
 * Stake 2: 3.5 tokens, made 2026-06-01 08:00 UTC, its lock-up over on
 * 2026-07-01. It was paid 0.1 of the staked token, and may claim 0.06
 * more and 0.0001 SOL.
 */
const UNLOCKED = stakeOf(1, Date.UTC(2026, 5, 1, 8), {
  amount: "3500000",
  paid: ["100000", "0"],
  claimable: ["60000", "100000"],
});

/**
 * Stake 3: made 2026-12-10 20:15 UTC, locked until 2027-01-09. It may
 * claim 0.004123 of the staked token and 420 lamports.
 */
const LOCKED = stakeOf(2, Date.UTC(2026, 11, 10, 20, 15), {
  claimable: ["4123", "420"],
});

/**
 * A stake whose past is not read: made 2026-12-01 06:05 UTC. It may
 * claim 0.06 of the staked token and 0.0001 SOL.
 */
const UNREAD = stakeOf(3, Date.UTC(2026, 11, 1, 6, 5), {
  paid: null,
  claimable: ["60000", "100000"],
  claims: null,
});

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
 * Writes the tooltip of the first of some stakes.
 *
 * @param stakes - The stakes of the draw.
 * @param pool - The pool.
 * @returns The tooltip.
 */
function tipOfFirst(
  stakes: ReadonlyArray<StakeSpanView>,
  pool: PoolView = POOL,
): StakeTip {
  const drawn = drawnStakes(pool, stakes, NOW);
  const [first] = drawn.stakes;
  assert.ok(first !== undefined);
  return tipOf(first, drawn, wordsOf(pool));
}

/**
 * Lists the stakes as the chart's table does.
 *
 * @param stakes - The stakes of the draw.
 * @param pool - The pool.
 * @returns The table.
 */
function tableFor(
  stakes: ReadonlyArray<StakeSpanView>,
  pool: PoolView = POOL,
): ReturnType<typeof tableOf> {
  const drawn = drawnStakes(pool, stakes, NOW);
  return tableOf(drawn, wordsOf(pool), appInfo(), "The stakes");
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
  return summaryOf(drawnStakes(pool, stakes, NOW), wordsOf(pool));
}

describe("the words of a stake's state", () => {
  test("each state is written in plain words", () => {
    assert.deepEqual(STATE_WORDS, {
      locked: "Open, locked",
      unlocked: "Open, unlocked",
      unstaked: "Unstaked",
    });
    assert.equal(NOT_UNSTAKED, "Not unstaked");
  });
});

describe("timeLines", () => {
  test("a time is two lines: the label with the time in UTC, then the local time", () => {
    const lines = timeLines("Staked on", Date.UTC(2026, 11, 25, 15, 42));
    assert.deepEqual(steadyLines(lines), [
      "Staked on 2026-12-25 15:42 UTC",
      LOCAL_LINE,
    ]);
  });

  test("a time that is not known is one line, with the sign of a missing value", () => {
    assert.deepEqual(timeLines("Unstaked on", null), ["Unstaked on ---"]);
    assert.deepEqual(timeLines("Staked on", Number.NaN), ["Staked on ---"]);
  });
});

describe("tipOf", () => {
  test("an unstaked stake says what it earned, when it was made and when it was unstaked", () => {
    const tip = tipOfFirst([PAST, UNLOCKED, LOCKED]);
    assert.deepEqual(tip.title, ["Stake 1, staked 2024-11-25", "Unstaked"]);
    assert.equal(tip.lead, `Staked ${staked("2")}`);
    assert.deepEqual(steadyLines(tip.more), [
      `Earned ${staked("0.25")}`,
      `Earned ${solOf("0.003")}`,
      "Staked on 2024-11-25 15:42 UTC",
      LOCAL_LINE,
      "Unstaked on 2025-03-05 09:30 UTC",
      LOCAL_LINE,
    ]);
  });

  test("an open stake whose lock-up is over says when it was unlocked", () => {
    const tip = tipOfFirst([UNLOCKED]);
    assert.deepEqual(tip.title, [
      "Stake 2, staked 2026-06-01",
      "Open, unlocked",
    ]);
    assert.equal(tip.lead, `Staked ${staked("3.5")}`);
    assert.deepEqual(steadyLines(tip.more), [
      `Earned ${staked("0.16")}`,
      `Earned ${solOf("0.0001")}`,
      "Staked on 2026-06-01 08:00 UTC",
      LOCAL_LINE,
      "Unlocked on 2026-07-01 08:00 UTC",
      LOCAL_LINE,
    ]);
  });

  test("a locked stake says when it unlocks, and a small reward is not written as nothing", () => {
    const tip = tipOfFirst([LOCKED]);
    assert.deepEqual(tip.title, ["Stake 3, staked 2026-12-10", "Open, locked"]);
    assert.deepEqual(steadyLines(tip.more), [
      `Earned ${staked("0.0041")}`,
      `Earned ${solOf("0.00000042")}`,
      "Staked on 2026-12-10 20:15 UTC",
      LOCAL_LINE,
      "Unlocks on 2027-01-09 20:15 UTC",
      LOCAL_LINE,
    ]);
  });

  test("a stake whose past is not read says what it may claim now, not what it earned", () => {
    const tip = tipOfFirst([UNREAD, PAST]);
    assert.deepEqual(tip.more.slice(0, 2), [
      `To claim now ${staked("0.06")}`,
      `To claim now ${solOf("0.0001")}`,
    ]);
  });

  test("an unstake that was not found is written as a missing value", () => {
    const lost = stakeOf(0, Date.UTC(2025, 0, 10, 8, 30), {
      open: false,
      endedAt: null,
    });
    assert.deepEqual(steadyLines(tipOfFirst([lost]).more).slice(2), [
      "Staked on 2025-01-10 08:30 UTC",
      LOCAL_LINE,
      "Unstaked on ---",
    ]);
  });

  test("a pool that pays one reward token has one line of what was earned", () => {
    const paid = stakeOf(0, Date.UTC(2026, 11, 10, 20, 15), {
      paid: ["250000"],
      claimable: ["60000"],
    });
    const same = tipOfFirst([paid], poolOf([gofurs()]));
    assert.equal(same.more[0], `Earned ${staked("0.31")}`);
    assert.equal(same.more[1], "Staked on 2026-12-10 20:15 UTC");
    const other = tipOfFirst([paid], poolOf([sol()]));
    assert.equal(other.more[0], `Earned ${solOf("0.00031")}`);
    assert.equal(other.more[1], "Staked on 2026-12-10 20:15 UTC");
  });

  test("a pool that pays no reward has no line of what was earned", () => {
    const tip = tipOfFirst([LOCKED], poolOf([]));
    assert.deepEqual(steadyLines(tip.more), [
      "Staked on 2026-12-10 20:15 UTC",
      LOCAL_LINE,
      "Unlocks on 2027-01-09 20:15 UTC",
      LOCAL_LINE,
    ]);
  });
});

describe("tableOf", () => {
  test("the table has a column for each fact, with the amounts marked as numbers", () => {
    const table = tableFor([PAST, UNLOCKED, LOCKED]);
    assert.equal(table.caption, "The stakes");
    assert.deepEqual(table.columns, [
      { heading: "Stake", numeric: false },
      { heading: "State", numeric: false },
      { heading: "Staked", numeric: true },
      { heading: "$gofurs earned", numeric: true },
      { heading: "SOL earned", numeric: true },
      { heading: "Staked on", numeric: false },
      { heading: "Lock-up ends on", numeric: false },
      { heading: "Unstaked on", numeric: false },
      { heading: "Receipt", numeric: false },
    ]);
  });

  test("each stake is a row, in the stakes' order, and none is marked", () => {
    const table = tableFor([PAST, UNLOCKED, LOCKED]);
    assert.deepEqual(
      table.rows.map((row) => row.cells.slice(0, 5)),
      [
        [
          "Stake 1, staked 2024-11-25",
          "Unstaked",
          staked("2"),
          staked("0.25"),
          solOf("0.003"),
        ],
        [
          "Stake 2, staked 2026-06-01",
          "Open, unlocked",
          staked("3.5"),
          staked("0.16"),
          solOf("0.0001"),
        ],
        [
          "Stake 3, staked 2026-12-10",
          "Open, locked",
          staked("2"),
          staked("0.0041"),
          solOf("0.00000042"),
        ],
      ],
    );
    assert.deepEqual(
      table.rows.map((row) => row.marked),
      [false, false, false],
    );
  });

  test("a row's times are written in UTC and in local time", () => {
    const [past, unlocked] = tableFor([PAST, UNLOCKED]).rows;
    assertBothZones(textAt(past, 5), "2024-11-25 15:42 UTC");
    assertBothZones(textAt(past, 6), "2024-12-25 15:42 UTC");
    assertBothZones(textAt(past, 7), "2025-03-05 09:30 UTC");
    assertBothZones(textAt(unlocked, 5), "2026-06-01 08:00 UTC");
    assertBothZones(textAt(unlocked, 6), "2026-07-01 08:00 UTC");
  });

  test("an open stake is said not to be unstaked, and an unstake not found is a missing value", () => {
    const lost = stakeOf(4, Date.UTC(2025, 0, 10, 8, 30), {
      open: false,
      endedAt: null,
    });
    const [open, missing] = tableFor([LOCKED, lost]).rows;
    assert.equal(textAt(open, 7), "Not unstaked");
    assert.equal(textAt(missing, 7), "---");
  });

  test("a row ends with a link to the stake's receipt on the block explorer", () => {
    const [past, unlocked] = tableFor([PAST, UNLOCKED]).rows;
    assert.deepEqual(past?.cells[8], {
      lead: "",
      text: "1111…1118",
      href: `https://explorer.example/address/${dummyAddress(7)}`,
      title: dummyAddress(7),
    });
    assert.deepEqual(unlocked?.cells[8], {
      lead: "",
      text: "1111…112k",
      href: `https://explorer.example/address/${dummyAddress(101)}`,
      title: dummyAddress(101),
    });
  });

  test("while no stake's past is read, the columns and the caption say the figures are what may be claimed now", () => {
    const table = tableFor([UNREAD]);
    assert.equal(
      table.caption,
      "The stakes. What the stakes were paid is not read yet.",
    );
    assert.deepEqual(
      table.columns.slice(3, 5).map((column) => column.heading),
      ["$gofurs to claim now", "SOL to claim now"],
    );
    assert.deepEqual(table.rows[0]?.cells.slice(3, 5), [
      staked("0.06"),
      solOf("0.0001"),
    ]);
  });

  test("while some stakes' past is read, the figures of the others say they are what may be claimed now", () => {
    const table = tableFor([PAST, UNREAD]);
    assert.equal(
      table.caption,
      "The stakes. What some of the stakes were paid is not read yet: " +
        "of those, the table has what they may claim now.",
    );
    assert.deepEqual(
      table.columns.slice(3, 5).map((column) => column.heading),
      ["$gofurs earned", "SOL earned"],
    );
    assert.deepEqual(
      table.rows.map((row) => row.cells.slice(3, 5)),
      [
        [staked("0.25"), solOf("0.003")],
        [`${staked("0.06")}, to claim now`, `${solOf("0.0001")}, to claim now`],
      ],
    );
  });

  test("a pool that pays no reward has no column of what was earned", () => {
    const table = tableFor([LOCKED], poolOf([]));
    assert.deepEqual(
      table.columns.map((column) => column.heading),
      [
        "Stake",
        "State",
        "Staked",
        "Staked on",
        "Lock-up ends on",
        "Unstaked on",
        "Receipt",
      ],
    );
    assert.equal(table.rows[0]?.cells.length, 7);
    assert.equal(textAt(table.rows[0], 5), "Not unstaked");
  });

  test("a pool that pays one reward token has that token's column alone", () => {
    const same = tableFor([LOCKED], poolOf([gofurs()]));
    assert.equal(same.columns[3]?.heading, "$gofurs earned");
    assert.equal(same.columns[4]?.heading, "Staked on");
    const other = tableFor([LOCKED], poolOf([sol()]));
    assert.equal(other.columns[3]?.heading, "SOL earned");
    assert.equal(other.columns[4]?.heading, "Staked on");
  });

  test("no stakes are a table with its columns and no row", () => {
    const table = tableFor([]);
    assert.equal(table.caption, "The stakes");
    assert.equal(table.columns.length, 9);
    assert.deepEqual(table.rows, []);
  });
});

describe("unstakedText", () => {
  test("an open stake is not unstaked", () => {
    assert.equal(unstakedText(LOCKED), "Not unstaked");
    assert.equal(unstakedText(UNLOCKED), "Not unstaked");
  });

  test("an unstaked stake has the time of its unstake, in UTC and in local time", () => {
    assertBothZones(unstakedText(PAST), "2025-03-05 09:30 UTC");
  });

  test("an unstake that was not found is a missing value", () => {
    const lost = stakeOf(0, NOW, { open: false, endedAt: null });
    assert.equal(unstakedText(lost), "---");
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
