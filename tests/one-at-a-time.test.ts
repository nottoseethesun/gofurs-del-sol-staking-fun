/**
 * Tests of the queue that runs async work one piece at a time
 * (`lib/one-at-a-time.ts`): the pieces run in the order they were
 * queued, none before the one ahead of it has ended, and one that
 * fails stops none of those after it. The queue is idle once every
 * piece queued so far has ended.
 *
 * Each piece here is one a test holds open
 * (`tests/helpers/base-held-reads.ts`). So a test decides when it ends.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { oneAtATime } from "../lib/one-at-a-time.ts";
import { heldReads } from "./helpers/base-held-reads.ts";
import { settleAll } from "./helpers/fake-clock.ts";

describe("oneAtATime", () => {
  test("starts each piece only once the one before it has ended, in the order they were queued", async () => {
    const queue = oneAtATime();
    const pieces = heldReads<string>();
    const answers = [1, 2, 3].map(() => queue.run(pieces.load));
    await settleAll();
    assert.equal(pieces.begun(), 1);
    pieces.end(0, "first");
    await settleAll();
    assert.equal(pieces.begun(), 2);
    pieces.end(1, "second");
    await settleAll();
    assert.equal(pieces.begun(), 3);
    pieces.end(2, "third");
    assert.deepEqual(await Promise.all(answers), ["first", "second", "third"]);
  });

  test("a piece reads what the one before it left", async () => {
    const queue = oneAtATime();
    let count = 0;
    const addOne = async (): Promise<number> => {
      const found = count;
      await settleAll(2);
      count = found + 1;
      return count;
    };
    const answers = [1, 2, 3].map(() => queue.run(addOne));
    assert.deepEqual(await Promise.all(answers), [1, 2, 3]);
  });

  test("a piece that fails tells whoever queued it, and the ones after it run", async () => {
    const queue = oneAtATime();
    const pieces = heldReads<string>();
    const failing = queue.run(pieces.load);
    const after = queue.run(pieces.load);
    await settleAll();
    pieces.fail(0, new Error("it broke"));
    await assert.rejects(failing, /^Error: it broke$/);
    await settleAll();
    pieces.end(1, "second");
    assert.equal(await after, "second");
  });

  test("a piece that throws before it waits is told as a failure too", async () => {
    const queue = oneAtATime();
    const failing = queue.run(() => {
      throw new RangeError("at once");
    });
    await assert.rejects(failing, /^RangeError: at once$/);
    assert.equal(await queue.run(async () => 7), 7);
  });

  test("is idle at once when nothing is queued, and else once every piece queued so far has ended", async () => {
    const queue = oneAtATime();
    await queue.idle();
    const pieces = heldReads<string>();
    const failing = queue.run(pieces.load);
    const last = queue.run(pieces.load);
    let idle = false;
    const waited = queue.idle().then(() => {
      idle = true;
    });
    await settleAll();
    pieces.fail(0, new Error("it broke"));
    await assert.rejects(failing);
    await settleAll();
    assert.equal(idle, false, "the second piece still runs");
    pieces.end(1, "second");
    await waited;
    assert.equal(await last, "second");
  });

  test("two queues do not wait for each other", async () => {
    const pieces = heldReads<string>();
    const held = oneAtATime().run(pieces.load);
    assert.equal(await oneAtATime().run(async () => "free"), "free");
    pieces.end(0, "slow");
    assert.equal(await held, "slow");
  });
});
