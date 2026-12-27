/**
 * The geometry of the two stake timelines: where each stake's bar
 * lies, which stakes stand on which, and where the axis of days has
 * its marks.
 *
 * A timeline draws a stake as a bar over the days it is staked. The
 * bar is as high as the stake's tokens and what it earned in the same
 * token. Stakes that are staked at the same time stand on each other,
 * the oldest at the bottom. To place them, time is cut at every moment
 * a stake starts or ends. Between two cuts the same stakes are staked,
 * so each has one place there. A stake's place changes only when an
 * older stake under it ends. So a stake is drawn as a few pieces, side
 * by side, each standing lower than the one before
 * ({@link barPieces}).
 *
 * The days of an open stake that are still to come, up to the end of
 * its lock-up, are pieces of their own, since they are drawn fainter.
 *
 * The pool has too many stakes to draw each. There the same cuts give
 * stretches of time, and each stretch has the sums of the stakes that
 * are staked in it ({@link stretchesOf}).
 *
 * The axis of days is marked at the starts of days, months or years in
 * UTC, as closely as the marks' words have room ({@link dayTicks}).
 *
 * Nothing here touches the page or Chart.js: `stake-timeline.ts` and
 * `pool-timeline.ts` draw what this module works out.
 *
 * @module
 */
import { DAY_MS } from "./activity-days.ts";
import { TICK_SIZE } from "./chart-theme.ts";

/** A stake, as a timeline places it. */
export interface Span {
  /** When the stake was made, in milliseconds since 1970. */
  readonly from: number;
  /** When its bar ends. */
  readonly to: number;
  /** From when its days are still to come: `to` when none are. */
  readonly plannedFrom: number;
  /** How high its bar is: its tokens, and what it earned in them. */
  readonly height: number;
  /** What orders two stakes that were made at the same moment. */
  readonly rank: number;
}

/** One piece of a stake's bar: a rectangle. */
export interface BarPiece {
  /** The stake it is a piece of: its place in the list of stakes. */
  readonly span: number;
  /** When the piece starts. */
  readonly from: number;
  /** When it ends. */
  readonly to: number;
  /** What it stands on: the heights of the older stakes under it. */
  readonly base: number;
  /** Whether its days are still to come. */
  readonly planned: boolean;
}

/** A pin: what a stake earned in another token, at its bar's end. */
export interface Pin {
  /** The stake it is the pin of: its place in the list of stakes. */
  readonly span: number;
  /** Where it stands: when the stake's bar ends. */
  readonly at: number;
  /** How high it is: what the stake earned. */
  readonly height: number;
}

/** How a stake's bar is divided down its height, in pixels. */
export interface BarSplit {
  /** The height of the part of what the stake earned; 0 for none. */
  readonly earned: number;
  /** The gap under that part; 0 when there is no such part. */
  readonly gap: number;
  /** The height of the part of the stake's tokens. */
  readonly staked: number;
  /** The gap under the bar; 0 for a bar that stands on the axis. */
  readonly lift: number;
}

/** A stake, as the pool's timeline sums it. */
export interface Counted {
  /** When the stake was made, in milliseconds since 1970. */
  readonly from: number;
  /** When it stops counting. */
  readonly to: number;
  /** What it adds to each sum of a stretch it is staked in. */
  readonly amounts: ReadonlyArray<bigint>;
}

/** A stretch of time in which the same stakes are staked. */
export interface Stretch {
  /** When the stretch starts. */
  readonly from: number;
  /** When it ends. */
  readonly to: number;
  /** How many stakes are staked in it. */
  readonly stakes: number;
  /** Their amounts, summed: one sum for each amount a stake has. */
  readonly sums: ReadonlyArray<bigint>;
}

/** The span of time an axis of days shows. */
export interface TimeRange {
  /** Where the axis starts, in milliseconds since 1970. */
  readonly min: number;
  /** Where it ends. */
  readonly max: number;
}

/** How far apart the marks of the axis of days are. */
export interface TickStep {
  /** What the marks are counted in. */
  readonly unit: "day" | "month";
  /** How many of them lie between two marks. */
  readonly every: number;
}

/** The marks of the axis of days. */
export interface DayTicks {
  /** How far apart they are. */
  readonly step: TickStep;
  /** Where they are, in milliseconds since 1970, the earliest first. */
  readonly at: ReadonlyArray<number>;
}

/**
 * A piece that may still grow: its end moves on while the stretches
 * that follow leave its stake where it stands.
 */
interface Growing {
  /** The stake it is a piece of: its place in the list of stakes. */
  readonly span: number;
  /** When the piece starts. */
  readonly from: number;
  /** When it ends, as far as the stretches were walked. */
  to: number;
  /** What it stands on: the heights of the older stakes under it. */
  readonly base: number;
  /** Whether its days are still to come. */
  readonly planned: boolean;
}

/**
 * The gap between two parts of a bar, and between two bars that stand
 * on each other, in pixels.
 */
const BAR_GAP = 2;

/**
 * The least a part of what a stake earned is drawn, in pixels, and
 * the most of its bar's height that this least may take: a small
 * reward is drawn larger than it is, to be seen, and never so large
 * that it looks like much of the stake.
 */
const LEAST_EARNED = 3;
const LEAST_EARNED_SHARE = 0.25;

/** How much of its span an axis of days keeps clear at each end. */
const EDGE = 0.04;

/** The least an axis of days spans. */
const LEAST_SPAN = 2 * DAY_MS;

/** How many months a year has. */
const YEAR = 12;

/**
 * The room a mark of the axis of days needs, in pixels, by what it
 * writes: a day, a month, or a year alone.
 */
const DAY_ROOM = 7 * TICK_SIZE;
const MONTH_ROOM = 5 * TICK_SIZE;
const YEAR_ROOM = 4 * TICK_SIZE;

/** The day 1970-01-05 was, counted from 1970-01-01: a Monday. */
const FIRST_MONDAY = 4;

/**
 * The steps the marks may be apart, the closest first: a few days,
 * weeks from a Monday, months, quarters, half years and years.
 */
const STEPS: ReadonlyArray<TickStep> = [
  { unit: "day", every: 1 },
  { unit: "day", every: 2 },
  { unit: "day", every: 4 },
  { unit: "day", every: 7 },
  { unit: "day", every: 14 },
  { unit: "month", every: 1 },
  { unit: "month", every: 3 },
  { unit: "month", every: 6 },
  { unit: "month", every: YEAR },
  { unit: "month", every: 2 * YEAR },
  { unit: "month", every: 5 * YEAR },
  { unit: "month", every: 10 * YEAR },
  { unit: "month", every: 20 * YEAR },
  { unit: "month", every: 50 * YEAR },
  { unit: "month", every: 100 * YEAR },
];

/** Writes a day: `Mar 5`. */
const DAY_TEXT = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

/** Writes a day with its year: `Mar 5, 2026`. */
const DAY_YEAR_TEXT = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

/** Writes a month: `Mar`. */
const MONTH_TEXT = new Intl.DateTimeFormat("en-US", {
  month: "short",
  timeZone: "UTC",
});

/** Writes a month with its year: `Mar 2026`. */
const MONTH_YEAR_TEXT = new Intl.DateTimeFormat("en-US", {
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

/** Writes a year: `2026`. */
const YEAR_TEXT = new Intl.DateTimeFormat("en-US", {
  year: "numeric",
  timeZone: "UTC",
});

/**
 * Finds when a stake's bar ends. A stake that was unstaked ends then.
 * An open stake is still staked once its lock-up is over, so it ends
 * at the end of its lock-up or now, whichever is later. A stake that
 * is no longer open, and whose unstake was not found, ends now.
 *
 * @param stake - The stake: whether it is open, when its lock-up ends,
 *   and when it was unstaked.
 * @param now - The chain's clock, in milliseconds since 1970.
 * @returns When the bar ends.
 */
export function barEnd(
  stake: {
    readonly open: boolean;
    readonly unlocksAt: number;
    readonly endedAt: number | null;
  },
  now: number,
): number {
  if (stake.open) {
    return Math.max(stake.unlocksAt, now);
  }
  return stake.endedAt ?? now;
}

/**
 * Lists the moments that cut time: each one once, the earliest first.
 *
 * @param moments - The moments, in any order.
 * @returns The cuts.
 */
function cutsOf(moments: ReadonlyArray<number>): Array<number> {
  return [...new Set(moments)].sort((one, other) => one - other);
}

/**
 * Orders stakes as they stand on each other: the oldest first, and of
 * two made at the same moment the one of lower rank.
 *
 * @param spans - The stakes.
 * @returns Each stake's place in the list, in that order.
 */
function standing(spans: ReadonlyArray<Span>): Array<number> {
  const rankOf = (at: number): number => spans[at]?.rank ?? 0;
  const fromOf = (at: number): number => spans[at]?.from ?? 0;
  return spans
    .map((_span, at) => at)
    .sort(
      (one, other) =>
        fromOf(one) - fromOf(other) ||
        rankOf(one) - rankOf(other) ||
        one - other,
    );
}

/**
 * Cuts each stake's bar into its pieces.
 *
 * Time is cut where a stake starts, ends, or turns from days gone by
 * to days still to come. Between two cuts each stake that is staked
 * stands on the older ones. A stake's piece runs on over the next cut
 * while it stands as high as before and its days are of the same
 * kind.
 *
 * @param spans - The stakes.
 * @returns The pieces: each stake's in order of time. A stake that
 *   ends when it starts has none.
 */
export function barPieces(spans: ReadonlyArray<Span>): Array<BarPiece> {
  const cuts = cutsOf(
    spans.flatMap((span) => [span.from, span.to, span.plannedFrom]),
  );
  const order = standing(spans);
  const growing = new Map<number, Growing>();
  const done: Array<BarPiece> = [];
  const close = (at: number): void => {
    const piece = growing.get(at);
    if (piece !== undefined) {
      done.push({ ...piece });
      growing.delete(at);
    }
  };
  cuts.forEach((from, index) => {
    const to = cuts[index + 1];
    if (to === undefined) {
      return;
    }
    let base = 0;
    for (const at of order) {
      const span = spans[at];
      if (span === undefined || span.from > from || span.to < to) {
        close(at);
        continue;
      }
      const planned = from >= span.plannedFrom;
      const piece = growing.get(at);
      if (
        piece !== undefined &&
        piece.base === base &&
        piece.planned === planned
      ) {
        piece.to = to;
      } else {
        close(at);
        growing.set(at, { span: at, from, to, base, planned });
      }
      base += span.height;
    }
  });
  for (const at of order) {
    close(at);
  }
  return done;
}

/**
 * Finds how high the stakes stand at their highest.
 *
 * @param spans - The stakes.
 * @param pieces - Their pieces, from {@link barPieces}.
 * @returns The top of the highest piece; 0 when there is none.
 */
export function highestTop(
  spans: ReadonlyArray<Span>,
  pieces: ReadonlyArray<BarPiece>,
): number {
  return pieces.reduce(
    (top, piece) =>
      Math.max(top, piece.base + (spans[piece.span]?.height ?? 0)),
    0,
  );
}

/**
 * Lists the pins of the stakes that earned something in another
 * token. Each stands where its stake's bar ends.
 *
 * @param spans - The stakes.
 * @param heights - What each stake earned in the other token.
 * @returns The pins, the highest first. A chart that draws them in
 *   this order draws a lower pin over a higher one that stands at the
 *   same place, so both show.
 */
export function pinsOf(
  spans: ReadonlyArray<Span>,
  heights: ReadonlyArray<number>,
): Array<Pin> {
  return spans
    .map((span, at) => ({ span: at, at: span.to, height: heights[at] ?? 0 }))
    .filter((pin) => pin.height > 0)
    .sort((one, other) => other.height - one.height);
}

/**
 * Divides a stake's bar down its height: the part of what it earned
 * at the top, a gap, and the part of its tokens. A bar that stands on
 * another leaves a gap under it. The bar's top stays where it is, so
 * the gaps are taken from the part of the tokens. A part of what the
 * stake earned is drawn at least a few pixels high, so that a small
 * reward shows, yet no more than a quarter of a low bar. It is left
 * out where it would be thinner than a pixel. A bar of some height is
 * drawn at least a pixel high. One of no height has no parts.
 *
 * @param height - The bar's height, in pixels.
 * @param earned - How much of it is what the stake earned.
 * @param lifted - Whether the bar stands on another.
 * @returns The heights of the parts and of the gaps.
 */
export function splitBar(
  height: number,
  earned: number,
  lifted: boolean,
): BarSplit {
  if (!(height > 0)) {
    return { earned: 0, gap: 0, staked: 0, lift: 0 };
  }
  const lift = lifted && height > BAR_GAP + 1 ? BAR_GAP : 0;
  const room = Math.max(1, height - lift);
  const most = room - BAR_GAP - 1;
  const least = Math.min(LEAST_EARNED, (room - BAR_GAP) * LEAST_EARNED_SHARE);
  const drawn = Math.min(Math.max(earned, least), most);
  if (!(earned > 0) || drawn < 1) {
    return { earned: 0, gap: 0, staked: room, lift };
  }
  return {
    earned: drawn,
    gap: BAR_GAP,
    staked: room - drawn - BAR_GAP,
    lift,
  };
}

/**
 * Sums the stakes of each stretch of time.
 *
 * Time is cut where a stake starts or stops counting, and at the
 * other moments given. A stake counts in every stretch from its start
 * to its end.
 *
 * @param stakes - The stakes. Each has as many amounts as the first.
 * @param also - Other moments to cut time at, such as now.
 * @returns The stretches, the earliest first: from the first cut to
 *   the last, with none left out.
 */
export function stretchesOf(
  stakes: ReadonlyArray<Counted>,
  also: ReadonlyArray<number>,
): Array<Stretch> {
  const counted = stakes.filter((stake) => stake.to > stake.from);
  const cuts = cutsOf([
    ...counted.flatMap((stake) => [stake.from, stake.to]),
    ...also,
  ]);
  const starting = [...counted].sort((one, other) => one.from - other.from);
  const ending = [...counted].sort((one, other) => one.to - other.to);
  const sums = (counted[0]?.amounts ?? []).map(() => 0n);
  const add = (stake: Counted, sign: bigint): void => {
    sums.forEach((sum, at) => {
      sums[at] = sum + sign * (stake.amounts[at] ?? 0n);
    });
  };
  const stretches: Array<Stretch> = [];
  let started = 0;
  let ended = 0;
  cuts.forEach((from, index) => {
    const to = cuts[index + 1];
    if (to === undefined) {
      return;
    }
    for (
      let stake = starting[started];
      stake !== undefined && stake.from <= from;
      stake = starting[started]
    ) {
      add(stake, 1n);
      started += 1;
    }
    for (
      let stake = ending[ended];
      stake !== undefined && stake.to <= from;
      stake = ending[ended]
    ) {
      add(stake, -1n);
      ended += 1;
    }
    stretches.push({ from, to, stakes: started - ended, sums: [...sums] });
  });
  return stretches;
}

/**
 * Finds the stretch a moment lies in.
 *
 * @param stretches - The stretches, from {@link stretchesOf}.
 * @param moment - The moment, in milliseconds since 1970.
 * @returns The stretch that starts at or before the moment and ends
 *   after it; `undefined` when the moment lies outside them all.
 */
export function stretchAt(
  stretches: ReadonlyArray<Stretch>,
  moment: number,
): Stretch | undefined {
  let low = 0;
  let high = stretches.length - 1;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const stretch = stretches[middle];
    if (stretch === undefined) {
      return undefined;
    }
    if (moment < stretch.from) {
      high = middle - 1;
    } else if (moment >= stretch.to) {
      low = middle + 1;
    } else {
      return stretch;
    }
  }
  return undefined;
}

/**
 * Fits an axis of days to a span of time: a little wider than the
 * span, so that what stands at its ends is clear of the chart's
 * edges, and never less than two days.
 *
 * @param from - The start of the span, in milliseconds since 1970.
 * @param to - Its end.
 * @returns Where the axis starts and ends.
 */
export function timeRange(from: number, to: number): TimeRange {
  const span = Math.max(to - from, LEAST_SPAN);
  const start = (from + to - span) / 2;
  const edge = span * EDGE;
  return { min: start - edge, max: start + span + edge };
}

/**
 * Finds the moment a month starts, in UTC.
 *
 * @param month - The month: twelve times its year, plus its place in
 *   the year from 0 for January.
 * @returns The moment, in milliseconds since 1970.
 */
function monthStart(month: number): number {
  return Date.UTC(Math.floor(month / YEAR), month % YEAR, 1);
}

/**
 * Counts the months up to a moment's own, in UTC.
 *
 * @param at - The moment, in milliseconds since 1970.
 * @returns Twelve times the moment's year, plus its month's place in
 *   the year from 0 for January.
 */
function monthOf(at: number): number {
  const date = new Date(at);
  return date.getUTCFullYear() * YEAR + date.getUTCMonth();
}

/**
 * Lists the marks of one step that lie in a span of time.
 *
 * @param step - How far apart the marks are.
 * @param min - The start of the span.
 * @param max - Its end.
 * @param most - The most marks that are of use.
 * @returns The marks, the earliest first; `null` when there are more
 *   of them than that.
 */
function marksOf(
  step: TickStep,
  min: number,
  max: number,
  most: number,
): Array<number> | null {
  const marks: Array<number> = [];
  const days = step.unit === "day";
  const whenOf = days ? (count: number) => count * DAY_MS : monthStart;
  /*- Days are counted so that a week's marks fall on Mondays. Months
      are counted so that a quarter's fall on January, April, July and
      October, and a year's on January. */
  const shift = days ? FIRST_MONDAY : 0;
  const first = days ? Math.ceil(min / DAY_MS) : monthOf(min);
  let count = shift + Math.ceil((first - shift) / step.every) * step.every;
  while (whenOf(count) < min) {
    count += step.every;
  }
  for (; whenOf(count) <= max; count += step.every) {
    if (marks.length === most) {
      return null;
    }
    marks.push(whenOf(count));
  }
  return marks;
}

/**
 * Tells how much room a mark of a step needs.
 *
 * @param step - How far apart the marks are.
 * @returns The room, in pixels.
 */
function roomOf(step: TickStep): number {
  if (step.unit === "day") {
    return DAY_ROOM;
  }
  return step.every % YEAR === 0 ? YEAR_ROOM : MONTH_ROOM;
}

/**
 * Finds the least time between two marks that are neighbors.
 *
 * @param marks - The marks, the earliest first.
 * @returns The time, in milliseconds; `Infinity` for fewer than two
 *   marks.
 */
function leastGap(marks: ReadonlyArray<number>): number {
  return Math.min(
    Infinity,
    ...marks.slice(1).map((at, before) => at - (marks[before] ?? at)),
  );
}

/**
 * Chooses the marks of the axis of days: as close together as there
 * is room for.
 *
 * @param min - The start of the axis, in milliseconds since 1970.
 * @param max - Its end.
 * @param width - How wide the axis is, in pixels.
 * @returns The marks, and how far apart they are.
 */
export function dayTicks(min: number, max: number, width: number): DayTicks {
  for (const step of STEPS) {
    const room = roomOf(step);
    /*- So many marks, each with its room, are as wide as the axis:
        with more, the step is too close. */
    const at = marksOf(step, min, max, Math.floor(width / room) + 1);
    if (at !== null && leastGap(at) * width >= room * (max - min)) {
      return { step, at };
    }
  }
  /*- A span of many centuries: no step fits, so the axis has no
      marks. */
  return { step: { unit: "month", every: 100 * YEAR }, at: [] };
}

/**
 * Writes a mark of the axis of days. The first mark names its year,
 * and so does the first mark of every later year, so that each mark
 * can be placed in its year.
 *
 * @param at - The mark, in milliseconds since 1970.
 * @param step - How far apart the marks are.
 * @param before - The mark before it; `null` for the first mark.
 * @returns Such as `Mar 5`, `Mar`, `Jan 2027` or `2027`.
 */
export function tickText(
  at: number,
  step: TickStep,
  before: number | null,
): string {
  if (step.unit === "month" && step.every % YEAR === 0) {
    return YEAR_TEXT.format(at);
  }
  const yearOf = (moment: number): number => new Date(moment).getUTCFullYear();
  const named = before === null || yearOf(before) !== yearOf(at);
  if (step.unit === "day") {
    return (named ? DAY_YEAR_TEXT : DAY_TEXT).format(at);
  }
  return (named ? MONTH_YEAR_TEXT : MONTH_TEXT).format(at);
}

/**
 * Writes a day in UTC.
 *
 * @param at - A moment of the day, in milliseconds since 1970.
 * @returns Such as `Mar 5, 2026`.
 */
export function dayText(at: number): string {
  return DAY_YEAR_TEXT.format(at);
}

/**
 * Lists the starts of the months of a span of time, in UTC.
 *
 * @param min - The start of the span, in milliseconds since 1970.
 * @param max - Its end.
 * @returns The start of each month that begins in the span, the
 *   earliest first.
 */
export function monthStarts(min: number, max: number): Array<number> {
  const starts: Array<number> = [];
  let month = monthOf(min);
  if (monthStart(month) < min) {
    month += 1;
  }
  for (; monthStart(month) <= max; month += 1) {
    starts.push(monthStart(month));
  }
  return starts;
}
