/**
 * Tests of the order a person set for a list of the app's
 * (`lib/rpc/ranked.ts`).
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { ranked } from "../lib/rpc/ranked.ts";

/** A list of the app's: each item has a name, and more. */
const LIST = ["a", "b", "c", "d"].map((name) => ({ name, of: `item ${name}` }));

/**
 * Puts the list into an order.
 *
 * @param names - The names, in the person's order.
 * @returns The names of the list in that order.
 */
function order(...names: ReadonlyArray<string>): string {
  return ranked(LIST, names)
    .map(({ name }) => name)
    .join("");
}

describe("a list in the order a person set", () => {
  test("stands as it is when no order is set", () => {
    assert.deepEqual(ranked(LIST, []), LIST);
  });

  test("has the items in the order of their names, each as it is", () => {
    assert.equal(order("d", "b", "c", "a"), "dbca");
    assert.deepEqual(ranked(LIST, ["c", "a", "d", "b"])[0], {
      name: "c",
      of: "item c",
    });
  });

  test("has the items that are not named after the others, as they stood", () => {
    assert.equal(order("c"), "cabd");
    assert.equal(order("d", "b"), "dbac");
  });

  test("passes over a name that stands for none, and one that comes again", () => {
    assert.equal(order("gone", "c", "gone too"), "cabd");
    assert.equal(order("c", "a", "c"), "cabd");
    assert.equal(order("gone"), "abcd");
  });

  test("leaves the list it was given alone, and an empty one empty", () => {
    const list = [...LIST];
    ranked(list, ["d"]);
    assert.deepEqual(list, LIST);
    assert.deepEqual(ranked([], ["a"]), []);
  });
});
