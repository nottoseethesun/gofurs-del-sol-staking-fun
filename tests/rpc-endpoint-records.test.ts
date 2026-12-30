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
  recordsBeside,
  type EndpointRecords,
} from "../lib/rpc/endpoint-records.ts";
import type { RestSettings } from "../lib/rpc/rests.ts";
import { fakeClock, settleAll } from "./helpers/fake-clock.ts";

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

describe("the records of a list with an endpoint of a person's own", () => {
  /** An endpoint that others ask too, and one of the person's own. */
  const SHARED = "the id of a shared one";
  const OWN = "the id of the person's own";

  /**
   * Begins the records of others, and those of the list beside them.
   *
   * @returns Both, over one clock.
   */
  function beside(): {
    readonly others: EndpointRecords;
    readonly list: EndpointRecords;
  } {
    const others = createEndpointRecords(fakeClock().clock, RESTS);
    const list = recordsBeside(others, RESTS, (id) => id === SHARED);
    return { others, list };
  }

  test("note for the list alone what its endpoints say: a slot, how each stands, and what a check read", () => {
    const { others, list } = beside();
    list.sawSlot(2n ** 52n);
    for (const id of [SHARED, OWN]) {
      list.standing.wrong.set(id, "HTTP 503");
      list.standing.excluded.set(id, "another network");
    }
    assert.equal(list.slotSeen(), 2n ** 52n);
    assert.equal(others.slotSeen(), 0n);
    assert.deepEqual(others.standing, newStanding());
    assert.notEqual(list.readings, others.readings);
    others.sawSlot(90n);
    assert.equal(list.slotSeen(), 2n ** 52n);
  });

  test("share the rest that an endpoint of the others asks for, and keep to the list that of the person's own", () => {
    const { others, list } = beside();
    const { clock } = others;
    assert.equal(list.clock, clock);
    list.rests.refused(SHARED, 9_000, clock.now());
    list.rests.refused(OWN, 7_000, clock.now());
    assert.equal(others.rests.leftMs(SHARED), 9_000);
    assert.equal(others.rests.leftMs(OWN), 0);
    assert.equal(list.rests.leftMs(SHARED), 9_000);
    assert.equal(list.rests.leftMs(OWN), 7_000);
    assert.equal(list.rests.long(OWN), others.rests.long(SHARED));
    list.rests.answered(SHARED, clock.now());
    assert.equal(others.rests.leftMs(SHARED), list.rests.leftMs(SHARED));
  });

  test("share the turns at an endpoint of the others, and no other turns", async () => {
    const { others, list } = beside();
    /** Asks for the one turn at an endpoint; tells whether it is given. */
    const isGiven = async (
      { lanes }: EndpointRecords,
      lane: string,
    ): Promise<boolean> => {
      let given = false;
      const asked = lanes.acquire({
        lane,
        pacing: { intervalMs: 0, heavyIntervalMs: 0, maxInFlight: 1 },
        heavy: false,
        urgent: false,
        heldMs: () => 0,
        signal: undefined,
      });
      void asked.then(() => {
        given = true;
      });
      await settleAll();
      return given;
    };
    assert.equal(await isGiven(others, SHARED), true);
    assert.equal(await isGiven(list, SHARED), false, "the one turn is taken");
    assert.equal(await isGiven(others, OWN), true);
    assert.equal(await isGiven(list, OWN), true, "a turn of its own");
  });
});
