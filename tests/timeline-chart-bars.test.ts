/**
 * Tests for the bars of the two stake timelines
 * (`barLayer` of `app/staking/ui/timeline-chart.ts`). A bar is two
 * rectangles of the heat maps' kind: the tokens staked stand on the
 * bar's foot, and what they earned hangs from its top. Their width,
 * their height and their gaps are worked out from the chart's axes at
 * every draw.
 *
 * The tests work the options out as Chart.js does at a draw, with a
 * stand-in for the chart's axes. A theme whose every color is its own
 * name lets a test read which color a rectangle took.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { ScriptableContext } from "chart.js";
import {
  barLayer,
  type Bar,
  type MatrixSet,
} from "../app/staking/ui/timeline-chart.ts";
import { chartTheme } from "./helpers/timeline-theme.ts";

/**
 * The chart's axes, for a bar's options. A day is 10 pixels wide, with
 * day 0 at pixel 0. A token is 40 pixels high, with nothing at pixel
 * 400: a larger amount stands higher, at a smaller pixel.
 */
const SCALES = {
  x: { getPixelForValue: (value: number): number => value * 10 },
  y: { getPixelForValue: (value: number): number => 400 - value * 40 },
};

/**
 * Four bars, their times counted in days. The first stands on the
 * axis: 2 tokens and 0.5 earned. The second stands on it: 3 tokens,
 * and nothing earned. The third and the fourth are thinner than two
 * pixels, over days still to come.
 */
const BARS: ReadonlyArray<Bar> = [
  { from: 0, to: 30, base: 0, staked: 2, earned: 0.5, planned: false },
  { from: 10, to: 30, base: 2.5, staked: 3, earned: 0, planned: false },
  { from: 30, to: 30.125, base: 0, staked: 3, earned: 0, planned: true },
  { from: 40, to: 40.0625, base: 0, staked: 3, earned: 0, planned: true },
];

/**
 * Works out an option of a set of bars, as Chart.js does at a draw.
 *
 * @param option - The option: a value, or what works one out.
 * @param context - What Chart.js hands it.
 * @returns The value.
 */
function scripted(option: unknown, context: unknown): unknown {
  return typeof option === "function" ? option(context) : option;
}

/**
 * Works out how one rectangle of a set is drawn.
 *
 * @param set - The set.
 * @param at - The rectangle's place in the set.
 * @param scales - The chart's axes.
 * @returns Its width, its height, its edges and its colors.
 */
function drawnAt(
  set: MatrixSet,
  at: number,
  scales: unknown = SCALES,
): Record<string, unknown> {
  const context = {
    dataIndex: at,
    chart: { scales },
  } as unknown as ScriptableContext<"matrix">;
  return {
    width: scripted(set.width, context),
    height: scripted(set.height, context),
    edges: scripted(set.borderWidth, context),
    color: scripted(set.backgroundColor, context),
    lit: scripted(set.hoverBackgroundColor, context),
  };
}

describe("barLayer, the rectangles' places", () => {
  test("a bar is two rectangles from its first day: one hangs from its top, the other stands on its foot", () => {
    const layer = barLayer(chartTheme(), () => false, false);
    layer.set(BARS.slice(0, 2));
    assert.deepEqual(layer.earned.data, [
      { x: 0, y: 2.5 },
      { x: 10, y: 5.5 },
    ]);
    assert.deepEqual(layer.staked.data, [
      { x: 0, y: 0 },
      { x: 10, y: 2.5 },
    ]);
    assert.equal(layer.earned.anchorX, "left");
    assert.equal(layer.earned.anchorY, "top");
    assert.equal(layer.staked.anchorX, "left");
    assert.equal(layer.staked.anchorY, "bottom");
  });

  test("the bars of a later draw take the place of those before", () => {
    const layer = barLayer(chartTheme(), () => false, false);
    layer.set(BARS);
    layer.set(BARS.slice(1, 2));
    assert.deepEqual(layer.earned.data, [{ x: 10, y: 5.5 }]);
    assert.deepEqual(layer.staked.data, [{ x: 10, y: 2.5 }]);
  });
});

describe("barLayer, a bar's shape at a draw", () => {
  const layer = barLayer(chartTheme(), () => false, false);
  layer.set(BARS);

  test("a bar on the axis spans its days, with its reward over a gap and the tokens under it", () => {
    /*- 30 days are 300 pixels. 2.5 tokens are 100 pixels, of which
        the 0.5 earned are 20. The gap of 2 pixels between the parts
        is the lower edge of the top rectangle, and the tokens keep
        100 - 20 - 2 = 78. A pixel is kept clear at each side. */
    assert.deepEqual(drawnAt(layer.earned, 0), {
      width: 300,
      height: 22,
      edges: { left: 1, right: 1, bottom: 2 },
      color: "earned",
      lit: "earned-lit",
    });
    assert.deepEqual(drawnAt(layer.staked, 0), {
      width: 300,
      height: 78,
      edges: { left: 1, right: 1, bottom: 0 },
      color: "staked",
      lit: "staked-lit",
    });
  });

  test("a bar that stands on another keeps 2 pixels clear under it, and has no top part when it earned nothing", () => {
    /*- 20 days are 200 pixels, and 3 tokens are 120. The gap under
        the bar is the lower edge of the rectangle of the tokens. */
    assert.deepEqual(drawnAt(layer.earned, 1), {
      width: 200,
      height: 0,
      edges: { left: 1, right: 1, bottom: 0 },
      color: "earned",
      lit: "earned-lit",
    });
    assert.deepEqual(drawnAt(layer.staked, 1), {
      width: 200,
      height: 120,
      edges: { left: 1, right: 1, bottom: 2 },
      color: "staked",
      lit: "staked-lit",
    });
  });

  test("a bar is drawn 2 pixels wide at least, and one so thin keeps nothing clear at its sides", () => {
    /*- An eighth of a day is 1.25 pixels. */
    assert.deepEqual(drawnAt(layer.staked, 2), {
      width: 2,
      height: 120,
      edges: { left: 0, right: 0, bottom: 0 },
      color: "staked-planned",
      lit: "staked-planned-lit",
    });
  });

  test("a place with no bar, and a chart with no axes yet, draw nothing", () => {
    const nothing = { left: 0, right: 0, bottom: 0 };
    const none = drawnAt(layer.staked, 9);
    assert.equal(none["width"], 0);
    assert.equal(none["height"], 0);
    assert.deepEqual(none["edges"], nothing);
    const early = drawnAt(layer.earned, 0, {});
    assert.equal(early["width"], 0);
    assert.equal(early["height"], 0);
    assert.deepEqual(early["edges"], nothing);
    const halfBuilt = drawnAt(layer.earned, 0, { x: SCALES.x });
    assert.equal(halfBuilt["width"], 0);
  });

  test("a layer that was given no bars draws nothing", () => {
    const empty = barLayer(chartTheme(), () => false, false);
    assert.deepEqual(empty.earned.data, []);
    assert.deepEqual(empty.staked.data, []);
    assert.equal(drawnAt(empty.staked, 0)["width"], 0);
    assert.equal(drawnAt(empty.staked, 0)["height"], 0);
  });
});

describe("barLayer, bars that are joined", () => {
  const layer = barLayer(chartTheme(), () => false, true);
  layer.set(BARS);

  test("a joined bar reaches a pixel under the next, and keeps nothing clear at its sides", () => {
    assert.deepEqual(drawnAt(layer.earned, 0), {
      width: 301,
      height: 22,
      edges: { left: 0, right: 0, bottom: 2 },
      color: "earned",
      lit: "earned-lit",
    });
    assert.equal(drawnAt(layer.staked, 0)["width"], 301);
    assert.equal(drawnAt(layer.staked, 2)["width"], 2.25);
  });

  test("a joined bar thinner than a pixel is drawn as one of a pixel", () => {
    /*- A sixteenth of a day is 0.625 of a pixel. */
    assert.equal(drawnAt(layer.staked, 3)["width"], 2);
  });
});

describe("barLayer, the colors", () => {
  test("a lit bar has the lit color of each part, and the others their color at rest", () => {
    const layer = barLayer(chartTheme(), (at) => at === 1, false);
    layer.set(BARS);
    assert.equal(drawnAt(layer.earned, 0)["color"], "earned");
    assert.equal(drawnAt(layer.staked, 0)["color"], "staked");
    assert.equal(drawnAt(layer.earned, 1)["color"], "earned-lit");
    assert.equal(drawnAt(layer.staked, 1)["color"], "staked-lit");
  });

  test("a bar over days still to come has the fainter colors, lit or not", () => {
    const lit = new Set<number>();
    const layer = barLayer(chartTheme(), (at) => lit.has(at), false);
    layer.set(BARS);
    assert.equal(drawnAt(layer.earned, 2)["color"], "earned-planned");
    assert.equal(drawnAt(layer.staked, 2)["color"], "staked-planned");
    lit.add(2);
    assert.equal(drawnAt(layer.earned, 2)["color"], "earned-planned-lit");
    assert.equal(drawnAt(layer.staked, 2)["color"], "staked-planned-lit");
    assert.equal(drawnAt(layer.earned, 2)["lit"], "earned-planned-lit");
  });

  test("the gaps are drawn in the color of the surface, pointed at or not", () => {
    const layer = barLayer(chartTheme(), () => false, false);
    assert.equal(layer.earned.borderColor, "surface");
    assert.equal(layer.earned.hoverBorderColor, "surface");
    assert.equal(layer.staked.borderColor, "surface");
    assert.equal(layer.staked.hoverBorderColor, "surface");
  });
});
