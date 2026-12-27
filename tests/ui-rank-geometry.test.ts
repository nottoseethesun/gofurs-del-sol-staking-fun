/**
 * Tests of the arithmetic of a list whose rows are dragged up and down
 * (`lib/ui/rank-geometry.ts`): the place at which a row would land, the
 * line that shows it, how far a row can be moved, and how fast the list
 * scrolls by itself.
 *
 * The rows here are of different heights, with gaps between them, as
 * the app's are.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  landingLine,
  landingPlace,
  scrollSpeed,
  shiftWithin,
  type RowBox,
} from "../lib/ui/rank-geometry.ts";

/** Three rows, at 0 to 80, 90 to 130 and 140 to 240. */
const ROWS: ReadonlyArray<RowBox> = [
  { top: 0, height: 80 },
  { top: 90, height: 40 },
  { top: 140, height: 100 },
];

describe("the place at which a dragged row would land", () => {
  test("is above the first row whose middle is below the pointer", () => {
    const places = [
      [0, 0],
      [39, 0],
      [40, 1],
      [85, 1],
      [109, 1],
      [110, 2],
      [189, 2],
      [190, 3],
      [240, 3],
    ] as const;
    for (const [pointer, place] of places) {
      assert.equal(landingPlace(ROWS, pointer), place, `at ${pointer}`);
    }
  });

  test("is the first or the last once the pointer is outside the list", () => {
    assert.equal(landingPlace(ROWS, -500), 0);
    assert.equal(landingPlace(ROWS, 5_000), 3);
  });

  test("is the only one there is in a list with no other row", () => {
    assert.equal(landingPlace([], 50), 0);
  });
});

describe("the line that shows where a dragged row would land", () => {
  test("stands in the middle of the gap between two rows", () => {
    assert.equal(landingLine(ROWS, 1), 85);
    assert.equal(landingLine(ROWS, 2), 135);
  });

  test("stands above the first row, and below the last", () => {
    assert.equal(landingLine(ROWS, 0), -5);
    assert.equal(landingLine(ROWS, 3), 245);
  });

  test("stands at the top of a list with no other row", () => {
    assert.equal(landingLine([], 0), 0);
  });
});

describe("how far a dragged row is moved", () => {
  const row: RowBox = { top: 90, height: 40 };

  test("is as far as the pointer, while the row stays in its list", () => {
    for (const shift of [-90, -30, 0, 25, 110]) {
      assert.equal(shiftWithin(shift, row, 240), shift);
    }
  });

  test("is no higher than the list's top, and no lower than its end", () => {
    assert.equal(shiftWithin(-91, row, 240), -90);
    assert.equal(shiftWithin(111, row, 240), 110);
    assert.equal(shiftWithin(-5_000, row, 240), -90);
    assert.equal(shiftWithin(5_000, row, 240), 110);
  });

  test("is not down at all when the row reaches past the list's end", () => {
    assert.equal(shiftWithin(30, { top: 0, height: 80 }, 60), 0);
  });
});

describe("how fast the list scrolls by itself", () => {
  /** The list is seen from 100 to 500; it scrolls within 50 of an edge. */
  const speedAt = (pointer: number): number =>
    scrollSpeed(pointer, { top: 100, bottom: 500 }, 50);

  test("is not at all while the pointer is well inside", () => {
    for (const pointer of [150, 300, 450]) {
      assert.equal(speedAt(pointer), 0, `at ${pointer}`);
    }
  });

  test("grows toward an edge, up at the upper one and down at the lower", () => {
    assert.ok(speedAt(140) < 0);
    assert.ok(speedAt(110) < speedAt(140));
    assert.ok(speedAt(460) > 0);
    assert.ok(speedAt(490) > speedAt(460));
    assert.equal(speedAt(110), -speedAt(490));
  });

  test("grows on beyond the edge, up to a limit", () => {
    assert.ok(speedAt(520) > speedAt(500));
    assert.equal(speedAt(550), 0.9);
    assert.equal(speedAt(9_000), 0.9);
    assert.equal(speedAt(-9_000), -0.9);
  });

  test("is none in a place that has no height", () => {
    assert.equal(scrollSpeed(100, { top: 100, bottom: 100 }, 0), 0);
  });
});
