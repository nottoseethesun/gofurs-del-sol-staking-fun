/**
 * Tests of the clock that never goes back (`lib/steady-clock.ts`). The
 * computer's own clock is one that each test sets.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { steadyClock } from "../lib/steady-clock.ts";

/**
 * What the clock tells as the computer's clock tells one time after
 * another.
 *
 * @param times - What the computer's clock tells, in order.
 * @returns What the clock tells at each of them.
 */
function told(times: ReadonlyArray<number>): ReadonlyArray<number> {
  let at = 0;
  const now = steadyClock(() => at);
  return times.map((time) => {
    at = time;
    return now();
  });
}

describe("the clock that never goes back", () => {
  test("tells the computer's time while that goes forward, a sleep of the computer included", () => {
    const times = [1_000, 1_000, 1_250, 28_801_250];
    assert.deepEqual(told(times), times);
  });

  test("stands still for a moment when the computer's clock is set back, and goes on from there", () => {
    assert.deepEqual(
      told([10_000, 4_000, 4_500, 9_999, 12_000]),
      [10_000, 10_000, 10_500, 15_999, 18_000],
    );
  });

  test("does so each time it is set back, however far", () => {
    assert.deepEqual(
      told([5_000, 0, 100, 50, 60]),
      [5_000, 5_000, 5_100, 5_100, 5_110],
    );
  });

  test("goes forward with a clock that is set ahead: that cannot be told from a sleep", () => {
    assert.deepEqual(told([1_000, 61_000]), [1_000, 61_000]);
  });

  test("reads the computer's own clock when it is given none", () => {
    const now = steadyClock();
    const before = Date.now();
    const time = now();
    assert.ok(time >= before && time <= Date.now(), String(time));
  });
});
