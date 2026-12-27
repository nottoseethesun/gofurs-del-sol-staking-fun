/**
 * Tests of what the page is told of each rpc endpoint
 * (`lib/rpc/selection.ts`): its place in the list, its state, and what
 * was found wrong when it was last asked. The endpoint in use says so
 * too while it fails, since a list of one has no other to move to.
 * Health checks are scripted, and a fake clock moves time.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  BEHIND,
  DOWN,
  HEALTHY,
  HOLD_MS,
  REFUSED,
  selectionFixture,
  type SelectionFixture,
} from "./helpers/rpc-selection-fixture.ts";

/**
 * Lists each endpoint's state, and what is wrong with it.
 *
 * @param from - The selection's fixture.
 * @returns For each endpoint, its name, its state, and what is wrong.
 */
function standings(
  from: SelectionFixture,
): ReadonlyArray<readonly [string, string, string | null]> {
  return from.selection
    .status()
    .map(({ name, state, why }) => [name, state, why]);
}

describe("an endpoint that is not in use", () => {
  test("is unchecked until its own check is over, and before the start's checks none is in use", async () => {
    const { selection, health, pause } = selectionFixture();
    const states = (): Array<string> =>
      selection.status().map(({ state }) => state);
    assert.deepEqual(states(), ["unchecked", "unchecked", "unchecked"]);
    health.set("a", DOWN);
    const last = pause("c");
    const starting = selection.start();
    await last.reached;
    assert.deepEqual(states(), ["down", "standby", "unchecked"]);
    last.release();
    await starting;
    assert.deepEqual(states(), ["down", "in use", "standby"]);
  });

  test("says what its check found wrong, also while none has been picked", async () => {
    const { selection, health } = selectionFixture(["a", "b"]);
    health.set("a", DOWN);
    health.set("b", BEHIND);
    await assert.rejects(selection.start());
    assert.deepEqual(selection.status(), [
      { name: "a", primary: true, state: "down", why: "HTTP 503" },
      { name: "b", primary: false, state: "down", why: "60 slots behind" },
    ]);
  });

  test("is down when its last check failed, and a standby when it passed", async () => {
    const fixture = selectionFixture();
    fixture.health.set("b", BEHIND);
    await fixture.selection.start();
    assert.deepEqual(standings(fixture), [
      ["a", "in use", null],
      ["b", "down", "60 slots behind"],
      ["c", "standby", null],
    ]);
  });

  test("is failing once its requests fail at the rate", async () => {
    const fixture = selectionFixture();
    const { selection, health, window, byName } = fixture;
    health.set("c", DOWN);
    await selection.start();
    window.note(byName("b").id, false);
    window.note(byName("c").id, false);
    assert.deepEqual(standings(fixture), [
      ["a", "in use", null],
      ["b", "failing", null],
      ["c", "failing", null],
    ]);
  });

  test("is down, with the reason, once selection has left it for its failures", async () => {
    const fixture = selectionFixture();
    await fixture.selection.start();
    await fixture.fail("a");
    assert.deepEqual(standings(fixture), [
      ["a", "down", REFUSED],
      ["b", "in use", null],
      ["c", "standby", null],
    ]);
  });

  test("is down while it asks for a rest too long to be waited out, and says so", async () => {
    const fixture = selectionFixture();
    const { selection, rests, window, byName } = fixture;
    await selection.start();
    rests.set("b", "asks for a rest of 30 min");
    window.note(byName("b").id, false);
    assert.deepEqual(standings(fixture)[1], [
      "b",
      "down",
      "it asks for a rest of 30 min",
    ]);
    rests.delete("b");
    assert.deepEqual(standings(fixture)[1], ["b", "failing", null]);
  });

  test("is down no longer once it answered a request", async () => {
    const fixture = selectionFixture();
    const { selection, health, byName } = fixture;
    health.set("b", DOWN);
    await selection.start();
    selection.reportAnswer(byName("b"));
    assert.deepEqual(standings(fixture)[1], ["b", "standby", null]);
  });
});

describe("the endpoint in use", () => {
  test("says what is wrong once its requests fail at the rate, though a list of one never moves", async () => {
    const fixture = selectionFixture(["a"]);
    const { selection, window, byName, fail } = fixture;
    await selection.start();
    await fail("a");
    assert.deepEqual(standings(fixture), [["a", "in use", REFUSED]]);
    /*- One failure in three requests is 33%, under the 40% set. */
    window.note(byName("a").id, true);
    window.note(byName("a").id, true);
    assert.deepEqual(standings(fixture), [["a", "in use", null]]);
  });

  test("says that it asks for a long rest, where no other can be used", async () => {
    const fixture = selectionFixture(["a"]);
    const { selection, rests, fail } = fixture;
    await selection.start();
    rests.set("a", "asks for a rest of 30 min");
    await fail("a");
    assert.deepEqual(standings(fixture), [
      ["a", "in use", "it asks for a rest of 30 min"],
    ]);
  });

  test("says what its check found while every request is held, and nothing more once it answers", async () => {
    const fixture = selectionFixture(["a", "b"]);
    const { selection, health, byName, fail, holds, advance } = fixture;
    await selection.start();
    health.set("a", BEHIND);
    health.set("b", DOWN);
    await fail("a");
    assert.deepEqual(holds, [HOLD_MS]);
    assert.deepEqual(standings(fixture), [
      ["a", "in use", "60 slots behind"],
      ["b", "down", "HTTP 503"],
    ]);
    health.set("a", HEALTHY);
    await advance(HOLD_MS);
    selection.reportAnswer(byName("a"));
    assert.deepEqual(standings(fixture)[0], ["a", "in use", null]);
  });
});
