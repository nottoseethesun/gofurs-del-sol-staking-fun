/**
 * How the page writes what it shows: addresses, times, amounts,
 * lock-ups and Sea Creature sizes.
 *
 * Every time is written twice, in UTC and in the browser's own time
 * zone, each with its zone's code. The two lines that say when figures
 * were read are the exception, the one in Your Stakes and the one in
 * Stats: theirs is in local time alone. The time at which a stake would
 * unlock, in its preview, has the day of the week in front. A value the
 * page does not have is written as {@link MISSING}.
 *
 * @module
 */
import { formatAmount, formatShare } from "../../../lib/format-amount.ts";
import type { SizedShare } from "../../../lib/staking/view-types.ts";

/** What stands for a value the page does not have. */
export const MISSING = "---";

/**
 * What stands between two values in one line. Where they need two lines,
 * the first ends behind the dot.
 */
export const DOT = "\u00a0· ";

/** How many seconds a day has. */
export const DAY_SECONDS = 86_400;

/** How many lamports one SOL is: nine decimal places. */
const SOL_DECIMALS = 9;

/** A time in one zone, in its parts. */
interface TimeParts {
  /** The day of the week, by its full name, such as `Friday`. */
  readonly weekday: string;
  /** The date, such as `2026-12-25`. */
  readonly date: string;
  /** The time of day with its zone's code, such as `15:42 UTC`. */
  readonly clock: string;
}

/** A time that names the day of the week, in the two parts of its text. */
export interface DayAndClock {
  /** The day of the week and the date, such as `Friday, 2026-12-25`. */
  readonly day: string;
  /** The time of day with its zone's code, such as `15:42 UTC`. */
  readonly clock: string;
}

/** A token, as far as writing an amount of it needs. */
export interface TokenText {
  /** Its ticker. */
  readonly symbol: string;
  /** How many decimal places its smallest unit is. */
  readonly decimals: number;
}

/**
 * Shortens an address to its first and last four characters.
 *
 * @param address - The address.
 * @returns Such as `4xnx…hwmr`.
 */
export function elide(address: string): string {
  return address.length <= 11
    ? address
    : `${address.slice(0, 4)}…${address.slice(-4)}`;
}

/**
 * Works out what a clock and a calendar on the wall would show in one
 * zone.
 *
 * @param ms - The time, in milliseconds since 1970.
 * @param timeZone - The zone; the browser's own when omitted.
 * @param seconds - Whether to write the seconds.
 * @returns The time's parts.
 */
function timeParts(
  ms: number,
  timeZone: string | undefined,
  seconds: boolean,
): TimeParts {
  const parts = new Intl.DateTimeFormat("en-US", {
    ...(timeZone === undefined ? {} : { timeZone }),
    weekday: "long",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    ...(seconds ? { second: "2-digit" } : {}),
    hourCycle: "h23",
    timeZoneName: "short",
  }).formatToParts(new Date(ms));
  const part = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((item) => item.type === type)?.value ?? "";
  const clock = seconds
    ? `${part("hour")}:${part("minute")}:${part("second")}`
    : `${part("hour")}:${part("minute")}`;
  return {
    weekday: part("weekday"),
    date: `${part("year")}-${part("month")}-${part("day")}`,
    clock: `${clock} ${part("timeZoneName")}`,
  };
}

/**
 * Writes a time in one zone.
 *
 * @param ms - The time, in milliseconds since 1970.
 * @param timeZone - The zone; the browser's own when omitted.
 * @param seconds - Whether to write the seconds.
 * @returns Such as `2026-12-25 15:42 UTC`.
 */
function stamp(
  ms: number,
  timeZone: string | undefined,
  seconds: boolean,
): string {
  const { date, clock } = timeParts(ms, timeZone, seconds);
  return `${date} ${clock}`;
}

/**
 * Writes a time in UTC and in local time, each with its zone's code,
 * as two texts: for a place too narrow to hold both on one line.
 *
 * @param ms - The time, in milliseconds since 1970.
 * @param options - `seconds` writes the seconds; `timeZone` names the
 *   local zone, which is the browser's own when omitted.
 * @returns The time in UTC and then in local time, such as
 *   `2026-12-25 15:42 UTC` and `2026-12-25 10:42 EST`; `null` for a
 *   time that is no number.
 */
export function utcAndLocal(
  ms: number,
  options: { readonly seconds?: boolean; readonly timeZone?: string } = {},
): readonly [string, string] | null {
  if (!Number.isFinite(ms)) {
    return null;
  }
  const seconds = options.seconds === true;
  return [stamp(ms, "UTC", seconds), stamp(ms, options.timeZone, seconds)];
}

/**
 * Writes a time in UTC and in local time, each with its zone's code.
 *
 * @param ms - The time, in milliseconds since 1970.
 * @param options - `seconds` writes the seconds; `timeZone` names the
 *   local zone, which is the browser's own when omitted.
 * @returns Such as `2026-12-25 15:42 UTC · 2026-12-25 10:42 EST`.
 */
export function bothTimes(
  ms: number,
  options: { readonly seconds?: boolean; readonly timeZone?: string } = {},
): string {
  return utcAndLocal(ms, options)?.join(DOT) ?? MISSING;
}

/**
 * Writes a time in local time alone, with its zone's code.
 *
 * @param ms - The time, in milliseconds since 1970.
 * @param options - `seconds` writes the seconds; `timeZone` names the
 *   local zone, which is the browser's own when omitted.
 * @returns Such as `2026-12-25 10:42 EST`.
 */
export function localTime(
  ms: number,
  options: { readonly seconds?: boolean; readonly timeZone?: string } = {},
): string {
  return utcAndLocal(ms, options)?.[1] ?? MISSING;
}

/**
 * Writes a time in UTC and in local time, each with the day of the week
 * in front.
 *
 * @param ms - The time, in milliseconds since 1970.
 * @param timeZone - The local zone; the browser's own when omitted.
 * @returns The time in UTC and then in local time, each such as
 *   `Friday, 2026-12-25` and `15:42 UTC`; `null` for a time that is no
 *   number.
 */
export function daysAndClocks(
  ms: number,
  timeZone?: string,
): readonly [DayAndClock, DayAndClock] | null {
  if (!Number.isFinite(ms)) {
    return null;
  }
  const inZone = (zone: string | undefined): DayAndClock => {
    const { weekday, date, clock } = timeParts(ms, zone, false);
    return { day: `${weekday}, ${date}`, clock };
  };
  return [inZone("UTC"), inZone(timeZone)];
}

/**
 * Writes an amount of a token.
 *
 * @param amount - The amount, in the token's smallest unit.
 * @param token - The token.
 * @param places - The most decimal places to write; all when omitted.
 * @returns Such as `468.69 GOFURS`.
 */
export function tokenText(
  amount: string | bigint,
  token: TokenText,
  places?: number,
): string {
  return `${formatAmount(BigInt(amount), token.decimals, places)} ${token.symbol}`;
}

/**
 * Names a token as a label does. The staked token has a text of its own
 * for that, in the settings (`text` in `token-logo.json`).
 *
 * @param token - The token.
 * @returns Such as `$sol`.
 */
export function unitText(token: Pick<TokenText, "symbol">): string {
  return `$${token.symbol.toLowerCase()}`;
}

/**
 * Writes an amount of SOL.
 *
 * @param lamports - The amount, in lamports.
 * @param places - The most decimal places to write.
 * @returns Such as `0.0274 SOL`.
 */
export function solText(lamports: string | bigint, places = 6): string {
  return tokenText(lamports, { symbol: "SOL", decimals: SOL_DECIMALS }, places);
}

/**
 * Writes a whole number with its digits grouped in threes.
 *
 * @param value - The number.
 * @returns Such as `1,095`.
 */
export function countText(value: number): string {
  return Math.round(value).toLocaleString("en-US");
}

/**
 * Writes a lock-up in days.
 *
 * @param seconds - The lock-up, in seconds.
 * @returns Such as `1,095 days`.
 */
export function daysText(seconds: number): string {
  const days = Math.round(seconds / DAY_SECONDS);
  return `${countText(days)} ${days === 1 ? "day" : "days"}`;
}

/**
 * Writes a weight.
 *
 * @param weight - The weight: 1 for the base weight.
 * @returns Such as `×1.29`.
 */
export function weightText(weight: number): string {
  return `×${Number(weight.toFixed(4))}`;
}

/**
 * Writes how long it is from one time to another.
 *
 * @param fromMs - The earlier time.
 * @param toMs - The later time.
 * @returns Such as `412 days`, `3 hours` or `less than a minute`.
 */
export function spanText(fromMs: number, toMs: number): string {
  const minutes = Math.max(0, Math.floor((toMs - fromMs) / 60_000));
  if (minutes < 1) {
    return "less than a minute";
  }
  const plural = (count: number, unit: string): string =>
    `${countText(count)} ${unit}${count === 1 ? "" : "s"}`;
  if (minutes < 120) {
    return plural(minutes, "minute");
  }
  const hours = Math.floor(minutes / 60);
  return hours < 48
    ? plural(hours, "hour")
    : plural(Math.floor(hours / 24), "day");
}

/**
 * Writes a share with its Sea Creature size.
 *
 * @param sized - The share and its size; `null` when there is none.
 * @returns Such as `🦈 Super Shark`.
 */
export function sizeText(sized: SizedShare | null): string {
  return sized === null ? MISSING : sized.seaCreature;
}

/**
 * Writes a share as a percentage of something.
 *
 * @param sized - The share; `null` when there is none.
 * @param of - What it is a share of, such as `of the staking pool`.
 * @returns Such as `2.66% of the staking pool`.
 */
export function shareText(sized: SizedShare | null, of: string): string {
  return sized === null ? MISSING : `${formatShare(sized.share)} ${of}`;
}
