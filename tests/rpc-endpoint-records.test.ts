/**
 * Tests of what the app knows of its rpc endpoints, whichever decider
 * found it out (`lib/rpc/endpoint-records.ts`). How several deciders use
 * it is tested in `rpc-decider-shared.test.ts`.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  createEndpointRecords,
  newStanding,
} from "../lib/rpc/endpoint-records.ts";
import type { RestSettings } from "../lib/rpc/rests.ts";
import { fakeClock } from "./helpers/fake-clock.ts";

/** How long a rest is, neither figure the shipped one. */
const RESTS: RestSettings = {
  retryAfterFallbackSeconds: 4,
  maxRateLimitPenaltyMs: 30_000,
};

describe("the records of the endpoints", () => {
  test("begin with nothing in them", () => {
    const records = createEndpointRecords(fakeClock().clock, RESTS);
    assert.equal(records.slotSeen(), 0n);
    assert.equal(records.rests.leftMs("an id"), 0);
    assert.equal(records.readings.size, 0);
    assert.deepEqual(records.standing, newStanding());
    assert.equal(newStanding().wrong.size, 0);
    assert.equal(newStanding().excluded.size, 0);
  });

  test("time a rest by the clock they were given, and hand that clock on", async () => {
    const { clock, advance } = fakeClock();
    const records = createEndpointRecords(clock, RESTS);
    assert.equal(records.clock, clock);
    records.rests.refused("an id", null, clock.now());
    assert.equal(records.rests.leftMs("an id"), 4_000);
    await advance(1_500);
    assert.equal(records.rests.leftMs("an id"), 2_500);
  });

  test("keep the highest slot seen: one that is lower, or 0 for none, changes nothing", () => {
    const { sawSlot, slotSeen } = createEndpointRecords(
      fakeClock().clock,
      RESTS,
    );
    for (const [slot, highest] of [
      [90n, 90n],
      [120n, 120n],
      [119n, 120n],
      [0n, 120n],
      [2n ** 63n, 2n ** 63n],
    ] as const) {
      sawSlot(slot);
      assert.equal(slotSeen(), highest);
    }
  });

  test("are apart for each time they are begun", () => {
    const { clock } = fakeClock();
    const [one, other] = [
      createEndpointRecords(clock, RESTS),
      createEndpointRecords(clock, RESTS),
    ];
    one.sawSlot(90n);
    one.rests.refused("an id", null, clock.now());
    one.standing.wrong.set("an id", "HTTP 503");
    assert.equal(other.slotSeen(), 0n);
    assert.equal(other.rests.leftMs("an id"), 0);
    assert.equal(other.standing.wrong.size, 0);
  });
});
