/**
 * The days of the staking activity map: which days a view of the map
 * shows, how they fall into weeks and months, and which of the map's
 * five steps a day's count of transactions is.
 *
 * The server counts the transactions that named the stake pool, by day
 * in UTC, and lists only the days that had one (`PoolActivity` of
 * `lib/staking/history.ts`). The map shows a year of days at a time:
 * the last twelve months, or one calendar year. A week is a column,
 * with its Sunday at the top.
 *
 * The count covers the days from `PoolActivity.from` to
 * `PoolActivity.to`. A day outside them has no square: nothing is
 * known of it, or it is yet to come.
 *
 * A day with no transaction is step 0. The other four steps divide the
 * counts by their logarithm, from one transaction to the most that any
 * day of the whole history had: each step starts at about the same
 * multiple of the step before it. So a day with one transaction shows,
 * and the busiest day does not push every other day into the lowest
 * step. The steps come from the whole history, so a color stands for
 * the same counts in every year.
 *
 * Nothing here touches the page: `activity-map.ts` shows what this
 * module works out.
 *
 * @module
 */
import type { PoolActivity } from "../../../lib/staking/history.ts";
import { countText } from "./format.ts";

/**
 * What the map shows at one time: the last twelve months, or one
 * calendar year, named by its number.
 */
export type Span = "recent" | number;

/** One day that has a square. */
export interface DaySquare {
  /** The day: how many days after 1970-01-01 it is, in UTC. */
  readonly at: number;
  /** How many transactions named the pool on it. */
  readonly transactions: number;
  /** Its step: 0 for no transaction, up to 4 for the most. */
  readonly step: number;
}

/** A month's name over the weeks it heads. */
export interface MonthRun {
  /** The month's short name, such as `Mar`. */
  readonly name: string;
  /** How many weeks, side by side, the name stands over. */
  readonly weeks: number;
}

/** What the map shows of one span. */
export interface ActivityView {
  /**
   * The weeks, the oldest first. Each has seven places, Sunday first;
   * `null` is a place without a square.
   */
  readonly weeks: ReadonlyArray<ReadonlyArray<DaySquare | null>>;
  /** The months' names over the weeks, in order. */
  readonly months: ReadonlyArray<MonthRun>;
  /** The days that have a square and had a transaction, oldest first. */
  readonly active: ReadonlyArray<DaySquare>;
  /** The transactions of all those days together. */
  readonly transactions: number;
  /** The first day that has a square; `null` when none has. */
  readonly first: number | null;
  /** The last day that has a square; `null` when none has. */
  readonly last: number | null;
}

/** How many milliseconds a day has. */
export const DAY_MS = 86_400_000;

/** How many days a week has. */
export const WEEK = 7;

/** How many steps a day with a transaction can be. */
const STEPS = 4;

/** The day of the week 1970-01-01 was: a Thursday, counted from Sunday. */
const FIRST_WEEKDAY = 4;

/** The days of the week, Sunday first. */
export const WEEKDAYS: ReadonlyArray<string> = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

/** The months' short names. */
const MONTHS: ReadonlyArray<string> = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/**
 * Numbers a day.
 *
 * @param year - The year.
 * @param month - The month, from 0 for January.
 * @param date - The day of the month.
 * @returns How many days after 1970-01-01 the day is, in UTC.
 */
function dayAt(year: number, month: number, date: number): number {
  return Math.floor(Date.UTC(year, month, date) / DAY_MS);
}

/** A day as the server names one: `YYYY-MM-DD`. */
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Numbers a day the server named.
 *
 * @param day - The day, as `YYYY-MM-DD`.
 * @returns How many days after 1970-01-01 it is, in UTC; `NaN` when
 *   the text is no day.
 */
export function dayNumber(day: string): number {
  if (!DAY.test(day)) {
    return Number.NaN;
  }
  return dayAt(
    Number(day.slice(0, 4)),
    Number(day.slice(5, 7)) - 1,
    Number(day.slice(8, 10)),
  );
}

/**
 * Writes a day.
 *
 * @param at - The day's number.
 * @returns The day, as `YYYY-MM-DD`.
 */
export function dayName(at: number): string {
  return new Date(at * DAY_MS).toISOString().slice(0, 10);
}

/**
 * Finds a day's place in its week.
 *
 * @param at - The day's number.
 * @returns From 0 for Sunday to 6 for Saturday.
 */
export function weekdayOf(at: number): number {
  return (((at + FIRST_WEEKDAY) % WEEK) + WEEK) % WEEK;
}

/**
 * Finds where the last twelve months before a day start.
 *
 * @param at - The day's number.
 * @returns The day after the same date a year earlier.
 */
function yearBefore(at: number): number {
  const day = new Date(at * DAY_MS);
  const month = day.getUTCMonth();
  const back = new Date(
    Date.UTC(day.getUTCFullYear() - 1, month, day.getUTCDate()),
  );
  /*- February 29 has no same date a year earlier. The date then runs
      on to March 1, which is the day after already. */
  return dayAt(
    back.getUTCFullYear(),
    back.getUTCMonth(),
    back.getUTCDate() + (back.getUTCMonth() === month ? 1 : 0),
  );
}

/**
 * Lists what the map can show: the last twelve months, then each
 * calendar year the count reaches, the latest first.
 *
 * @param activity - The pool's transactions by day.
 * @returns The spans, in the order their buttons stand.
 */
export function spansOf(activity: PoolActivity): Array<Span> {
  const first = new Date(dayNumber(activity.from) * DAY_MS).getUTCFullYear();
  const last = new Date(dayNumber(activity.to) * DAY_MS).getUTCFullYear();
  const years = Number.isFinite(first) && last >= first ? last - first + 1 : 0;
  return [
    "recent",
    ...Array.from({ length: years }, (_year, back) => last - back),
  ];
}

/**
 * Works out the steps from the whole history.
 *
 * @param activity - The pool's transactions by day.
 * @returns The least count of each of the four steps, lowest first:
 *   such as 1, 4, 12 and 38 when the busiest day had 124.
 */
export function boundsOf(activity: PoolActivity): ReadonlyArray<number> {
  const most = Math.max(1, ...activity.days.map((day) => day.transactions));
  const bounds = [1];
  for (let step = 1; step < STEPS; step += 1) {
    /*- Rounded first, so that a power that should be a whole number
        does not land a hair above it. */
    const even = Number((most ** (step / STEPS)).toFixed(9));
    bounds.push(Math.max((bounds[step - 1] ?? 0) + 1, Math.ceil(even)));
  }
  return bounds;
}

/**
 * Finds the step of a day's count.
 *
 * @param transactions - How many transactions the day had.
 * @param bounds - The least count of each step ({@link boundsOf}).
 * @returns 0 for none, up to 4 for the most.
 */
export function stepOf(
  transactions: number,
  bounds: ReadonlyArray<number>,
): number {
  return bounds.filter((least) => transactions >= least).length;
}

/**
 * Says which counts a step stands for.
 *
 * @param step - The step, from 1 to 4.
 * @param bounds - The least count of each step ({@link boundsOf}).
 * @returns Such as `4 to 11`, or `38 or more` for the highest step.
 */
export function stepText(step: number, bounds: ReadonlyArray<number>): string {
  const least = bounds[step - 1];
  const next = bounds[step];
  if (least === undefined) {
    return "";
  }
  if (next === undefined) {
    return `${countText(least)} or more`;
  }
  return next - 1 === least
    ? countText(least)
    : `${countText(least)} to ${countText(next - 1)}`;
}

/**
 * Names the months over the weeks. A week stands under the month its
 * last day is in, so a month's name starts over the week that holds
 * the month's first day.
 *
 * @param origin - The Sunday the first week starts on.
 * @param count - How many weeks there are.
 * @param end - The last day of the span.
 * @returns Each month's name, with how many weeks it stands over.
 */
function monthsOf(origin: number, count: number, end: number): Array<MonthRun> {
  const runs: Array<{ month: number; weeks: number }> = [];
  for (let week = 0; week < count; week += 1) {
    const last = Math.min(origin + week * WEEK + WEEK - 1, end);
    const month = new Date(last * DAY_MS).getUTCMonth();
    const run = runs.at(-1);
    if (run !== undefined && run.month === month) {
      run.weeks += 1;
    } else {
      runs.push({ month, weeks: 1 });
    }
  }
  return runs.map((run) => ({
    name: MONTHS[run.month] ?? "",
    weeks: run.weeks,
  }));
}

/**
 * Lays out the days of one span.
 *
 * @param activity - The pool's transactions by day.
 * @param span - What to show.
 * @param bounds - The least count of each step ({@link boundsOf}).
 * @returns The weeks, the months over them, and the days that had a
 *   transaction.
 */
export function viewOf(
  activity: PoolActivity,
  span: Span,
  bounds: ReadonlyArray<number>,
): ActivityView {
  const from = dayNumber(activity.from);
  const to = dayNumber(activity.to);
  const start = span === "recent" ? yearBefore(to) : dayAt(span, 0, 1);
  const end = span === "recent" ? to : dayAt(span, 11, 31);
  const first = Math.max(start, from);
  const last = Math.min(end, to);
  const counts = new Map(
    activity.days.map((day) => [dayNumber(day.day), day.transactions]),
  );
  const origin = start - weekdayOf(start);
  const count = Math.floor((end - origin) / WEEK) + 1;
  const weeks = Array.from({ length: count }, (_week, week) =>
    Array.from({ length: WEEK }, (_day, weekday): DaySquare | null => {
      const at = origin + week * WEEK + weekday;
      if (at < first || at > last) {
        return null;
      }
      const transactions = counts.get(at) ?? 0;
      return { at, transactions, step: stepOf(transactions, bounds) };
    }),
  );
  const active = weeks
    .flat()
    .filter(
      (square): square is DaySquare =>
        square !== null && square.transactions > 0,
    );
  return {
    weeks,
    months: monthsOf(origin, count, end),
    active,
    transactions: active.reduce((sum, day) => sum + day.transactions, 0),
    first: first <= last ? first : null,
    last: first <= last ? last : null,
  };
}

/**
 * Writes a count of transactions.
 *
 * @param count - How many.
 * @returns Such as `No transactions`, `1 transaction` or `124
 *   transactions`.
 */
export function transactionsText(count: number): string {
  if (count === 0) {
    return "No transactions";
  }
  return count === 1 ? "1 transaction" : `${countText(count)} transactions`;
}

/**
 * Writes a day with its day of the week.
 *
 * @param at - The day's number.
 * @returns Such as `Saturday 2024-06-01`.
 */
export function dateText(at: number): string {
  return `${WEEKDAYS[weekdayOf(at)] ?? ""} ${dayName(at)}`;
}

/**
 * Says when a span is, as the end of a sentence.
 *
 * @param span - The span.
 * @returns Such as `in the last 12 months` or `in 2024`.
 */
export function spanText(span: Span): string {
  return span === "recent" ? "in the last 12 months" : `in ${span}`;
}

/**
 * Sums a view up in one line: the map's headline.
 *
 * @param view - What the map shows.
 * @param span - The span it shows.
 * @returns Such as `33 transactions on 19 days in the last 12 months`.
 */
export function totalText(view: ActivityView, span: Span): string {
  const days = view.active.length;
  return view.transactions === 0
    ? `No transactions ${spanText(span)}`
    : `${transactionsText(view.transactions)} on ` +
        `${days === 1 ? "1 day" : `${countText(days)} days`} ` +
        spanText(span);
}
