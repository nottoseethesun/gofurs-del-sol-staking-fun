/**
 * Tests of the line that stands above the wallet's timeline while its
 * past is read (`progressLine`, `keptLine` and `staleLine` of
 * `app/staking/ui/history-loader.ts`).
 *
 * The line says what the page is doing while it does it. While a
 * wallet's past is read, it counts the transactions read so far, and
 * says what the chart shows while there is no past to show. While the
 * timeline shows the past as the browser kept it, it says when that
 * past was read, and that what is new is being read. When what is new
 * could not be read, it says which reading the chart shows.
 *
 * A moment is written in UTC and in the person's own zone, through
 * the page's one writer of both (`bothTimes` of
 * `app/staking/ui/format.ts`). The tests name the UTC half in full. Of
 * the local half they check the shape alone, since it differs from
 * machine to machine.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { bothTimes } from "../app/staking/ui/format.ts";
import {
  keptLine,
  progressLine,
  staleLine,
} from "../app/staking/ui/history-loader.ts";

/** When the past of these tests was read. */
const READ_AT = Date.UTC(2026, 11, 25, 15, 42, 7);

/** A later reading, on another day in UTC. */
const LATER = Date.UTC(2027, 0, 3, 0, 5, 59);

describe("progressLine", () => {
  test("says that nothing was read yet, and what the chart shows meanwhile", () => {
    assert.equal(
      progressLine(0, false),
      "Reading this wallet's past stakes from the network: 0 transactions read so far. The chart shows the open stakes meanwhile.",
    );
  });

  test("names one transaction as one", () => {
    assert.equal(
      progressLine(1, false),
      "Reading this wallet's past stakes from the network: 1 transaction read so far. The chart shows the open stakes meanwhile.",
    );
  });

  test("counts two or more transactions", () => {
    assert.equal(
      progressLine(2, false),
      "Reading this wallet's past stakes from the network: 2 transactions read so far. The chart shows the open stakes meanwhile.",
    );
    assert.ok(
      progressLine(137, true).includes(": 137 transactions read so far."),
    );
  });

  test("does not say that the chart shows the open stakes alone while it shows an earlier reading of the past", () => {
    assert.equal(
      progressLine(3, true),
      "Reading this wallet's past stakes from the network: 3 transactions read so far.",
    );
  });

  test("groups the digits of a count of a thousand or more", () => {
    const counts = [999, 1_000, 1_001, 12_345, 1_234_567].map(
      (transactions) =>
        / (\S+) transactions? read/.exec(progressLine(transactions, true))?.[1],
    );
    assert.deepEqual(counts, ["999", "1,000", "1,001", "12,345", "1,234,567"]);
  });
});

describe("keptLine", () => {
  test("says when the past it shows was read, and that what is new is being read", () => {
    assert.equal(
      keptLine(READ_AT),
      `These are this wallet's past stakes as they were read ${bothTimes(READ_AT)}. Reading what is new from the network.`,
    );
  });

  test("names the moment in UTC first, then in the person's own zone", () => {
    assert.match(
      keptLine(READ_AT),
      /^These are this wallet's past stakes as they were read 2026-12-25 15:42 UTC\u00a0· \d{4}-\d{2}-\d{2} \d{2}:\d{2} \S+\. Reading what is new from the network\.$/,
    );
    assert.ok(keptLine(LATER).includes(" read 2027-01-03 00:05 UTC\u00a0· "));
  });
});

describe("staleLine", () => {
  test("says that what is new could not be read, and which reading the chart shows", () => {
    assert.equal(
      staleLine(READ_AT),
      `What is new in this wallet's past stakes could not be read just now. The chart shows them as they were read ${bothTimes(READ_AT)}.`,
    );
  });

  test("names the moment in UTC first, then in the person's own zone", () => {
    assert.match(
      staleLine(READ_AT),
      /^What is new in this wallet's past stakes could not be read just now\. The chart shows them as they were read 2026-12-25 15:42 UTC\u00a0· \d{4}-\d{2}-\d{2} \d{2}:\d{2} \S+\.$/,
    );
    assert.ok(staleLine(LATER).includes(" read 2027-01-03 00:05 UTC\u00a0· "));
  });
});

describe("the lines of a kept past", () => {
  test("differ, so that a person can tell a reading under way from one that failed", () => {
    assert.notEqual(keptLine(READ_AT), staleLine(READ_AT));
    assert.ok(!staleLine(READ_AT).includes("Reading what is new"));
    assert.ok(!keptLine(READ_AT).includes("could not be read"));
  });
});
