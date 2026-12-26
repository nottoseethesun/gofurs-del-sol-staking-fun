/**
 * Tests of what the page says once a calendar file of a wallet's
 * unlock dates is saved (`savedText` of
 * `app/staking/ui/calendar-download.ts`).
 *
 * The sentence names the file and how many stakes it holds, and says
 * what to do with it. When the network's past did not give up the
 * transaction that made a stake, the sentence says how many entries
 * lack it.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { savedText } from "../app/staking/ui/calendar-download.ts";
import type { CalendarFileView } from "../lib/staking/view-types.ts";

/** What the sentence ends with when an entry lacks its transaction. */
const LACKING =
  " the transaction that made the stake, which the network's past did not give up just now.";

/**
 * Makes up a calendar file.
 *
 * @param stakes - How many stakes it holds.
 * @param withoutTransaction - How many of them lack the transaction
 *   that made them.
 * @returns The file, as the server gives it.
 */
function fileOf(stakes: number, withoutTransaction = 0): CalendarFileView {
  return {
    filename: "test-unlocks.ics",
    type: "text/calendar",
    content: "BEGIN:VCALENDAR",
    stakes,
    withoutTransaction,
  };
}

describe("savedText", () => {
  test("names the file and its stakes, and says what to do with it", () => {
    assert.equal(
      savedText(fileOf(3)),
      "Saved test-unlocks.ics, with 3 stakes. Import it in your calendar.",
    );
  });

  test("writes one stake in the singular", () => {
    assert.equal(
      savedText(fileOf(1)),
      "Saved test-unlocks.ics, with 1 stake. Import it in your calendar.",
    );
  });

  test("names the file the server named, whatever its format", () => {
    const file = { ...fileOf(2), filename: "other-unlocks.csv" };
    assert.equal(
      savedText(file),
      "Saved other-unlocks.csv, with 2 stakes. Import it in your calendar.",
    );
  });

  test("says that one entry lacks the transaction that made its stake", () => {
    assert.equal(
      savedText(fileOf(3, 1)),
      `Saved test-unlocks.ics, with 3 stakes. Import it in your calendar. One entry lacks${LACKING}`,
    );
  });

  test("says how many entries lack it when more than one does", () => {
    assert.equal(
      savedText(fileOf(3, 2)),
      `Saved test-unlocks.ics, with 3 stakes. Import it in your calendar. 2 entries lack${LACKING}`,
    );
    assert.equal(
      savedText(fileOf(1, 1)),
      `Saved test-unlocks.ics, with 1 stake. Import it in your calendar. One entry lacks${LACKING}`,
    );
  });
});
