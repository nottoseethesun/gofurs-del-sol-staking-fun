/**
 * Tests of the color scale of a heat map (`scaleOf` and `stepOf` of
 * `app/staking/ui/heatmaps.ts`).
 *
 * A map colors each wallet's square by the wallet's share. The scale
 * is fitted to the shares the map shows, and a share's step of it
 * follows the share's logarithm: 0 is the scale's darkest color, and
 * 100 its lightest. A wallet with no share is off the scale. Each
 * expected step is worked out by hand: halfway between 1 and 100 by
 * logarithm is 10.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { scaleOf, stepOf, type Scale } from "../app/staking/ui/heatmaps.ts";

/** A scale from a hundredth of a percent to one percent. */
const SCALE: Scale = { low: 0.0001, high: 0.01 };

describe("scaleOf", () => {
  test("runs from the smallest share to the largest", () => {
    assert.deepEqual(scaleOf([0.5, 0.001, 0.02]), { low: 0.001, high: 0.5 });
  });

  test("spans at least ten times: its bottom is a tenth of its top when the smallest share is more", () => {
    assert.deepEqual(scaleOf([0.2, 0.1, 0.05]), { low: 0.02, high: 0.2 });
    assert.deepEqual(scaleOf([0.3]), { low: 0.03, high: 0.3 });
  });

  test("is fitted to the wallets that have a share, whatever those with none", () => {
    assert.deepEqual(scaleOf([0, 0.5, 0, 0.001]), { low: 0.001, high: 0.5 });
  });

  test("is none when no wallet has a share", () => {
    assert.equal(scaleOf([]), null);
    assert.equal(scaleOf([0, 0, 0]), null);
  });
});

describe("stepOf", () => {
  test("puts the scale's two ends at its darkest and its lightest color", () => {
    assert.equal(stepOf(0.0001, SCALE), 0);
    assert.equal(stepOf(0.01, SCALE), 100);
  });

  test("follows the share's logarithm, not the share", () => {
    /*- Ten times the bottom is halfway to a hundred times it. */
    assert.equal(stepOf(0.001, SCALE), 50);
    /*- Half the top is far above the middle: log(50) / log(100). */
    assert.equal(stepOf(0.005, SCALE), 85);
  });

  test("keeps a share beyond either end at that end", () => {
    assert.equal(stepOf(0.5, SCALE), 100);
    assert.equal(stepOf(0.00001, SCALE), 0);
  });

  test("puts a wallet with no share off the scale", () => {
    assert.equal(stepOf(0, SCALE), null);
    assert.equal(stepOf(-0.1, SCALE), null);
    assert.equal(stepOf(Number.NaN, SCALE), null);
  });

  test("has no step where no wallet has a share", () => {
    assert.equal(stepOf(0, null), null);
    assert.equal(stepOf(0.01, null), null);
  });

  test("gives the smallest share of a fitted scale the darkest color, and the largest the lightest", () => {
    const shares = [0.4, 0.002, 0.03, 0];
    const scale = scaleOf(shares);
    assert.deepEqual(
      shares.map((share) => stepOf(share, scale)),
      [100, 0, 51, null],
    );
  });
});
