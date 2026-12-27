/**
 * Tests of how the page writes what it shows
 * (`app/staking/ui/format.ts`): addresses, times, amounts, lock-ups,
 * weights, spans of time and shares.
 *
 * Every time is written twice, in UTC and in local time, each with
 * its zone's code, but for the two lines that say when figures were
 * read. The tests name the local zone themselves, through
 * the function's own `timeZone` option, so the machine's zone decides
 * nothing. One test leaves the zone out, and holds the local half to
 * the machine's own clock. A value the page does not have is `---`.
 *
 * Each expected text is worked out by hand: a zone's distance from
 * UTC, an amount's digits, a span's minutes.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  DAY_SECONDS,
  MISSING,
  bothTimes,
  countText,
  daysAndClocks,
  daysText,
  elide,
  localTime,
  shareText,
  sizeText,
  solText,
  spanText,
  tokenText,
  unitText,
  utcAndLocal,
  weightText,
} from "../app/staking/ui/format.ts";
import { dummyAddress } from "./helpers/addresses.ts";

/** 2026-12-25 15:42:07 UTC, in winter time in New York. */
const WINTER = Date.UTC(2026, 11, 25, 15, 42, 7);

/** 2026-07-04 00:05:09 UTC, in summer time in New York. */
const SUMMER = Date.UTC(2026, 6, 4, 0, 5, 9);

/** New York: five hours behind UTC in winter, four in summer. */
const NEW_YORK = { timeZone: "America/New_York" };

/** The staked token of the tests: six decimal places. */
const GOFURS = { symbol: "GOFURS", decimals: 6 };

/** How many milliseconds a minute has. */
const MINUTE = 60_000;

/** How many milliseconds an hour has. */
const HOUR = 60 * MINUTE;

/** How many milliseconds a day has. */
const DAY = 24 * HOUR;

/**
 * Writes a number with two digits.
 *
 * @param value - The number.
 * @returns Such as `07`.
 */
function two(value: number): string {
  return String(value).padStart(2, "0");
}

describe("MISSING", () => {
  test("is three hyphens", () => {
    assert.equal(MISSING, "---");
  });
});

describe("elide", () => {
  test("keeps the first four and the last four characters of an address", () => {
    assert.equal(dummyAddress(1).length, 32);
    assert.equal(elide(dummyAddress(1)), "1111…1112");
    assert.equal(elide("abcdefghijkl"), "abcd…ijkl");
  });

  test("leaves a text whole that would be no shorter for it", () => {
    assert.equal(elide("abcdefghijk"), "abcdefghijk");
    assert.equal(elide("SOL"), "SOL");
    assert.equal(elide(""), "");
  });
});

describe("utcAndLocal", () => {
  test("writes a time in UTC, and then in the local zone, each with its zone's code", () => {
    assert.deepEqual(utcAndLocal(WINTER, NEW_YORK), [
      "2026-12-25 15:42 UTC",
      "2026-12-25 10:42 EST",
    ]);
  });

  test("writes the seconds when asked to", () => {
    assert.deepEqual(utcAndLocal(WINTER, { ...NEW_YORK, seconds: true }), [
      "2026-12-25 15:42:07 UTC",
      "2026-12-25 10:42:07 EST",
    ]);
    assert.deepEqual(utcAndLocal(WINTER, { ...NEW_YORK, seconds: false }), [
      "2026-12-25 15:42 UTC",
      "2026-12-25 10:42 EST",
    ]);
  });

  test("writes each zone's own day of the week in front when asked to", () => {
    assert.deepEqual(
      utcAndLocal(SUMMER, { ...NEW_YORK, seconds: true, weekday: true }),
      ["Saturday, 2026-07-04 00:05:09 UTC", "Friday, 2026-07-03 20:05:09 EDT"],
    );
    assert.equal(
      bothTimes(WINTER, { ...NEW_YORK, weekday: true }),
      "Friday, 2026-12-25 15:42 UTC\u00a0· Friday, 2026-12-25 10:42 EST",
    );
  });

  test("gives the local day, which can be the day before UTC's, and the summer's code", () => {
    assert.deepEqual(utcAndLocal(SUMMER, { ...NEW_YORK, seconds: true }), [
      "2026-07-04 00:05:09 UTC",
      "2026-07-03 20:05:09 EDT",
    ]);
  });

  test("crosses the year's end between UTC and a zone behind it", () => {
    assert.deepEqual(
      utcAndLocal(Date.UTC(2027, 0, 1), { timeZone: "America/Los_Angeles" }),
      ["2027-01-01 00:00 UTC", "2026-12-31 16:00 PST"],
    );
  });

  test("writes a zone that is half an hour off, ahead of UTC", () => {
    assert.deepEqual(utcAndLocal(WINTER, { timeZone: "Asia/Kolkata" }), [
      "2026-12-25 15:42 UTC",
      "2026-12-25 21:12 GMT+5:30",
    ]);
  });

  test("writes midnight as 00:00, and never as 24:00", () => {
    assert.deepEqual(utcAndLocal(0, { timeZone: "UTC" }), [
      "1970-01-01 00:00 UTC",
      "1970-01-01 00:00 UTC",
    ]);
  });

  test("writes a minute as it stands until the next begins", () => {
    const late = Date.UTC(2026, 11, 25, 15, 42, 59, 999);
    assert.deepEqual(utcAndLocal(late, { timeZone: "UTC" }), [
      "2026-12-25 15:42 UTC",
      "2026-12-25 15:42 UTC",
    ]);
  });

  test("writes the machine's own time when no zone is named", () => {
    const written = utcAndLocal(WINTER);
    assert.ok(written !== null);
    const [utc, local] = written;
    const here = new Date(WINTER);
    const day = [
      here.getFullYear(),
      two(here.getMonth() + 1),
      two(here.getDate()),
    ].join("-");
    const clock = `${two(here.getHours())}:${two(here.getMinutes())}`;
    assert.equal(utc, "2026-12-25 15:42 UTC");
    assert.ok(
      local.startsWith(`${day} ${clock} `),
      `${local} is not ${day} ${clock} with a zone's code`,
    );
    assert.match(local, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2} \S+$/);
  });

  test("gives nothing for a time that is no number", () => {
    assert.equal(utcAndLocal(Number.NaN, NEW_YORK), null);
    assert.equal(utcAndLocal(Number.POSITIVE_INFINITY), null);
    assert.equal(utcAndLocal(Number.NEGATIVE_INFINITY), null);
  });
});

describe("bothTimes", () => {
  test("writes UTC and local time on one line, with a dot between", () => {
    assert.equal(
      bothTimes(WINTER, NEW_YORK),
      "2026-12-25 15:42 UTC\u00a0· 2026-12-25 10:42 EST",
    );
    assert.equal(
      bothTimes(SUMMER, { ...NEW_YORK, seconds: true }),
      "2026-07-04 00:05:09 UTC\u00a0· 2026-07-03 20:05:09 EDT",
    );
  });

  test("always leads with UTC, whatever the machine's zone is", () => {
    assert.match(
      bothTimes(WINTER),
      /^2026-12-25 15:42 UTC\u00a0· \d{4}-\d{2}-\d{2} \d{2}:\d{2} \S+$/,
    );
  });

  test("writes a time it does not have as missing", () => {
    assert.equal(bothTimes(Number.NaN), "---");
    assert.equal(bothTimes(Number.POSITIVE_INFINITY, NEW_YORK), "---");
  });
});

describe("daysAndClocks", () => {
  test("writes a time in UTC and in the local zone, each with the day of the week in front", () => {
    assert.deepEqual(daysAndClocks(WINTER, "America/New_York"), [
      { day: "Friday, 2026-12-25", clock: "15:42 UTC" },
      { day: "Friday, 2026-12-25", clock: "10:42 EST" },
    ]);
  });

  test("names each zone's own day, where the two differ", () => {
    assert.deepEqual(daysAndClocks(SUMMER, "America/New_York"), [
      { day: "Saturday, 2026-07-04", clock: "00:05 UTC" },
      { day: "Friday, 2026-07-03", clock: "20:05 EDT" },
    ]);
  });

  test("says what both times say with the day of the week", () => {
    const parts = daysAndClocks(WINTER) ?? [];
    assert.deepEqual(
      parts.map((time) => `${time.day} ${time.clock}`),
      utcAndLocal(WINTER, { weekday: true }),
    );
  });

  test("gives nothing for a time that is no number", () => {
    assert.equal(daysAndClocks(Number.NaN), null);
    assert.equal(daysAndClocks(Number.POSITIVE_INFINITY), null);
  });
});

describe("localTime", () => {
  test("writes local time alone, with its zone's code", () => {
    assert.equal(localTime(WINTER, NEW_YORK), "2026-12-25 10:42 EST");
    assert.equal(
      localTime(SUMMER, { ...NEW_YORK, seconds: true }),
      "2026-07-03 20:05:09 EDT",
    );
  });

  test("is the local half of both times", () => {
    assert.equal(
      bothTimes(WINTER),
      `2026-12-25 15:42 UTC\u00a0· ${localTime(WINTER)}`,
    );
  });

  test("writes a time it does not have as missing", () => {
    assert.equal(localTime(Number.NaN), "---");
    assert.equal(localTime(Number.POSITIVE_INFINITY, NEW_YORK), "---");
  });
});

describe("tokenText", () => {
  test("writes an amount with its token's ticker after it", () => {
    assert.equal(tokenText("468690000", GOFURS), "468.69 GOFURS");
    assert.equal(tokenText(468_690_000n, GOFURS), "468.69 GOFURS");
    assert.equal(tokenText("0", GOFURS), "0 GOFURS");
    assert.equal(tokenText("1", GOFURS), "0.000001 GOFURS");
  });

  test("groups the whole part in threes, and loses no digit of a large amount", () => {
    assert.equal(
      tokenText("18446744073709551615", GOFURS),
      "18,446,744,073,709.551615 GOFURS",
    );
  });

  test("drops the digits past the places asked for, and never rounds up", () => {
    assert.equal(tokenText("1234567890", GOFURS, 2), "1,234.56 GOFURS");
    assert.equal(tokenText("1999999", GOFURS, 2), "1.99 GOFURS");
    assert.equal(tokenText("1999999", GOFURS, 0), "1 GOFURS");
  });
});

describe("unitText", () => {
  test("names a token as a label does: its ticker in small letters, after a dollar sign", () => {
    assert.equal(unitText({ symbol: "SOL" }), "$sol");
    assert.equal(unitText({ symbol: "sGOFURS" }), "$sgofurs");
  });
});

describe("solText", () => {
  test("writes lamports as SOL: nine decimal places down", () => {
    assert.equal(solText("27400000"), "0.0274 SOL");
    assert.equal(solText(1_000_000_000n), "1 SOL");
    assert.equal(solText("5000"), "0.000005 SOL");
    assert.equal(solText(0n), "0 SOL");
  });

  test("writes six decimal places unless told otherwise, the rest dropped", () => {
    assert.equal(solText(1_234_567_891n), "1.234567 SOL");
    assert.equal(solText(1_234_567_891n, 9), "1.234567891 SOL");
    assert.equal(solText("1999999999", 2), "1.99 SOL");
    assert.equal(solText(1n), "0 SOL");
  });
});

describe("countText", () => {
  test("groups a whole number's digits in threes", () => {
    assert.equal(countText(0), "0");
    assert.equal(countText(999), "999");
    assert.equal(countText(1_095), "1,095");
    assert.equal(countText(1_234_567), "1,234,567");
    assert.equal(countText(-1_234), "-1,234");
  });

  test("rounds to the nearest whole number", () => {
    assert.equal(countText(999.4), "999");
    assert.equal(countText(999.6), "1,000");
    assert.equal(countText(2.5), "3");
  });
});

describe("daysText", () => {
  test("writes a lock-up in days", () => {
    assert.equal(DAY_SECONDS, 86_400);
    assert.equal(daysText(90 * DAY_SECONDS), "90 days");
    assert.equal(daysText(1_095 * DAY_SECONDS), "1,095 days");
    assert.equal(daysText(0), "0 days");
  });

  test("writes one day as a day", () => {
    assert.equal(daysText(DAY_SECONDS), "1 day");
  });

  test("rounds a lock-up that is not whole days to the nearest day", () => {
    assert.equal(daysText(DAY_SECONDS + 3_600), "1 day");
    assert.equal(daysText(2 * DAY_SECONDS - 3_600), "2 days");
    assert.equal(daysText(3_600), "0 days");
  });
});

describe("weightText", () => {
  test("writes a weight after a times sign, with no zeros it does not need", () => {
    assert.equal(weightText(1), "×1");
    assert.equal(weightText(1.29), "×1.29");
    assert.equal(weightText(1.5), "×1.5");
    assert.equal(weightText(2), "×2");
  });

  test("writes four decimal places at most, the last one rounded", () => {
    assert.equal(weightText(1.123456), "×1.1235");
    assert.equal(weightText(1.00004), "×1");
    assert.equal(weightText(1.99996), "×2");
  });
});

describe("spanText", () => {
  /**
   * Writes a span that starts at a fixed time.
   *
   * @param ms - How long the span is, in milliseconds.
   * @returns The span, as the page writes it.
   */
  function lasting(ms: number): string {
    return spanText(WINTER, WINTER + ms);
  }

  test("writes less than a minute as that", () => {
    assert.equal(lasting(0), "less than a minute");
    assert.equal(lasting(MINUTE - 1), "less than a minute");
  });

  test("writes a span that ends before it starts as no time at all", () => {
    assert.equal(lasting(-5 * DAY), "less than a minute");
  });

  test("writes minutes up to two hours, whole ones only", () => {
    assert.equal(lasting(MINUTE), "1 minute");
    assert.equal(lasting(2 * MINUTE - 1), "1 minute");
    assert.equal(lasting(2 * MINUTE), "2 minutes");
    assert.equal(lasting(2 * HOUR - 1), "119 minutes");
  });

  test("writes hours from two hours up to two days", () => {
    assert.equal(lasting(2 * HOUR), "2 hours");
    assert.equal(lasting(3 * HOUR + 59 * MINUTE), "3 hours");
    assert.equal(lasting(2 * DAY - 1), "47 hours");
  });

  test("writes days from two days on, grouped in threes", () => {
    assert.equal(lasting(2 * DAY), "2 days");
    assert.equal(lasting(3 * DAY - 1), "2 days");
    assert.equal(lasting(412 * DAY), "412 days");
    assert.equal(lasting(1_095 * DAY + 5 * HOUR), "1,095 days");
  });
});

describe("sizeText", () => {
  test("writes the Sea Creature size a share has", () => {
    const sized = { share: 0.012, seaCreature: "Super Shark" };
    assert.equal(sizeText(sized), "Super Shark");
  });

  test("writes a size it does not have as missing", () => {
    assert.equal(sizeText(null), "---");
  });
});

describe("shareText", () => {
  test("writes a share as a percentage of what it is a share of", () => {
    const pool = "of the staking pool";
    assert.equal(
      shareText({ share: 0.0266, seaCreature: "Shark" }, pool),
      "2.66% of the staking pool",
    );
    assert.equal(
      shareText({ share: 0.25, seaCreature: "Whale" }, "of the supply"),
      "25% of the supply",
    );
    assert.equal(
      shareText({ share: 0, seaCreature: "Plankton" }, pool),
      "0% of the staking pool",
    );
  });

  test("writes a share it does not have as missing, with no words after it", () => {
    assert.equal(shareText(null, "of the staking pool"), "---");
  });
});
