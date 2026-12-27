/**
 * A time with the day of the week, as the page writes it: in UTC, and
 * then in the browser's own time zone, each on a line of its own.
 *
 * Such a time is long. In a narrow column it takes two lines: the day
 * and the date, and then the clock. The style sheet keeps each of the
 * two whole (`styles.css`), since a browser may otherwise break a date
 * at its hyphens.
 *
 * @module
 */
import { cloneTemplate, part } from "../../../lib/ui/template.ts";
import { DOT, MISSING, daysAndClocks } from "./format.ts";

/**
 * Writes a time in one zone.
 *
 * @param day - The day of the week and the date.
 * @param clock - The time of day, and what comes after it on its line.
 * @returns The time, not yet in the page.
 */
function timeMark(day: string, clock: string): Element {
  const root = cloneTemplate("gofurs-day-and-clock-template", HTMLSpanElement);
  part(root, "day", HTMLSpanElement).textContent = day;
  part(root, "clock", HTMLSpanElement).textContent = clock;
  return root;
}

/**
 * Writes a time in UTC and in local time, each with the day of the week.
 *
 * @param ms - The time, in milliseconds since 1970.
 * @returns The two times, not yet in the page; the sign of a missing
 *   value for a time that is no number.
 */
export function timeMarks(ms: number): Array<Element | string> {
  const both = daysAndClocks(ms);
  if (both === null) {
    return [MISSING];
  }
  const [utc, local] = both;
  return [
    timeMark(utc.day, utc.clock + DOT.trimEnd()),
    timeMark(local.day, local.clock),
  ];
}
