/**
 * What the person types into the stake form, read and checked: an
 * amount of the token, and a lock-up in days. It also holds what the
 * server is asked about the stake the two make up.
 *
 * Each check ends in the value, or in a sentence that says what to
 * change. An amount is read as written, digit for digit, and never
 * through a floating-point number, so it reaches the network exact.
 * A comma is refused, and not guessed at: `1,5` means one and a half
 * to one reader and fifteen to another.
 *
 * Nothing here touches the page, so the tests call it directly.
 *
 * @module
 */
import { formatAmount, typedDigits } from "../../../lib/format-amount.ts";
import type { PreviewBody } from "../../../lib/staking/api-paths.ts";
import { DAY_SECONDS, countText } from "./format.ts";

/** A value that was read, or why it could not be. */
export type Read<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly problem: string };

/** A token, as far as reading an amount of it needs. */
export interface InputToken {
  /** Its ticker. */
  readonly symbol: string;
  /** How many decimal places its smallest unit is. */
  readonly decimals: number;
}

/** The lock-ups a pool takes, in whole days. */
export interface DaysRange {
  /** The shortest. */
  readonly min: number;
  /** The longest. */
  readonly max: number;
}

/** The largest amount the network holds in one number: 2^64 - 1. */
const LARGEST = 18_446_744_073_709_551_615n;

/** A whole number. */
const WHOLE = /^\d+$/;

/**
 * Says that a value could not be read.
 *
 * @param problem - What to change, in a sentence.
 * @returns The failed read.
 */
function refuse<T>(problem: string): Read<T> {
  return { ok: false, problem };
}

/**
 * Reads an amount of a token.
 *
 * @param text - What was typed.
 * @param token - The token.
 * @param balance - What the wallet holds, in the token's smallest
 *   unit; `null` when no wallet is connected.
 * @returns The amount, in the token's smallest unit, or what to change.
 */
export function readAmount(
  text: string,
  token: InputToken,
  balance: bigint | null,
): Read<bigint> {
  const typed = text.trim();
  if (typed === "") {
    return refuse("Enter the amount to stake.");
  }
  const digits = typedDigits(typed);
  if (digits === null) {
    return refuse(
      "Write the amount in digits, with a point for decimals: " +
        "1500.25, and not 1,500.25.",
    );
  }
  const { whole, fraction } = digits;
  if (fraction.length > token.decimals) {
    return refuse(
      `${token.symbol} has at most ${token.decimals} decimal places.`,
    );
  }
  const amount = BigInt(whole + fraction.padEnd(token.decimals, "0"));
  if (amount === 0n) {
    return refuse("The amount must be more than zero.");
  }
  if (amount > LARGEST) {
    return refuse("That is more than the network holds in one amount.");
  }
  if (balance !== null && amount > balance) {
    return refuse(
      `This wallet holds ${formatAmount(balance, token.decimals)} ` +
        `${token.symbol}, which is less than that.`,
    );
  }
  return { ok: true, value: amount };
}

/**
 * Reads a lock-up in days.
 *
 * @param text - What was typed.
 * @param range - The lock-ups the pool takes.
 * @returns The days, or what to change.
 */
export function readDays(text: string, range: DaysRange): Read<number> {
  const typed = text.trim();
  if (typed === "") {
    return refuse("Enter the lock-up in days.");
  }
  if (!WHOLE.test(typed)) {
    return refuse("Write the lock-up as a whole number of days.");
  }
  /*- Digits of any length are a number. One too long to hold exactly
      is far above every range, and is refused as too long below. */
  const days = Number(typed);
  if (days < range.min) {
    return refuse(
      `The shortest lock-up this pool takes is ${countText(range.min)} days.`,
    );
  }
  if (days > range.max) {
    return refuse(
      `The longest lock-up this pool takes is ${countText(range.max)} days.`,
    );
  }
  return { ok: true, value: days };
}

/**
 * What the server is asked about the stake the form shows.
 *
 * What the wallet holds has no say here. The person may weigh up a stake
 * of tokens they do not hold, or whose tokens are in another stake. The
 * form takes no such stake, and says so under the amount.
 *
 * @param typed - The two fields, as typed.
 * @param pool - The pool's token, and the lock-ups it takes.
 * @param wallet - The connected wallet's address; `null` for none.
 * @returns The question; `null` when a field cannot be read.
 */
export function previewAsked(
  typed: { readonly amount: string; readonly days: string },
  pool: { readonly token: InputToken; readonly range: DaysRange },
  wallet: string | null,
): PreviewBody | null {
  const amount = readAmount(typed.amount, pool.token, null);
  const days = readDays(typed.days, pool.range);
  if (!amount.ok || !days.ok) {
    return null;
  }
  return {
    ...(wallet === null ? {} : { wallet }),
    amount: amount.value.toString(),
    lockupSeconds: days.value * DAY_SECONDS,
  };
}

/**
 * The lock-ups a pool takes, in whole days.
 *
 * @param minSeconds - The pool's shortest lock-up, in seconds.
 * @param maxSeconds - The pool's longest lock-up, in seconds.
 * @returns The range: every whole day in it is a lock-up the pool takes.
 */
export function daysRange(minSeconds: number, maxSeconds: number): DaysRange {
  const min = Math.ceil(minSeconds / DAY_SECONDS);
  return { min, max: Math.max(min, Math.floor(maxSeconds / DAY_SECONDS)) };
}

/**
 * The lock-ups the form offers at a press.
 *
 * @param listed - The lock-ups the settings name, in days.
 * @param range - The lock-ups the pool takes.
 * @returns The pool's shortest, those listed that the pool takes, and
 *   its longest, in rising order, each once.
 */
export function presetDays(
  listed: ReadonlyArray<number>,
  range: DaysRange,
): ReadonlyArray<number> {
  const inside = listed.filter((days) => days > range.min && days < range.max);
  return [...new Set([range.min, ...inside, range.max])].sort((a, b) => a - b);
}

/**
 * Names one of those lock-ups, as its button shows it.
 *
 * @param days - The lock-up, in days.
 * @returns Such as `365 Days`.
 */
export function presetLabel(days: number): string {
  return days === 1 ? "1 Day" : `${countText(days)} Days`;
}

/**
 * Writes an amount as the form's field takes it: plain digits, with
 * no grouping.
 *
 * @param amount - The amount, in the token's smallest unit.
 * @param decimals - The token's decimal places.
 * @returns Such as `1500.25`.
 */
export function amountAsTyped(amount: bigint, decimals: number): string {
  const digits = amount.toString().padStart(decimals + 1, "0");
  const whole = digits.slice(0, digits.length - decimals);
  const fraction = digits.slice(digits.length - decimals).replace(/0+$/, "");
  return fraction === "" ? whole : `${whole}.${fraction}`;
}
