/**
 * What each of the Stats section's five bar charts shows: its title,
 * its table's columns, and how the figures of a read become its bars.
 *
 * A bar here is words and one number: its name, how long it is, what
 * its tooltip says, and its row of the table. `charts.ts` draws the
 * bars and knows nothing of what they stand for. So a chart's bars,
 * its tooltip and its table are made together, from the same figures,
 * and cannot differ.
 *
 * Each chart also says its main finding in a sentence or two, for a
 * person who does not see the chart.
 *
 * @module
 */
import { formatShare } from "../../../lib/format-amount.ts";
import type { MonthGroup, StatsView } from "../../../lib/staking/stats.ts";
import type { Cell, Column } from "./chart-figure.ts";
import {
  NO_OPEN_STAKES,
  holderName,
  shorten,
  stakesText,
  type Words,
} from "./chart-words.ts";
import { countText } from "./format.ts";
import { sizeParts } from "./size-mark.ts";

/** A name along an axis: one line, or one line under another. */
export type Label = string | Array<string>;

/** One bar of a bar chart. */
export interface Bar {
  /** What the bar stands for, in full. */
  readonly name: string;
  /** The name along the axis: shortened, or in two lines. */
  readonly tick: Label;
  /** What stands in front of that name, larger than it; often nothing. */
  readonly symbol?: string;
  /** How long the bar is. */
  readonly value: number;
  /** The value in words: the line a tooltip leads with. */
  readonly lead: string;
  /** What else a tooltip says of the bar, a line each. */
  readonly more: ReadonlyArray<string>;
  /** The bar's row of the table. */
  readonly cells: ReadonlyArray<Cell>;
}

/** What a bar chart shows after one read. */
export interface BarView {
  /** The bars, in the order they are drawn. */
  readonly bars: ReadonlyArray<Bar>;
  /** The chart's main finding, in words. */
  readonly summary: string;
  /** Why there is nothing to draw; `null` when there is. */
  readonly empty: string | null;
}

/** One of the bar charts. */
export interface BarSpec {
  /** The key of the chart's help topic. */
  readonly key: string;
  /** The figure's title. */
  readonly title: string;
  /** What a screen reader says for the figure's circled "i". */
  readonly about: string;
  /** The sentence under the title. */
  readonly note: string;
  /** Whether the bars lie on their side, with their names at the left. */
  readonly sideways: boolean;
  /** Whether the bars count things, so the axis has whole numbers only. */
  readonly counts: boolean;
  /**
   * What the names along the axis are, where the names alone do not
   * say; `null` where they do.
   */
  readonly axis: string | null;
  /**
   * How many bars show at a time in a chart that scrolls sideways, and
   * what its note then says of it; `null` for a chart that shows all
   * its bars.
   */
  readonly inView: { readonly bars: number; readonly note: string } | null;
  /**
   * Lists the table's columns. The heading of a column of amounts names
   * their token, and its cells hold numbers alone.
   *
   * @param unit - How a label names the staked token.
   * @returns The columns.
   */
  readonly columns: (unit: string) => ReadonlyArray<Column>;
  /**
   * Turns the figures of a read into the chart's bars.
   *
   * @param stats - The figures.
   * @param words - Writes amounts, and links to the explorer.
   * @returns The bars, and the chart's main finding.
   */
  readonly view: (stats: StatsView, words: Words) => BarView;
}

/** The most characters of a staker's name along an axis. */
const STAKER_NAME = 18;

/** The most characters of a Sea Creature size along an axis. */
const SIZE_NAME = 24;

/** Writes a month: `Mar 2027`. */
const MONTH = new Intl.DateTimeFormat("en-US", {
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

/**
 * Writes the sentence under a chart's title.
 *
 * @param spec - The chart.
 * @param count - How many bars it has.
 * @returns The chart's note, and how to see the rest of a chart that has
 *   more bars than show at a time.
 */
export function noteOf(spec: BarSpec, count: number): string {
  return spec.inView !== null && count > spec.inView.bars
    ? `${spec.note} ${spec.inView.note}`
    : spec.note;
}

/**
 * Lists the columns of a chart by month.
 *
 * @param unit - How a label names the staked token.
 * @returns The columns.
 */
function monthColumns(unit: string): ReadonlyArray<Column> {
  return [
    { heading: "Month", numeric: false },
    { heading: `Tokens (${unit})`, numeric: true },
    { heading: "Stakes", numeric: true },
  ];
}

/**
 * Finds the bar with the largest value.
 *
 * @param bars - The bars.
 * @returns The largest; `undefined` when there are none.
 */
function largest(bars: ReadonlyArray<Bar>): Bar | undefined {
  return bars.reduce<Bar | undefined>(
    (most, bar) => (most === undefined || bar.value > most.value ? bar : most),
    undefined,
  );
}

/**
 * Names a month.
 *
 * @param month - The month, as `2027-03`.
 * @returns Such as `Mar 2027`; the text as it came when it is no month.
 */
function monthName(month: string): string {
  const first = Date.UTC(
    Number(month.slice(0, 4)),
    Number(month.slice(5, 7)) - 1,
  );
  return Number.isFinite(first) ? MONTH.format(first) : month;
}

/**
 * Turns the groups of lock-ups into bars.
 *
 * @param stats - The figures of a read.
 * @param words - Writes amounts.
 * @returns The chart's bars and its main finding.
 */
function lockupBars(stats: StatsView, words: Words): BarView {
  const bars = stats.lockups.map((group): Bar => {
    const from = countText(group.fromDays);
    const to = countText(group.toDays);
    const single = group.fromDays === group.toDays;
    const range = single ? to : `${from}–${to}`;
    const name = `${range} ${group.toDays === 1 ? "day" : "days"}`;
    const tokens = words.amount(group.tokens);
    const ofTokens = formatShare(group.tokenShare);
    const ofPool = formatShare(group.poolShare);
    return {
      name,
      /*- Two short lines, so that five groups stand side by side in a
          chart half a page wide. The axis says that they are days. */
      tick: single ? to : [`${from} to`, to],
      value: words.size(group.tokens),
      lead: tokens,
      more: [
        `${ofTokens} of all staked tokens`,
        `${ofPool} of the pool's shares`,
        stakesText(group.stakes),
      ],
      cells: [
        name,
        words.number(group.tokens),
        ofTokens,
        ofPool,
        countText(group.stakes),
      ],
    };
  });
  const most = largest(bars);
  return {
    bars,
    summary:
      `Bar chart of staked tokens in ${countText(bars.length)} groups by ` +
      `length of lock-up.` +
      (most === undefined
        ? ""
        : ` The most, ${most.lead}, are locked for ${most.name}: ` +
          `${most.more[0] ?? ""}.`),
    empty: stats.openStakes === 0 ? NO_OPEN_STAKES : null,
  };
}

/**
 * Turns groups of stakes by month into bars.
 *
 * @param groups - The groups, in the order they are drawn.
 * @param words - Writes amounts.
 * @returns The bars.
 */
function monthBars(
  groups: ReadonlyArray<MonthGroup>,
  words: Words,
): Array<Bar> {
  return groups.map((group): Bar => {
    const name =
      group.month === null ? "Unlocked Already" : monthName(group.month);
    return {
      name,
      tick: name.split(" "),
      value: words.size(group.tokens),
      lead: words.amount(group.tokens),
      more: [stakesText(group.stakes)],
      cells: [name, words.number(group.tokens), countText(group.stakes)],
    };
  });
}

/**
 * Says which months a chart by month runs over.
 *
 * @param bars - The bars of the months, in order.
 * @returns Such as `from Jan 2027 to Mar 2028`, or `in Jan 2027`.
 */
function monthSpan(bars: ReadonlyArray<Bar>): string {
  const first = bars[0]?.name ?? "";
  const last = bars.at(-1)?.name ?? "";
  return first === last ? `in ${first}` : `from ${first} to ${last}`;
}

/**
 * Says which months a chart by month runs over, and which of them has
 * the most.
 *
 * @param lead - How the sentence starts, up to the months.
 * @param months - The bars of the months, in order.
 * @returns The sentence, after a space; nothing when there is no
 *   month.
 */
function monthsText(lead: string, months: ReadonlyArray<Bar>): string {
  const most = largest(months);
  if (most === undefined) {
    return "";
  }
  return months.length === 1
    ? ` ${lead} ${monthSpan(months)}: ${most.lead}.`
    : ` ${lead} ${monthSpan(months)}: the most in one month is ` +
        `${most.lead}, in ${most.name}.`;
}

/**
 * Turns the stakes by the month they unlock into bars. The first bar
 * is the stakes that are unlocked already.
 *
 * @param stats - The figures of a read.
 * @param words - Writes amounts.
 * @returns The chart's bars and its main finding.
 */
function unlockBars(stats: StatsView, words: Words): BarView {
  const bars = monthBars(stats.unlocks, words);
  const already = stats.unlocks[0]?.month === null ? bars[0] : undefined;
  const months = already === undefined ? bars : bars.slice(1);
  return {
    bars,
    summary:
      `Bar chart of staked tokens by the month they unlock.` +
      (already === undefined
        ? monthsText("They unlock", months)
        : ` ${already.lead} is unlocked already.` +
          monthsText("The rest unlocks", months)),
    empty: stats.openStakes === 0 ? NO_OPEN_STAKES : null,
  };
}

/**
 * Turns the open stakes by the month they were made into bars.
 *
 * @param stats - The figures of a read.
 * @param words - Writes amounts.
 * @returns The chart's bars and its main finding.
 */
function depositBars(stats: StatsView, words: Words): BarView {
  const bars = monthBars(stats.deposits, words);
  return {
    bars,
    summary:
      `Bar chart of the tokens of open stakes by the month the stakes ` +
      `were made.` +
      monthsText("They were made", bars),
    empty: bars.length === 0 ? NO_OPEN_STAKES : null,
  };
}

/**
 * Turns the counts of stakers by Sea Creature size into bars.
 *
 * @param stats - The figures of a read.
 * @returns The chart's bars and its main finding.
 */
function sizeBars(stats: StatsView): BarView {
  const all = stats.sizes.reduce((sum, size) => sum + size.stakers, 0);
  const bars = stats.sizes.map((size): Bar => {
    const count = countText(size.stakers);
    const share = formatShare(all === 0 ? 0 : size.stakers / all);
    const { symbol, name } = sizeParts(size.seaCreature);
    return {
      name: size.seaCreature,
      tick: shorten(name, SIZE_NAME),
      symbol,
      value: size.stakers,
      lead: size.stakers === 1 ? "1 staker" : `${count} stakers`,
      more: [`${share} of all stakers`],
      cells: [{ size: size.seaCreature }, count, share],
    };
  });
  const most = largest(bars);
  return {
    bars,
    summary:
      `Bar chart of the number of stakers of each Sea Creature size.` +
      (most === undefined
        ? ""
        : ` The size with the most is ${most.name}: ${most.lead}.`),
    empty: bars.length === 0 ? NO_OPEN_STAKES : null,
  };
}

/**
 * Turns the largest stakers into bars.
 *
 * @param stats - The figures of a read.
 * @param words - Writes amounts, and links to the explorer.
 * @returns The chart's bars and its main finding.
 */
function stakerBars(stats: StatsView, words: Words): BarView {
  const bars = stats.topStakers.map((staker): Bar => {
    const name = holderName(staker.owner, staker.label);
    const ofPool = formatShare(staker.poolShare);
    return {
      name,
      tick: shorten(name, STAKER_NAME),
      value: words.size(staker.tokens),
      lead: words.amount(staker.tokens),
      more: [stakesText(staker.stakes), `${ofPool} of the pool's shares`],
      cells: [
        words.link(staker.owner, staker.label),
        words.number(staker.tokens),
        countText(staker.stakes),
        ofPool,
      ],
    };
  });
  const first = bars[0];
  return {
    bars,
    summary:
      (bars.length === 1
        ? `Bar chart of the staker with the largest share of the ` +
          `staking pool.`
        : `Bar chart of the ${countText(bars.length)} stakers with the ` +
          `largest shares of the staking pool.`) +
      (first === undefined
        ? ""
        : ` The largest, ${first.name}, has staked ${first.lead}: ` +
          `${first.more[1] ?? ""}.`),
    empty: bars.length === 0 ? NO_OPEN_STAKES : null,
  };
}

/** The five bar charts, in the order the section shows them. */
export const BAR_CHARTS: ReadonlyArray<BarSpec> = [
  {
    key: "chart-lockups",
    title: "Staked Tokens by Length of Lock-up",
    about: "About Staked Tokens by Length of Lock-up",
    note:
      "How the staked tokens are spread, from the shortest lock-ups to " +
      "the longest.",
    sideways: false,
    counts: false,
    axis: "Lock-up, in Days",
    inView: null,
    columns: (unit) => [
      { heading: "Lock-up", numeric: false },
      { heading: `Tokens (${unit})`, numeric: true },
      { heading: "Share of Staked Tokens", numeric: true },
      { heading: "Share of the Pool's Shares", numeric: true },
      { heading: "Stakes", numeric: true },
    ],
    view: lockupBars,
  },
  {
    key: "chart-unlocks",
    title: "When Stakes Unlock",
    about: "About When Stakes Unlock",
    note:
      "The staked tokens, by the month their lock-up ends. Months are " +
      "in UTC.",
    sideways: false,
    counts: false,
    axis: null,
    inView: null,
    columns: monthColumns,
    view: unlockBars,
  },
  {
    key: "chart-deposits",
    title: "Open Stakes by the Month They Were Made",
    about: "About Open Stakes by the Month They Were Made",
    note:
      "The tokens of the stakes open today, by the month each was made. " +
      "Months are in UTC.",
    sideways: false,
    counts: false,
    axis: null,
    inView: {
      bars: 24,
      note: "Two years show at a time: scroll sideways for more.",
    },
    columns: monthColumns,
    view: depositBars,
  },
  {
    key: "chart-sizes",
    title: "Stakers by Sea Creature Size",
    about: "About Stakers by Sea Creature Size",
    note:
      "How many stakers are of each size, by their share of the staking " +
      "pool.",
    sideways: true,
    counts: true,
    axis: null,
    inView: null,
    columns: () => [
      { heading: "Size", numeric: false },
      { heading: "Stakers", numeric: true },
      { heading: "Share of All Stakers", numeric: true },
    ],
    view: sizeBars,
  },
  {
    key: "chart-top-stakers",
    title: "The Largest Stakers",
    about: "About the Largest Stakers",
    note:
      "The stakers with the largest shares of the staking pool, the " +
      "largest first. A bar is the tokens a staker has staked.",
    sideways: true,
    counts: false,
    axis: null,
    inView: null,
    columns: (unit) => [
      { heading: "Staker", numeric: false },
      { heading: `Tokens Staked (${unit})`, numeric: true },
      { heading: "Stakes", numeric: true },
      { heading: "Share of the Pool's Shares", numeric: true },
    ],
    view: stakerBars,
  },
];
