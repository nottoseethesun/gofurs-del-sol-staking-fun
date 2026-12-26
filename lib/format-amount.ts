/**
 * Token amounts as text, and the digits of an amount a person typed.
 * A token's amount is a whole number of its smallest unit. Shown to a
 * person, it has a decimal point: 1,500,000 of a token with six
 * decimals is `1.5`.
 *
 * The arithmetic is on whole numbers throughout, so no digit is lost
 * to rounding. The server uses it in its messages and the page in
 * everything it shows.
 *
 * @module
 */

/** Digits alone, or nothing. */
const DIGITS = /^\d*$/;

/** A typed amount's digits: those before its point, and those after. */
export interface TypedDigits {
  /** The digits before the point; empty for `.5`. */
  readonly whole: string;
  /** The digits after the point; empty for `5` and for `5.`. */
  readonly fraction: string;
}

/**
 * Splits a typed amount at its point.
 *
 * @param typed - What was typed, with no space around it.
 * @returns The digits on each side of the point; `null` when the text
 *   holds anything but digits and at most one point, or no digit.
 */
export function typedDigits(typed: string): TypedDigits | null {
  const point = typed.indexOf(".");
  const whole = point === -1 ? typed : typed.slice(0, point);
  const fraction = point === -1 ? "" : typed.slice(point + 1);
  if (!DIGITS.test(whole) || !DIGITS.test(fraction)) {
    return null;
  }
  return whole + fraction === "" ? null : { whole, fraction };
}

/**
 * Groups a whole number's digits in threes.
 *
 * @param digits - The digits.
 * @returns The digits, with a comma between each three.
 */
function grouped(digits: string): string {
  const first = digits.length % 3;
  const groups = first === 0 ? [] : [digits.slice(0, first)];
  for (let at = first; at < digits.length; at += 3) {
    groups.push(digits.slice(at, at + 3));
  }
  return groups.join(",");
}

/**
 * Writes an amount for a person to read.
 *
 * @param amount - The amount, in the token's smallest unit.
 * @param decimals - How many decimal places the smallest unit is.
 * @param places - The most decimal places to show; all of them when
 *   omitted. Digits past them are dropped, never rounded up.
 * @returns The amount, such as `1,234.5`; no trailing zeros.
 */
export function formatAmount(
  amount: bigint,
  decimals: number,
  places: number = decimals,
): string {
  const negative = amount < 0n;
  const digits = (negative ? -amount : amount)
    .toString()
    .padStart(decimals + 1, "0");
  const whole = digits.slice(0, digits.length - decimals);
  const fraction = digits
    .slice(digits.length - decimals)
    .slice(0, Math.max(0, places))
    .replace(/0+$/, "");
  const text =
    fraction === "" ? grouped(whole) : `${grouped(whole)}.${fraction}`;
  return negative ? `-${text}` : text;
}

/** The most decimal places a number can be written to. */
const MOST_PLACES = 100;

/**
 * Writes a share as a percentage.
 *
 * @param share - The share, as a fraction: 0.25 for a quarter.
 * @returns The percentage, to as many places as a small share needs:
 *   `25%`, `0.42%`, `0.0031%`.
 */
export function formatShare(share: number): string {
  if (!Number.isFinite(share) || share <= 0) {
    return "0%";
  }
  const percent = share * 100;
  if (percent >= 10) {
    return `${percent.toFixed(1).replace(/\.0$/, "")}%`;
  }
  if (percent >= 0.01) {
    return `${Number(percent.toFixed(2))}%`;
  }
  /*- Two digits that count, written out in full: a number this small
      would otherwise be written with an exponent. */
  const places = Math.min(MOST_PLACES, Math.ceil(-Math.log10(percent)) + 1);
  const text = percent.toFixed(places).replace(/0+$/, "").replace(/\.$/, "");
  return `${text}%`;
}
