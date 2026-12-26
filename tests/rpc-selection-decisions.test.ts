/**
 * Tests for the rule that selection makes one decision at a time
 * (`lib/rpc/selection.ts`, modeled in `spec/rpc-failover.pml`). A move
 * off a failing endpoint and the return to the first endpoint never
 * overlap. Many failures start one move, and many requests start one
 * return. A shutdown stops both, ends the start, and ends the hold's
 * restart. Any one health check can be made to wait, so that the other
 * decision can be tried meanwhile.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { RpcStoppedError } from "../lib/rpc/rpc-errors.ts";
import { settle, settleAll } from "./helpers/fake-clock.ts";
import {
  DOWN,
  HEALTHY,
  HOLD_MS,
  STICKY_MS,
  selectionFixture,
} from "./helpers/rpc-selection-fixture.ts";

/**
 * Counts the log lines that hold a text.
 *
 * @param lines - The log.
 * @param text - What to look for.
 * @returns How many lines hold it.
 */
function count(lines: ReadonlyArray<string>, text: string): number {
  return lines.filter((line) => line.includes(text)).length;
}

describe("createSelection: one move at a time", () => {
  test("a failure's report resolves once the move it started has settled", async () => {
    const { selection, fail, pause } = selectionFixture();
    await selection.start();
    const candidate = pause("b");
    let settled = false;
    const moved = fail("a").then(() => {
      settled = true;
    });
    await candidate.reached;
    await settle();
    assert.equal(settled, false);
    assert.equal(selection.current().name, "a");
    candidate.release();
    await moved;
    assert.equal(selection.current().name, "b");
  });

  test("a second failure during a move joins it, and starts no other", async () => {
    const { selection, fail, pause, probed, lines } = selectionFixture();
    await selection.start();
    probed.length = 0;
    const candidate = pause("b");
    const first = fail("a");
    await candidate.reached;
    let joined = false;
    const second = fail("a").then(() => {
      joined = true;
    });
    await settle();
    assert.equal(joined, false);
    assert.deepEqual(probed, ["b"]);
    candidate.release();
    await Promise.all([first, second]);
    assert.equal(selection.current().name, "b");
    assert.deepEqual(probed, ["b"]);
    assert.equal(count(lines, "FAILOVER"), 1);
  });
});

describe("createSelection: a move and the return never overlap", () => {
  test("while the return checks, a failure starts no move, and its report does not wait", async () => {
    const { selection, fail, pause, advance, probed, holds } =
      selectionFixture();
    await selection.start();
    await fail("a");
    await advance(STICKY_MS);
    const back = pause("a");
    selection.current();
    await back.reached;
    probed.length = 0;
    let reported = false;
    const report = fail("b").then(() => {
      reported = true;
    });
    await settle();
    assert.equal(reported, true);
    assert.deepEqual(probed, []);
    assert.equal(selection.current().name, "b");
    back.release();
    await report;
    await settle();
    assert.equal(selection.current().name, "a");
    assert.deepEqual(holds, []);
  });

  test("while the return checks, no failure holds, though no endpoint would pass a check", async () => {
    const { selection, health, fail, pause, advance, holds, lines } =
      selectionFixture();
    await selection.start();
    await fail("a");
    await advance(STICKY_MS);
    const back = pause("a");
    selection.current();
    await back.reached;
    /*- A move started now would find every endpoint down, and hold.
        The return, checking the first endpoint meanwhile, would then
        switch to it: every request held behind a healthy endpoint. */
    for (const name of ["a", "b", "c"]) {
      health.set(name, DOWN);
    }
    await Promise.all([fail("b"), fail("b"), fail("b")]);
    await settleAll();
    assert.deepEqual(holds, []);
    health.set("a", HEALTHY);
    back.release();
    await settle();
    assert.equal(selection.current().name, "a");
    assert.deepEqual(holds, []);
    assert.equal(count(lines, "HOLDING"), 0);
  });

  test("once the return's check has ended, a failure starts a move as before", async () => {
    const { selection, health, fail, advance, probed } = selectionFixture();
    await selection.start();
    await fail("a");
    health.set("a", DOWN);
    await advance(STICKY_MS);
    selection.current();
    await settle();
    assert.equal(selection.current().name, "b");
    probed.length = 0;
    await fail("b");
    assert.deepEqual(probed, ["c"]);
    assert.equal(selection.current().name, "c");
  });

  test("while every request is held, a failure starts no move: the list is to start over", async () => {
    const { selection, health, fail, probed, holds, advance } =
      selectionFixture();
    await selection.start();
    for (const name of ["a", "b", "c"]) {
      health.set(name, DOWN);
    }
    await fail("a");
    assert.equal(holds.length, 1);
    probed.length = 0;
    /*- A request that was under way when the hold began fails now. */
    for (const name of ["a", "b", "c"]) {
      health.set(name, HEALTHY);
    }
    await advance(HOLD_MS - 1);
    await fail("a");
    assert.deepEqual(probed, []);
    assert.equal(selection.current().name, "a");
    /*- Once the hold is over, a failure moves selection as before. */
    await advance(1);
    await fail("a");
    assert.deepEqual(probed, ["b"]);
    assert.equal(selection.current().name, "b");
  });

  test("while a move runs, no return starts", async () => {
    const { selection, fail, pause, advance, probed, lines } =
      selectionFixture();
    await selection.start();
    await fail("a");
    await advance(STICKY_MS);
    const candidate = pause("c");
    const moved = fail("b");
    await candidate.reached;
    probed.length = 0;
    assert.equal(selection.current().name, "b");
    await settle();
    assert.deepEqual(probed, []);
    candidate.release();
    await moved;
    assert.equal(selection.current().name, "c");
    assert.equal(count(lines, "back to a"), 0);
  });

  test("many requests at the sticky window's end start one check of the first", async () => {
    const { selection, fail, pause, advance, probed, lines } =
      selectionFixture();
    await selection.start();
    await fail("a");
    await advance(STICKY_MS);
    probed.length = 0;
    const back = pause("a");
    for (let request = 0; request < 5; request += 1) {
      assert.equal(selection.current().name, "b");
    }
    await back.reached;
    selection.current();
    await settle();
    assert.deepEqual(probed, ["a"]);
    back.release();
    await settle();
    assert.equal(selection.current().name, "a");
    assert.equal(count(lines, "back to a, from b"), 1);
  });
});

describe("createSelection: a shutdown", () => {
  test("a stop during the start's checks ends the start, and no endpoint is checked after it", async () => {
    const { selection, pause, probed, lines } = selectionFixture();
    const second = pause("b");
    const heard = assert.rejects(selection.start(), RpcStoppedError);
    await second.reached;
    selection.stop();
    second.release();
    await heard;
    assert.deepEqual(probed, ["a", "b"]);
    assert.equal(count(lines, "using"), 0);
  });

  test("after a stop, a failure moves nothing", async () => {
    const { selection, fail, probed } = selectionFixture();
    await selection.start();
    selection.stop();
    probed.length = 0;
    await fail("a");
    assert.equal(selection.current().name, "a");
    assert.deepEqual(probed, []);
  });

  test("a stop during a move leaves the endpoint in use as it was", async () => {
    const { selection, fail, pause, lines } = selectionFixture();
    await selection.start();
    const candidate = pause("b");
    const moved = fail("a");
    await candidate.reached;
    selection.stop();
    candidate.release();
    await moved;
    assert.equal(selection.current().name, "a");
    assert.equal(count(lines, "FAILOVER"), 0);
  });

  test("a stop during the failing endpoint's own check holds nothing", async () => {
    const { selection, health, fail, pause, holds, lines } = selectionFixture();
    await selection.start();
    for (const name of ["a", "b", "c"]) {
      health.set(name, DOWN);
    }
    const own = pause("a");
    const moved = fail("a");
    await own.reached;
    selection.stop();
    own.release();
    await moved;
    assert.deepEqual(holds, []);
    assert.equal(count(lines, "HOLDING"), 0);
  });

  test("a stop during the return's check leaves the endpoint in use as it was", async () => {
    const { selection, fail, pause, advance, lines } = selectionFixture();
    await selection.start();
    await fail("a");
    await advance(STICKY_MS);
    const back = pause("a");
    selection.current();
    await back.reached;
    selection.stop();
    back.release();
    await settle();
    assert.equal(selection.current().name, "b");
    assert.equal(count(lines, "back to a"), 0);
  });

  test("after a stop, a lapsed sticky window starts no return", async () => {
    const { selection, fail, advance, probed } = selectionFixture();
    await selection.start();
    await fail("a");
    selection.stop();
    await advance(STICKY_MS);
    probed.length = 0;
    selection.current();
    await settle();
    assert.deepEqual(probed, []);
    assert.equal(selection.current().name, "b");
  });

  test("after a stop, a hold's end starts nothing over", async () => {
    const { selection, health, fail, advance, holds, lines } =
      selectionFixture();
    await selection.start();
    await fail("a");
    for (const name of ["a", "b", "c"]) {
      health.set(name, DOWN);
    }
    await fail("b");
    assert.deepEqual(holds, [HOLD_MS]);
    selection.stop();
    await advance(HOLD_MS);
    assert.equal(selection.current().name, "b");
    assert.equal(count(lines, "the hold is over"), 0);
  });
});
