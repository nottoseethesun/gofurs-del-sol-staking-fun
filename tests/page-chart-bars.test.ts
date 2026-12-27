/**
 * Tests of the bar charts of the Stats section
 * (`app/staking/ui/chart-bars.ts`), as far as they need no browser: the
 * table that says a chart's figures. The heading of a column of amounts
 * names the staked token, and its cells hold numbers alone.
 *
 * The figures are made up. They are of the shape the server sends.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { BAR_CHARTS, type Bar } from "../app/staking/ui/chart-bars.ts";
import type { Cell } from "../app/staking/ui/chart-figure.ts";
import type { StatsView } from "../lib/staking/stats.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import { pageWords } from "./helpers/page-views.ts";
import { sampleViews } from "./helpers/server-fakes.ts";

/** The space between a number and its token, which never breaks. */
const TIED = "\u00a0";

/** The figures of a read. */
const STATS: StatsView = {
  ...sampleViews().stats,
  lockups: [
    {
      fromDays: 60,
      toDays: 90,
      stakes: 2,
      tokens: "1234567000",
      tokenShare: 0.25,
      poolShare: 0.2,
    },
  ],
  unlocks: [
    { month: null, stakes: 1, tokens: "5000000" },
    { month: "2027-03", stakes: 3, tokens: "750000" },
  ],
  deposits: [{ month: "2024-04", stakes: 61, tokens: "71519999" }],
  sizes: [
    { seaCreature: "🦈 Super Shark", stakers: 3 },
    { seaCreature: "🐋 Winning Whale", stakers: 1 },
  ],
  topStakers: [
    {
      owner: dummyAddress(40),
      label: "Treasury",
      tokens: "2500000",
      stakes: 1,
      poolShare: 0.5,
    },
  ],
};

/** A chart as it is drawn, and as its table says it. */
interface Shown {
  /** The table's headings. */
  readonly headings: ReadonlyArray<string>;
  /** The table's rows. */
  readonly rows: ReadonlyArray<ReadonlyArray<Cell>>;
  /** The chart's bars. */
  readonly bars: ReadonlyArray<Bar>;
}

/**
 * Shows the figures in one of the charts.
 *
 * @param key - The chart's key.
 * @returns The chart, and its table.
 */
function shownIn(key: string): Shown {
  const chart = BAR_CHARTS.find((each) => each.key === key);
  assert.ok(chart, key);
  const { bars } = chart.view(STATS, pageWords());
  return {
    headings: chart.columns("$gofurs").map(({ heading }) => heading),
    rows: bars.map(({ cells }) => cells),
    bars,
  };
}

describe("the table of a chart of the Stats section", () => {
  test("names the token over the tokens of each length of lock-up", () => {
    const { headings, rows } = shownIn("chart-lockups");
    assert.deepEqual(headings, [
      "Lock-up",
      "Tokens ($gofurs)",
      "Share of Staked Tokens",
      "Share of the Pool's Shares",
      "Stakes",
    ]);
    assert.deepEqual(rows, [["60–90 days", "1,234.56", "25%", "20%", "2"]]);
  });

  test("names it over the tokens of each month", () => {
    const headings = ["Month", "Tokens ($gofurs)", "Stakes"];
    const made = shownIn("chart-deposits");
    assert.deepEqual(made.headings, headings);
    assert.deepEqual(made.rows, [["Apr 2024", "71.51", "61"]]);
    const unlocked = shownIn("chart-unlocks");
    assert.deepEqual(unlocked.headings, headings);
    assert.deepEqual(unlocked.rows, [
      ["Unlocked Already", "5", "1"],
      ["Mar 2027", "0.75", "3"],
    ]);
  });

  test("names it over the tokens of the largest stakers", () => {
    const { headings, rows } = shownIn("chart-top-stakers");
    assert.deepEqual(headings, [
      "Staker",
      "Tokens Staked ($gofurs)",
      "Stakes",
      "Share of the Pool's Shares",
    ]);
    assert.deepEqual(rows[0]?.slice(1), ["2.5", "1", "50%"]);
  });

  test("has each Sea Creature size as a size, for its symbol to be written larger", () => {
    const { headings, rows } = shownIn("chart-sizes");
    assert.deepEqual(headings, ["Size", "Stakers", "Share of All Stakers"]);
    assert.deepEqual(rows, [
      [{ size: "🦈 Super Shark" }, "3", "75%"],
      [{ size: "🐋 Winning Whale" }, "1", "25%"],
    ]);
  });

  test("has a cell for each column, in every chart", () => {
    for (const { key } of BAR_CHARTS) {
      const { headings, rows } = shownIn(key);
      assert.ok(rows.length > 0, key);
      for (const row of rows) {
        assert.equal(row.length, headings.length, key);
      }
    }
  });
});

describe("a bar", () => {
  test("says its amount with the token where a pointer rests on it, since no heading names it there", () => {
    const [bar] = shownIn("chart-deposits").bars;
    assert.equal(bar?.lead, `$gofurs${TIED}71.51`);
  });

  test("has a size's symbol apart from its name along the axis, and the two together in words", () => {
    const [bar] = shownIn("chart-sizes").bars;
    assert.equal(bar?.symbol, "🦈");
    assert.equal(bar.tick, "Super Shark");
    assert.equal(bar.name, "🦈 Super Shark");
  });
});
