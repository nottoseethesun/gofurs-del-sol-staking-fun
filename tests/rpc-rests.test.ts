/**
 * Tests of the rests that rpc endpoints ask for (`lib/rpc/rests.ts`): how
 * long each is, how it grows, when one is over, and when one is too long
 * to be waited out. What the decider makes of a rest is tested in
 * `rpc-decider-waits.test.ts` and `rpc-decider-rests.test.ts`.
 *
 * A rest is 4 seconds here when the endpoint names none, and grows to 30
 * seconds at most. Neither is the shipped figure.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { createRests, type Rests } from "../lib/rpc/rests.ts";

/** An endpoint's id. */
const ID = "an id";

/** The rests, and the clock a test sets. */
interface Bench {
  readonly rests: Rests;
  /** Moves the clock. */
  readonly pass: (ms: number) => void;
  /** Refuses a request sent now. */
  readonly refuse: (retryAfterMs?: number | null) => void;
  /** How long the rest still lasts. */
  readonly left: () => number;
  /** The time now. */
  readonly now: () => number;
}

/**
 * Begins the rests on a clock of the test's own.
 *
 * @param maxRateLimitPenaltyMs - The most a rest may grow to.
 * @returns The rests, and the clock.
 */
function bench(maxRateLimitPenaltyMs = 30_000): Bench {
  let time = 50_000;
  const now = (): number => time;
  const rests = createRests(
    { retryAfterFallbackSeconds: 4, maxRateLimitPenaltyMs },
    now,
  );
  return {
    rests,
    now,
    pass: (ms) => {
      time += ms;
    },
    refuse: (retryAfterMs = null) => rests.refused(ID, retryAfterMs, now()),
    left: () => rests.leftMs(ID),
  };
}

describe("how long an endpoint rests", () => {
  test("not at all before it refuses a request; then as long as it asks, or else the time configured", () => {
    const named = bench();
    assert.equal(named.left(), 0);
    named.refuse(7_000);
    assert.equal(named.left(), 7_000);
    const unnamed = bench();
    unnamed.refuse();
    assert.equal(unnamed.left(), 4_000);
    unnamed.pass(3_999);
    assert.equal(unnamed.left(), 1);
    unnamed.pass(1);
    assert.equal(unnamed.left(), 0);
    unnamed.pass(5_000);
    assert.equal(unnamed.left(), 0);
  });

  test("twice as long with each refusal after a rest, up to the most configured", () => {
    const { refuse, left, pass } = bench();
    const rests = [1, 2, 3, 4, 5].map(() => {
      refuse();
      const rest = left();
      pass(rest);
      return rest;
    });
    assert.deepEqual(rests, [4_000, 8_000, 16_000, 30_000, 30_000]);
  });

  test("requests refused together count as one refusal", () => {
    const { rests, refuse, left, now, pass } = bench();
    const askedAt = now();
    refuse();
    pass(100);
    rests.refused(ID, null, askedAt);
    rests.refused(ID, null, askedAt);
    /*- Not twice as long: the rest only begins with the last of them. */
    assert.equal(left(), 4_000);
    pass(4_000);
    refuse();
    assert.equal(left(), 8_000);
  });

  test("a shorter rest asked for meanwhile does not end a longer one", () => {
    const { rests, refuse, left, now } = bench();
    refuse(20_000);
    rests.refused(ID, 1_000, now() - 1);
    assert.equal(left(), 20_000);
  });

  test("as long as it asks, also past the most configured, but never over an hour", () => {
    const asked = bench();
    asked.refuse(90_000);
    assert.equal(asked.left(), 90_000);
    const mistaken = bench();
    mistaken.refuse(1_790_000_000_000);
    assert.equal(mistaken.left(), 3_600_000);
  });

  test("an answer to a request sent once the rest was over starts the count anew; one to an earlier request says nothing", () => {
    const { rests, refuse, left, now, pass } = bench();
    refuse();
    rests.answered(ID, now());
    assert.equal(left(), 4_000);
    pass(4_000);
    rests.answered(ID, now());
    refuse();
    assert.equal(left(), 4_000);
  });

  test("each endpoint for itself", () => {
    const { rests, refuse } = bench();
    refuse();
    assert.equal(rests.leftMs("another id"), 0);
    rests.answered("another id", 0);
    assert.equal(rests.leftMs("another id"), 0);
  });
});

describe("a rest too long to be waited out", () => {
  test("is one longer than any the settings make, and is told in minutes", () => {
    const { rests, refuse, pass } = bench();
    assert.equal(rests.long(ID), null);
    refuse(30_000);
    assert.equal(rests.long(ID), null);
    refuse(30_001);
    assert.equal(rests.long(ID), "asks for a rest of 1 min");
    refuse(1_800_000);
    assert.equal(rests.long(ID), "asks for a rest of 30 min");
    /*- What is left is told, and is waited out once it is short. */
    pass(600_000);
    assert.equal(rests.long(ID), "asks for a rest of 20 min");
    pass(1_170_000);
    assert.equal(rests.long(ID), null);
    assert.equal(rests.leftMs(ID), 30_000);
  });

  test("is measured by the wait configured where no longer one is allowed", () => {
    const { rests, refuse } = bench(0);
    refuse();
    assert.equal(rests.leftMs(ID), 4_000);
    assert.equal(rests.long(ID), null);
    refuse(4_001);
    assert.equal(rests.long(ID), "asks for a rest of 1 min");
  });
});
