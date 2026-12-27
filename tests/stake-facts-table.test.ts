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
  textAt,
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

describe("tableOf", () => {
  test("the table has a column for each fact, with the amounts marked as numbers, their token in the heading, and the values as dollars", () => {
    const table = tableFor([PAST, UNLOCKED, LOCKED]);
    assert.equal(table.caption, CAPTION);
    assert.deepEqual(table.columns, [
      { heading: "Stake", numeric: false },
      { heading: "State", numeric: false },
      { heading: "Staked ($gofurs)", numeric: true },
      { heading: "Staked, in $usd", numeric: true, usd: true },
      { heading: "$gofurs Earned", numeric: true },
      { heading: "$sol Earned", numeric: true },
      { heading: "Earned, in $usd", numeric: true, usd: true },
      { heading: "Staked On", numeric: false },
      { heading: "Lock-up Ends On", numeric: false },
      { heading: "Unstaked On", numeric: false },
      { heading: "Receipt", numeric: false },
    ]);
  });

  test("each stake is a row, in the stakes' order, with numbers alone for its amounts, and none is marked", () => {
    const table = tableFor([PAST, UNLOCKED, LOCKED]);
    assert.deepEqual(
      table.rows.map((row) => row.cells.slice(0, 7)),
      [
        [
          "Stake 1, Staked 2024-11-25",
          "Unstaked",
          "2",
          "≈ $4.00",
          "0.25",
          "0.003",
          "≈ $0.80",
        ],
        [
          "Stake 2, Staked 2026-06-01",
          "Open, Unlocked",
          "3.5",
          "≈ $7.00",
          "0.16",
          "0.0001",
          "≈ $0.33",
        ],
        [
          "Stake 3, Staked 2026-12-10",
          "Open, Locked",
          "2",
          "≈ $4.00",
          "0.0041",
          "0.00000042",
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
    const [past, unlocked, locked] = tableFor([PAST, UNLOCKED, LOCKED]).rows;
    assertBothZones(textAt(past, 7), "2024-11-25 15:42 UTC");
    assertBothZones(textAt(past, 8), "2024-12-25 15:42 UTC");
    assertBothZones(textAt(past, 9), "2025-03-05 09:30 UTC");
    assertBothZones(textAt(unlocked, 7), "2026-06-01 08:00 UTC");
    assertBothZones(textAt(unlocked, 8), "2026-07-01 08:00 UTC");
    /*- A lock-up that has not ended yet names the day it ends on. */
    assertBothZones(textAt(locked, 8), "Saturday, 2027-01-09 20:15 UTC");
  });

  test("an open stake is said not to be unstaked, and an unstake not found leaves its time and what it paid missing", () => {
    const [open, missing] = tableFor([LOCKED, lostStake()]).rows;
    assert.equal(textAt(open, 9), "Not Unstaked");
    assert.equal(textAt(missing, 9), "---");
    assert.deepEqual(missing?.cells.slice(2, 7), [
      "2",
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
      ["$gofurs to Claim Now", "$sol to Claim Now", "To Claim Now, in $usd"],
    );
    assert.deepEqual(table.rows[0]?.cells.slice(4, 7), [
      "0.06",
      "0.0001",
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
      ["$gofurs Earned", "$sol Earned", "Earned, in $usd"],
    );
    assert.deepEqual(
      table.rows.map((row) => row.cells.slice(4, 7)),
      [
        ["0.25", "0.003", "≈ $0.80"],
        ["0.06, to claim now", "0.0001, to claim now", "≈ $0.13, to claim now"],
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
        "Staked ($gofurs)",
        "Staked, in $usd",
        "Staked On",
        "Lock-up Ends On",
        "Unstaked On",
        "Receipt",
      ],
    );
    assert.equal(table.rows[0]?.cells.length, 8);
    assert.equal(textAt(table.rows[0], 3), "≈ $4.00");
    assert.equal(textAt(table.rows[0], 6), "Not Unstaked");
  });

  test("a pool that pays one reward token has that token's column alone", () => {
    const same = tableFor([LOCKED], poolOf([gofurs()]));
    assert.deepEqual(
      same.columns.slice(4, 7).map((column) => column.heading),
      ["$gofurs Earned", "Earned, in $usd", "Staked On"],
    );
    const other = tableFor([LOCKED], poolOf([sol()]));
    assert.deepEqual(
      other.columns.slice(4, 7).map((column) => column.heading),
      ["$sol Earned", "Earned, in $usd", "Staked On"],
    );
  });

  test("with no price read, every value is missing and every amount is still given", () => {
    const [past] = tableFor([PAST], POOL, {}).rows;
    assert.deepEqual(past?.cells.slice(2, 7), [
      "2",
      "---",
      "0.25",
      "0.003",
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
