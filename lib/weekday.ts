/**
 * The day of the week of a moment, by its full name.
 *
 * @module
 */

/**
 * Names the day of the week of a moment, in one time zone.
 *
 * @param at - The moment, in milliseconds since 1970.
 * @param zone - The time zone, such as `UTC`; the computer's own when
 *   omitted.
 * @returns Such as `Friday`.
 */
export function weekdayOf(at: number, zone?: string): string {
  return new Intl.DateTimeFormat("en-US", {
    ...(zone === undefined ? {} : { timeZone: zone }),
    weekday: "long",
  }).format(at);
}
