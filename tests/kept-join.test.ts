/**
 * Tests of the rule by which two readings of one past are joined
 * (`lib/staking/kept-join.ts`): of two parts the one that reaches
 * further stays, and a moment still to come counts as the present one.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { further, laterOf } from "../lib/staking/kept-join.ts";

/**
 * Makes a part of a past.
 *
 * @param slot - The slot it reaches.
 * @param signatures - The transactions taken in that slot.
 * @returns The part.
 */
function part(slot: number, ...signatures: ReadonlyArray<string>) {
  return { edge: { slot, signatures } };
}

describe("further", () => {
  test("the part that reaches a later slot stays, whichever comes first", () => {
    const near = part(400, "a", "b");
    const far = part(500, "c");
    assert.equal(further(near, far), far);
    assert.equal(further(far, near), far);
  });

  test("of two that end in one slot, the one with more of its transactions stays", () => {
    const less = part(400, "a");
    const more = part(400, "a", "b");
    assert.equal(further(less, more), more);
    assert.equal(further(more, less), more);
  });

  test("of two that reach as far, the first stays", () => {
    const one = part(400, "a", "b");
    const other = part(400, "b", "a");
    assert.equal(further(one, other), one);
    assert.equal(further(other, one), other);
  });

  test("a part stays where the other reading has none", () => {
    const only = part(400, "a");
    assert.equal(further(only, null), only);
    assert.equal(further(null, only), only);
    assert.equal(further(null, null), null);
  });

  test("a slot is a number as a browser keeps it, or a bigint as the app holds it", () => {
    const near = { edge: { slot: 400n, signatures: ["a"] } };
    const far = { edge: { slot: 401n, signatures: ["a"] } };
    assert.equal(further(near, far), far);
    assert.equal(further(far, near), far);
  });
});

describe("laterOf", () => {
  test("two readings joined are as of the later one", () => {
    assert.equal(laterOf(5, 9, 100), 9);
    assert.equal(laterOf(9, 5, 100), 9);
  });

  test("a moment still to come counts as the present one", () => {
    assert.equal(laterOf(5, 900, 100), 100);
    assert.equal(laterOf(900, 5, 100), 100);
    assert.equal(laterOf(100, 5, 100), 100);
  });
});
