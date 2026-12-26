/**
 * Tests of the wait that takes only so long (`lib/settled-within.ts`):
 * it says whether the work ended in time, passes on what the work
 * throws in time, and leaves no failure unheard that comes later.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { settledWithin } from "../lib/settled-within.ts";
import { heldReads } from "./helpers/base-held-reads.ts";
import { settleAll } from "./helpers/fake-clock.ts";

/** A wait that a test's own work never comes near, in milliseconds. */
const AMPLE_MS = 60_000;

describe("settledWithin", () => {
  test("says so when the work ends in time", async () => {
    assert.equal(await settledWithin(Promise.resolve("done"), AMPLE_MS), true);
    const work = heldReads<string>();
    const waited = settledWithin(work.load(), AMPLE_MS);
    work.end(0, "done");
    assert.equal(await waited, true);
  });

  test("ends when the time is up, and the work goes on", async () => {
    const held = heldReads<string>();
    let brought: string | null = null;
    const work = held.load().then((text) => {
      brought = text;
    });
    assert.equal(await settledWithin(work, 1), false);
    assert.equal(brought, null);
    held.end(0, "later");
    await work;
    assert.equal(brought, "later");
  });

  test("throws what the work throws in time", async () => {
    await assert.rejects(
      settledWithin(Promise.reject(new Error("no luck")), AMPLE_MS),
      /^Error: no luck$/,
    );
  });

  test("work that fails after the time is up disturbs no one", async () => {
    const unheard: Array<unknown> = [];
    const note = (reason: unknown): void => {
      unheard.push(reason);
    };
    process.on("unhandledRejection", note);
    try {
      const held = heldReads<void>();
      assert.equal(await settledWithin(held.load(), 1), false);
      held.fail(0, new Error("too late"));
      await settleAll();
      assert.deepEqual(unheard, []);
    } finally {
      process.off("unhandledRejection", note);
    }
  });
});
