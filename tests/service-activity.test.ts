/**
 * Tests of the pool's past as the staking service serves it
 * (`lib/staking/service.ts`: `activity`): brought up to date at each
 * request, and told with when the pool opened. Where what is new cannot
 * be read, what was read before is told, with why it is no later.
 *
 * The keeper of the pool's past is a stand-in, which a test sets
 * (`helpers/service-fakes.ts`). The app's own is tested in
 * `pool-history.test.ts`, and what a browser keeps of the past in
 * `service-kept.test.ts`.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { PoolActivity } from "../lib/staking/history.ts";
import { UserError } from "../lib/user-error.ts";
import { CLOCK_START } from "./helpers/fake-clock.ts";
import { serviceHarness, underWay } from "./helpers/service-fakes.ts";
import { serviceWorld } from "./helpers/service-world.ts";

/** The pool's transactions by day, as an earlier read counted them. */
const ACTIVITY: PoolActivity = {
  days: [
    { day: "2026-12-25", transactions: 3 },
    { day: "2027-01-10", transactions: 1 },
  ],
  from: "2026-12-25",
  to: "2027-01-15",
  complete: true,
  readAt: CLOCK_START,
};

/** What a page is told that has nothing to keep. */
const NOTHING = { pool: null, wallet: null };

describe("the pool's past, as a page is told of it", () => {
  test("is brought up to date first, and says when the pool opened", async () => {
    const world = serviceWorld();
    const { service, history } = serviceHarness(world);
    history.reading = async () => {
      history.activity = ACTIVITY;
      history.opened = 1_712_800_000n;
    };
    assert.deepEqual(await service.activity({}, underWay()), {
      activity: ACTIVITY,
      behind: null,
      openedAt: 1_712_800_000_000,
      keep: NOTHING,
    });
    assert.deepEqual(world.chain.asked, [], "nothing else is read for it");
  });

  test("does not say when the pool opened while that is not known", async () => {
    const { service, history } = serviceHarness(serviceWorld());
    history.activity = { ...ACTIVITY, complete: false };
    const { openedAt } = await service.activity({}, underWay());
    assert.equal(openedAt, null);
  });

  test("is read anew for whoever asks for that alone", async () => {
    const { service, history } = serviceHarness(serviceWorld());
    history.activity = ACTIVITY;
    await service.activity({}, underWay());
    await service.activity({ fresh: false }, underWay());
    await service.activity({ fresh: true }, underWay());
    assert.deepEqual(history.catchUps, [false, false, true]);
  });

  test("is told as it was read before when what is new cannot be read, with why", async () => {
    const { service, history } = serviceHarness(serviceWorld());
    history.activity = ACTIVITY;
    for (const [failure, behind] of [
      [new UserError("No provider answers.", 503), "No provider answers."],
      [
        new Error("connect ECONNREFUSED"),
        "What is new in the pool's past could not be read just now.",
      ],
    ] as const) {
      history.reading = () => Promise.reject(failure);
      const view = await service.activity({}, underWay());
      assert.equal(view.behind, behind);
      assert.deepEqual(view.activity, ACTIVITY);
    }
  });

  test("that was never read, and cannot be read now, is a failure, which reaches the caller as it is", async () => {
    const { service, history } = serviceHarness(serviceWorld());
    const failure = new UserError("No provider answers.", 503);
    history.reading = () => Promise.reject(failure);
    await assert.rejects(service.activity({}, underWay()), failure);
  });

  test("is never told as nothing: a read that leaves nothing held is a failure", async () => {
    const { service } = serviceHarness(serviceWorld());
    await assert.rejects(service.activity({}, underWay()), {
      message: "The pool's past was read, and nothing of it is held.",
    });
  });
});
