/**
 * Tests for the failure-rate window (`lib/rpc/outcome-window.ts`). It
 * tells the rpc decider whether an rpc endpoint is out of service. An
 * endpoint's requests in the window decide. Once the threshold's share
 * of them failed, the endpoint is out of service. It is not out of
 * service before. Idle endpoints are in service. Old seconds age out. A
 * cleared endpoint starts afresh. A clock of the tests' own drives the
 * window.
 *
 * The window here is three minutes at 40%, where the shipped one is
 * five minutes at 50%.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  createOutcomeWindow,
  type OutcomeWindow,
} from "../lib/rpc/outcome-window.ts";
import { CLOCK_START } from "./helpers/fake-clock.ts";

/** A window on a clock the test moves. */
interface Fixture {
  /** The window. */
  readonly window: OutcomeWindow;
  /** Moves the clock, forward or back. */
  readonly advance: (ms: number) => void;
}

/**
 * A window on a clock the test moves.
 *
 * @param windowMinutes - How far back it looks.
 * @param thresholdPercent - The share of failures that puts one out.
 * @returns The window, and a way to move the clock.
 */
function fixture(windowMinutes = 3, thresholdPercent = 40): Fixture {
  let now = CLOCK_START;
  const window = createOutcomeWindow({
    windowMinutes,
    thresholdPercent,
    now: () => now,
  });
  return {
    window,
    advance: (ms) => {
      now += ms;
    },
  };
}

/**
 * Records several outcomes of one kind against an endpoint.
 *
 * @param window - The window.
 * @param id - The endpoint.
 * @param ok - Whether they succeeded.
 * @param count - How many.
 */
function noteMany(
  window: OutcomeWindow,
  id: string,
  ok: boolean,
  count: number,
): void {
  for (let n = 0; n < count; n += 1) {
    window.note(id, ok);
  }
}

describe("createOutcomeWindow", () => {
  test("an endpoint nothing has asked is in service", () => {
    const { window } = fixture();
    assert.equal(window.outOfService("a"), false);
    assert.deepEqual(window.tally("a"), { ok: 0, failed: 0 });
  });

  test("an endpoint that only succeeded is in service", () => {
    const { window } = fixture();
    noteMany(window, "a", true, 6);
    assert.equal(window.outOfService("a"), false);
    assert.deepEqual(window.tally("a"), { ok: 6, failed: 0 });
  });

  test("exactly the threshold's share failed is out of service", () => {
    const { window } = fixture();
    noteMany(window, "a", true, 3);
    noteMany(window, "a", false, 2);
    assert.deepEqual(window.tally("a"), { ok: 3, failed: 2 });
    assert.equal(window.outOfService("a"), true);
  });

  test("a share under the threshold is in service", () => {
    const { window } = fixture();
    noteMany(window, "a", true, 2);
    window.note("a", false);
    assert.equal(window.outOfService("a"), false);
    noteMany(window, "a", true, 4);
    noteMany(window, "a", false, 2);
    /*- Three failures in nine requests are a third: under 40%. */
    assert.deepEqual(window.tally("a"), { ok: 6, failed: 3 });
    assert.equal(window.outOfService("a"), false);
  });

  test("the threshold is the one configured", () => {
    const strict = fixture(3, 10).window;
    const lax = fixture(3, 90).window;
    for (const window of [strict, lax]) {
      noteMany(window, "a", true, 8);
      noteMany(window, "a", false, 2);
    }
    assert.equal(strict.outOfService("a"), true);
    assert.equal(lax.outOfService("a"), false);
  });

  test("one failure in a quiet window is every request, so the endpoint is out of service", () => {
    const { window } = fixture();
    window.note("a", false);
    assert.equal(window.outOfService("a"), true);
  });

  test("endpoints are judged apart", () => {
    const { window } = fixture();
    window.note("a", false);
    window.note("b", true);
    assert.equal(window.outOfService("a"), true);
    assert.equal(window.outOfService("b"), false);
    assert.deepEqual(window.tally("b"), { ok: 1, failed: 0 });
  });

  test("outcomes of one second are counted together", () => {
    const { window, advance } = fixture();
    window.note("a", true);
    advance(400);
    window.note("a", false);
    advance(400);
    window.note("a", true);
    assert.deepEqual(window.tally("a"), { ok: 2, failed: 1 });
  });

  test("outcomes older than the window no longer count", () => {
    const { window, advance } = fixture();
    noteMany(window, "a", false, 2);
    advance(2 * 60_000);
    window.note("a", true);
    assert.equal(window.outOfService("a"), true);
    advance(60_000 - 1_000);
    assert.deepEqual(window.tally("a"), { ok: 1, failed: 2 });
    advance(1_000);
    assert.deepEqual(window.tally("a"), { ok: 1, failed: 0 });
    assert.equal(window.outOfService("a"), false);
  });

  test("the window's length is the one configured", () => {
    const { window, advance } = fixture(1);
    window.note("a", false);
    advance(59_000);
    assert.equal(window.outOfService("a"), true);
    advance(1_000);
    assert.equal(window.outOfService("a"), false);
  });

  test("an endpoint whose outcomes all aged out is in service again", () => {
    const { window, advance } = fixture();
    noteMany(window, "a", false, 5);
    advance(3 * 60_000);
    assert.deepEqual(window.tally("a"), { ok: 0, failed: 0 });
    assert.equal(window.outOfService("a"), false);
    window.note("a", true);
    assert.deepEqual(window.tally("a"), { ok: 1, failed: 0 });
  });

  test("a cleared endpoint starts afresh, and the others keep theirs", () => {
    const { window } = fixture();
    window.note("a", false);
    window.note("b", false);
    window.clear("a");
    assert.equal(window.outOfService("a"), false);
    assert.equal(window.outOfService("b"), true);
    window.note("a", true);
    assert.deepEqual(window.tally("a"), { ok: 1, failed: 0 });
  });

  test("a clock that jumps back and forth leaves the window bounded", () => {
    const { window, advance } = fixture();
    window.note("a", false);
    advance(10 * 3_600_000);
    window.note("a", true);
    advance(-10 * 3_600_000);
    window.note("a", true);
    assert.deepEqual(window.tally("a"), { ok: 2, failed: 0 });
    advance(10 * 3_600_000 + 4 * 60_000);
    assert.deepEqual(window.tally("a"), { ok: 0, failed: 0 });
  });

  test("an endpoint keeps an hour of seconds at most, the newest ones", () => {
    /*- A clock that runs backward never ages a second out: each
        second noted is newer than the clock. So only the ceiling
        bounds them. One more second than an hour holds is noted,
        the oldest of them a failure. */
    const { window, advance } = fixture(60);
    const hour = 3_600;
    noteMany(window, "a", true, 1);
    for (let second = 1; second < hour; second += 1) {
      advance(-1_000);
      window.note("a", true);
    }
    advance(-1_000);
    window.note("a", false);
    assert.deepEqual(window.tally("a"), { ok: hour, failed: 0 });
  });
});
