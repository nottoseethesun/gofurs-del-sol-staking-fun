/**
 * Tests of the name of a moment's day of the week (`lib/weekday.ts`).
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { weekdayOf } from "../lib/weekday.ts";

/** How many milliseconds a day has. */
const DAY = 86_400_000;

/** 2026-07-04 00:05 UTC: still July 3 in New York. */
const EARLY_SATURDAY = Date.UTC(2026, 6, 4, 0, 5);

describe("weekdayOf", () => {
  test("names each day of the week by its full name", () => {
    const names = Array.from({ length: 7 }, (_, days) =>
      weekdayOf(EARLY_SATURDAY + days * DAY, "UTC"),
    );
    assert.deepEqual(names, [
      "Saturday",
      "Sunday",
      "Monday",
      "Tuesday",
      "Wednesday",
      "Thursday",
      "Friday",
    ]);
  });

  test("names the day that the zone has at that moment", () => {
    assert.equal(weekdayOf(EARLY_SATURDAY, "UTC"), "Saturday");
    assert.equal(weekdayOf(EARLY_SATURDAY, "America/New_York"), "Friday");
  });

  test("uses the computer's own zone when none is named", () => {
    const own = new Intl.DateTimeFormat().resolvedOptions().timeZone;
    assert.equal(weekdayOf(EARLY_SATURDAY), weekdayOf(EARLY_SATURDAY, own));
  });
});
