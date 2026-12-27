/**
 * Tests of a time with the day of the week, as the page writes it
 * (`app/staking/ui/time-mark.ts`). What it says is tested with the rest
 * of the page's formats (`page-format.test.ts`).
 *
 * Putting a time in the page needs a browser, and is not tested here.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { MISSING } from "../app/staking/ui/format.ts";
import { timeMarks } from "../app/staking/ui/time-mark.ts";

describe("timeMarks", () => {
  test("writes the sign of a missing time as it is", () => {
    assert.deepEqual(timeMarks(Number.NaN), [MISSING]);
  });
});
