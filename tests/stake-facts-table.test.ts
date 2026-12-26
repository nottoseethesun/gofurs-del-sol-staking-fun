/**
 * Tests for the table of the timeline of a wallet's stakes
 * (`tableOf` of `app/staking/ui/stake-facts.ts`): a row for each
 * stake, with its amounts, what they are worth, and its dates.
 *
 * A stake whose past transactions are read has what it earned. One
 * whose past is not read has what it may claim now, and the table says
 * so. Every time is written in UTC and in local time. The tests name
 * the UTC half in full, and check the shape of the local half, which
 * depends on the machine's time zone.
 *
 * The values in US dollars are at today's prices whatever a stake's
 * days are. In these tests a GOFURS is worth 2 dollars, and a SOL 100.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { Cell, Row } from "../app/staking/ui/chart-figure.ts";
import { drawnStakes, tableOf } from "../app/staking/ui/stake-facts.ts";
import type { Prices } from "../app/staking/ui/usd.ts";
import type { PoolView, StakeSpanView } from "../lib/staking/view-types.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import {
  appInfo,
  assertBothZones,
  gofurs,
  poolOf,
  pricesToday,
  sol,
  solOf,
  staked,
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

/** The caption of a table whose every stake's past is read. */
const CAPTION = "The stakes. Values in US dollars are at today's prices";

/**
 * Lists the stakes as the chart's table does.
 *
 * @param stakes - The stakes of the draw.
 * @param pool - The pool.
 * @param prices - Today's prices.
 * @returns The table.
 */
function tableFor(
  stakes: ReadonlyArray<StakeSpanView>,
  pool: PoolView = POOL,
  prices: Prices = pricesToday(),
): ReturnType<typeof tableOf> {
  const drawn = drawnStakes(pool, stakes, NOW, prices);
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

describe("tableOf", () => {
  test("the table has a column for each fact, with the amounts marked as numbers and the values as dollars", () => {
    const table = tableFor([PAST, UNLOCKED, LOCKED]);
    assert.equal(table.caption, CAPTION);
    assert.deepEqual(table.columns, [
      { heading: "Stake", numeric: false },
      { heading: "State", numeric: false },
      { heading: "Staked", numeric: true },
      { heading: "Staked, in USD", numeric: true, usd: true },
      { heading: "$gofurs earned", numeric: true },
      { heading: "SOL earned", numeric: true },
      { heading: "Earned, in USD", numeric: true, usd: true },
      { heading: "Staked on", numeric: false },
      { heading: "Lock-up ends on", numeric: false },
      { heading: "Unstaked on", numeric: false },
      { heading: "Receipt", numeric: false },
    ]);
  });

  test("each stake is a row, in the stakes' order, and none is marked", () => {
    const table = tableFor([PAST, UNLOCKED, LOCKED]);
    assert.deepEqual(
      table.rows.map((row) => row.cells.slice(0, 7)),
      [
        [
          "Stake 1, staked 2024-11-25",
          "Unstaked",
          staked("2"),
          "≈ $4.00",
          staked("0.25"),
          solOf("0.003"),
          "≈ $0.80",
        ],
        [
          "Stake 2, staked 2026-06-01",
          "Open, unlocked",
          staked("3.5"),
          "≈ $7.00",
          staked("0.16"),
          solOf("0.0001"),
          "≈ $0.33",
        ],
        [
          "Stake 3, staked 2026-12-10",
          "Open, locked",
          staked("2"),
          "≈ $4.00",
          staked("0.0041"),
          solOf("0.00000042"),
          "≈ <$0.01",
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
    assertBothZones(textAt(past, 7), "2024-11-25 15:42 UTC");
    assertBothZones(textAt(past, 8), "2024-12-25 15:42 UTC");
    assertBothZones(textAt(past, 9), "2025-03-05 09:30 UTC");
    assertBothZones(textAt(unlocked, 7), "2026-06-01 08:00 UTC");
    assertBothZones(textAt(unlocked, 8), "2026-07-01 08:00 UTC");
  });

  test("an open stake is said not to be unstaked, and an unstake not found leaves its time and what it paid missing", () => {
    const [open, missing] = tableFor([LOCKED, lostStake()]).rows;
    assert.equal(textAt(open, 9), "Not unstaked");
    assert.equal(textAt(missing, 9), "---");
    assert.deepEqual(missing?.cells.slice(2, 7), [
      staked("2"),
      "≈ $4.00",
      "---",
      "---",
      "---",
    ]);
  });

  test("a row ends with a link to the stake's receipt on the block explorer", () => {
    const [past, unlocked] = tableFor([PAST, UNLOCKED]).rows;
    assert.deepEqual(past?.cells[10], {
      lead: "",
      text: "1111…1118",
      href: `https://explorer.example/address/${dummyAddress(7)}`,
      title: dummyAddress(7),
    });
    assert.deepEqual(unlocked?.cells[10], {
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
      `${CAPTION}. What the stakes were paid is not read yet.`,
    );
    assert.deepEqual(
      table.columns.slice(4, 7).map((column) => column.heading),
      ["$gofurs to claim now", "SOL to claim now", "To claim now, in USD"],
    );
    assert.deepEqual(table.rows[0]?.cells.slice(4, 7), [
      staked("0.06"),
      solOf("0.0001"),
      "≈ $0.13",
    ]);
  });

  test("while some stakes' past is read, the figures of the others say they are what may be claimed now", () => {
    const table = tableFor([PAST, UNREAD]);
    assert.equal(
      table.caption,
      `${CAPTION}. What some of the stakes were paid is not read yet: ` +
        "of those, the table has only what the open ones may claim now.",
    );
    assert.deepEqual(
      table.columns.slice(4, 7).map((column) => column.heading),
      ["$gofurs earned", "SOL earned", "Earned, in USD"],
    );
    assert.deepEqual(
      table.rows.map((row) => row.cells.slice(4, 7)),
      [
        [staked("0.25"), solOf("0.003"), "≈ $0.80"],
        [
          `${staked("0.06")}, to claim now`,
          `${solOf("0.0001")}, to claim now`,
          "≈ $0.13, to claim now",
        ],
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
        "Staked, in USD",
        "Staked on",
        "Lock-up ends on",
        "Unstaked on",
        "Receipt",
      ],
    );
    assert.equal(table.rows[0]?.cells.length, 8);
    assert.equal(textAt(table.rows[0], 3), "≈ $4.00");
    assert.equal(textAt(table.rows[0], 6), "Not unstaked");
  });

  test("a pool that pays one reward token has that token's column alone", () => {
    const same = tableFor([LOCKED], poolOf([gofurs()]));
    assert.deepEqual(
      same.columns.slice(4, 7).map((column) => column.heading),
      ["$gofurs earned", "Earned, in USD", "Staked on"],
    );
    const other = tableFor([LOCKED], poolOf([sol()]));
    assert.deepEqual(
      other.columns.slice(4, 7).map((column) => column.heading),
      ["SOL earned", "Earned, in USD", "Staked on"],
    );
  });

  test("with no price read, every value is missing and every amount is still given", () => {
    const [past] = tableFor([PAST], POOL, {}).rows;
    assert.deepEqual(past?.cells.slice(2, 7), [
      staked("2"),
      "---",
      staked("0.25"),
      solOf("0.003"),
      "---",
    ]);
  });

  test("no stakes are a table with its columns and no row", () => {
    const table = tableFor([]);
    assert.equal(table.caption, CAPTION);
    assert.equal(table.columns.length, 11);
    assert.deepEqual(table.rows, []);
  });
});
