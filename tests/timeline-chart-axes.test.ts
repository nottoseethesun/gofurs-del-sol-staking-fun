/**
 * Tests for the axes of the two stake timelines and their line of
 * today (`app/staking/ui/timeline-chart.ts`): an axis of days along
 * the foot, the staked token on the left, the other reward token on
 * the right, and a thin line at now with a flag above the chart.
 *
 * Each is a set of options for Chart.js, built from values. The tests
 * ask the options for their marks and their colors as Chart.js does,
 * and check the values that matter. The chart's key is cloned from the
 * page's markup, and is not tested here.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { Scale, ScaleOptions, Tick } from "chart.js";
import {
  FLAG_ROOM,
  OTHER_AXIS,
  fitAxes,
  timelineAxes,
  todayMarks,
  type Frame,
} from "../app/staking/ui/timeline-chart.ts";
import { TODAY_COLORS, chartTheme } from "./helpers/timeline-theme.ts";

/** A scale for a callback that reads nothing of its scale. */
const NO_SCALE = {} as Scale;

/**
 * Writes the marks of an axis, as Chart.js asks for them.
 *
 * @param axis - The axis's options.
 * @param values - The marks' values, in order.
 * @returns What the axis writes at each mark.
 */
function wordsAlong(
  axis: ScaleOptions<"linear"> | undefined,
  values: ReadonlyArray<number>,
): Array<unknown> {
  const ticks: Array<Tick> = values.map((value) => ({ value }));
  return values.map((value, index) =>
    axis?.ticks?.callback?.call(NO_SCALE, value, index, ticks),
  );
}

/**
 * Lets an axis of days choose its marks, as Chart.js does when it
 * lays the axis out.
 *
 * @param axis - The axis's options.
 * @param min - Where the axis starts, in milliseconds since 1970.
 * @param max - Where it ends.
 * @param width - How wide it is, in pixels.
 * @returns The marks' values.
 */
function marksAlong(
  axis: ScaleOptions<"linear"> | undefined,
  min: number,
  max: number,
  width: number,
): Array<number> {
  const ticks: Array<Tick> = [];
  const scale = { min, max, width, ticks };
  axis?.afterBuildTicks?.(scale as unknown as Scale);
  return scale.ticks.map((tick) => tick.value);
}

describe("timelineAxes", () => {
  const axes = timelineAxes(chartTheme(), "$gofurs");

  test("a timeline has an axis of days, one of the staked token and one of the other reward token", () => {
    assert.deepEqual(Object.keys(axes).sort(), ["other", "x", "y"]);
    assert.equal(OTHER_AXIS, "other");
    assert.equal(axes["x"]?.type, "linear");
    assert.equal(axes["x"]?.title?.text, "Days, in UTC");
  });

  test("the staked token's axis is on the left, starts at nothing and draws the grid", () => {
    const left = axes["y"];
    assert.equal(left?.position, "left");
    assert.equal(left?.min, 0);
    assert.equal(left?.display, true);
    assert.equal(left?.reverse, false);
    assert.equal(left?.title?.text, "$gofurs");
    assert.equal(left?.grid?.drawOnChartArea, true);
    assert.equal(left?.ticks?.color, "text");
  });

  test("the other token's axis is on the right, starts at nothing, and is hidden until a draw gives it marks", () => {
    const right = axes[OTHER_AXIS];
    assert.equal(right?.position, "right");
    assert.equal(right?.min, 0);
    assert.equal(right?.display, false);
    assert.equal(right?.grid?.drawOnChartArea, false);
    assert.equal(right?.ticks?.color, "other");
    assert.equal(right?.title?.color, "other");
  });

  test("the axis of a 2-token stake writes its fractions", () => {
    assert.deepEqual(wordsAlong(axes["y"], [0, 0.5, 1, 1.5, 2]), [
      "0",
      "0.5",
      "1",
      "1.5",
      "2",
    ]);
    assert.deepEqual(wordsAlong(axes["y"], [0, 0.25, 0.5, 0.75, 1]), [
      "0",
      "0.25",
      "0.5",
      "0.75",
      "1",
    ]);
  });

  test("an axis whose amounts are all less than one writes them in full", () => {
    assert.deepEqual(
      wordsAlong(axes[OTHER_AXIS], [0, 0.0005, 0.001, 0.0015, 0.002]),
      ["0", "0.0005", "0.001", "0.0015", "0.002"],
    );
    assert.deepEqual(wordsAlong(axes["y"], [0, 0.2, 0.4, 0.6, 0.8]), [
      "0",
      "0.2",
      "0.4",
      "0.6",
      "0.8",
    ]);
  });

  test("an axis of thousands groups its digits, and one that reaches 10,000 writes its numbers short", () => {
    assert.deepEqual(wordsAlong(axes["y"], [0, 2500, 5000]), [
      "0",
      "2,500",
      "5,000",
    ]);
    assert.deepEqual(wordsAlong(axes["y"], [0, 5000, 10_000, 15_000]), [
      "0",
      "5K",
      "10K",
      "15K",
    ]);
  });

  test("the axis of days is marked at midnights in UTC, and the first mark names its year", () => {
    const days = timelineAxes(chartTheme(), "$gofurs")["x"];
    const marks = marksAlong(
      days,
      Date.UTC(2026, 11, 23, 6),
      Date.UTC(2026, 11, 25, 18),
      600,
    );
    assert.deepEqual(marks, [Date.UTC(2026, 11, 24), Date.UTC(2026, 11, 25)]);
    assert.deepEqual(wordsAlong(days, marks), ["Dec 24, 2026", "Dec 25"]);
  });

  test("the marks' words follow the step the axis last chose", () => {
    /*- Three months over 400 pixels have room for a mark a month. */
    const days = timelineAxes(chartTheme(), "$gofurs")["x"];
    const marks = marksAlong(
      days,
      Date.UTC(2026, 10, 1),
      Date.UTC(2027, 1, 1),
      400,
    );
    assert.deepEqual(marks, [
      Date.UTC(2026, 10, 1),
      Date.UTC(2026, 11, 1),
      Date.UTC(2027, 0, 1),
      Date.UTC(2027, 1, 1),
    ]);
    assert.deepEqual(wordsAlong(days, marks), [
      "Nov 2026",
      "Dec",
      "Jan 2027",
      "Feb",
    ]);
  });

  test("each chart's axis of days keeps the step of its own marks", () => {
    const wallet = timelineAxes(chartTheme(), "$gofurs")["x"];
    const pool = timelineAxes(chartTheme(), "$gofurs")["x"];
    const walletMarks = marksAlong(
      wallet,
      Date.UTC(2026, 11, 23),
      Date.UTC(2026, 11, 26),
      600,
    );
    marksAlong(pool, Date.UTC(2020, 0, 1), Date.UTC(2030, 0, 1), 500);
    assert.deepEqual(wordsAlong(wallet, walletMarks), [
      "Dec 23, 2026",
      "Dec 24",
      "Dec 25",
      "Dec 26",
    ]);
    assert.deepEqual(wordsAlong(pool, [Date.UTC(2027, 0, 1)]), ["2027"]);
  });
});

describe("fitAxes", () => {
  /** A draw of four tokens at most, with a pin of 2 SOL. */
  const frame: Frame = {
    range: { min: 1_000, max: 9_000 },
    top: 4,
    other: { title: "$sol Earned", top: 2 },
  };

  test("the axes span the draw's days and reach its highest bar", () => {
    const axes = timelineAxes(chartTheme(), "$gofurs");
    fitAxes(axes, frame);
    assert.equal(axes["x"]?.min, 1_000);
    assert.equal(axes["x"]?.max, 9_000);
    assert.equal(axes["y"]?.suggestedMax, 4);
    assert.equal(axes["y"]?.min, 0);
  });

  test("the other token's axis is shown with its title, and reaches 15% over its highest mark", () => {
    const axes = timelineAxes(chartTheme(), "$gofurs");
    fitAxes(axes, frame);
    const right = axes[OTHER_AXIS];
    assert.equal(right?.display, true);
    assert.equal(right?.title?.text, "$sol Earned");
    assert.ok(Math.abs(Number(right?.suggestedMax) - 2.3) < 1e-9);
    assert.equal(right?.min, 0);
  });

  test("a draw with nothing in the other token hides its axis again", () => {
    const axes = timelineAxes(chartTheme(), "$gofurs");
    fitAxes(axes, frame);
    fitAxes(axes, { ...frame, other: null });
    assert.equal(axes[OTHER_AXIS]?.display, false);
  });

  test("a draw with no bar still has an axis of one token", () => {
    const axes = timelineAxes(chartTheme(), "$gofurs");
    fitAxes(axes, { ...frame, top: 0 });
    assert.equal(axes["y"]?.suggestedMax, 1);
  });

  test("an axis with no title is fitted all the same", () => {
    const axes: Record<string, { display?: unknown; suggestedMax?: unknown }> =
      { x: {}, y: {}, other: {} };
    fitAxes(axes, frame);
    assert.equal(axes["other"]?.display, true);
    assert.ok(Math.abs(Number(axes["other"]?.suggestedMax) - 2.3) < 1e-9);
  });

  test("a chart that lacks an axis is left as it is", () => {
    const axes: Record<string, { min?: unknown; suggestedMax?: unknown }> = {
      x: {},
      y: {},
    };
    fitAxes(axes, frame);
    assert.deepEqual(axes, { x: {}, y: {} });
    assert.doesNotThrow(() => {
      fitAxes(undefined, frame);
    });
  });
});

describe("todayMarks", () => {
  test("the line of today stands at now on the axis of days, with the surface kept clear around it", () => {
    const marks = todayMarks(chartTheme(), () => 1_234, null);
    const { clear, today } = marks.annotations;
    assert.equal(marks.clip, false);
    assert.deepEqual(Object.keys(marks.annotations), ["clear", "today"]);
    for (const line of [clear, today]) {
      assert.equal(line?.type, "line");
      assert.equal(line?.scaleID, "x");
      assert.equal(line?.value(), 1_234);
      assert.equal(line?.display(), true);
      assert.equal(line?.adjustScaleRange, false);
    }
    assert.equal(today?.borderWidth, 2);
    assert.equal(clear?.borderWidth, 4);
    assert.equal(clear?.borderColor, "surface");
  });

  test("the line follows the clock: now is asked for at every draw", () => {
    let now: number | null = 1_234;
    const { today } = todayMarks(chartTheme(), () => now, null).annotations;
    now = 5_678;
    assert.equal(today?.value(), 5_678);
    now = null;
    assert.equal(today?.display(), false);
    assert.equal(today?.value(), 0);
  });

  test("the line is drawn over every set of marks, or just before the set it is told", () => {
    const over = todayMarks(chartTheme(), () => 1, null).annotations;
    assert.equal(over["clear"]?.drawTime, "afterDatasetsDraw");
    assert.equal(over["today"]?.drawTime, "afterDatasetsDraw");
    const under = todayMarks(chartTheme(), () => 1, 2).annotations;
    assert.equal(under["clear"]?.drawTime, 2);
    assert.equal(under["today"]?.drawTime, 2);
    const underFirst = todayMarks(chartTheme(), () => 1, 0).annotations;
    assert.equal(underFirst["today"]?.drawTime, 0);
  });

  test("a flag names the line, lifted to stand in the room above the chart", () => {
    const label = todayMarks(chartTheme(), () => 1, null).annotations["today"]
      ?.label;
    assert.equal(label?.display, true);
    assert.equal(label?.content, "Today");
    assert.equal(label?.position, "start");
    assert.equal(label?.backgroundColor, "dark");
    assert.equal(label?.color, "ink");
    /*- The flag is a line of text with padding above and under it. It
        is lifted by more than its height, so it covers none of the
        chart, and the room above the chart is higher than it. */
    const height = (label?.font.size ?? 0) * 1.2 + 2 * (label?.padding.y ?? 0);
    assert.ok(height > 0);
    assert.ok(-(label?.yAdjust ?? 0) >= height);
    assert.ok(FLAG_ROOM >= height);
  });
});

describe("todayMarks, the line's color", () => {
  /**
   * Asks the line of today for its color.
   *
   * @param colors - The theme's colors of the line.
   * @param height - How high the chart's area is; `null` before the
   *   chart is laid out.
   * @returns The color, and each gradient that was made for it: where
   *   it runs, and its stops.
   */
  const colorOf = (
    colors: ReadonlyArray<string>,
    height: number | null,
  ): { color: unknown; made: Array<Array<unknown>> } => {
    const made: Array<Array<unknown>> = [];
    const ctx = {
      createLinearGradient: (...ends: Array<number>) => {
        const record: Array<unknown> = [ends];
        made.push(record);
        return {
          addColorStop: (offset: number, color: string) => {
            record.push([offset, color]);
          },
        };
      },
    } as unknown as CanvasRenderingContext2D;
    const chartArea =
      height === null
        ? undefined
        : {
            left: 40,
            top: 26,
            right: 640,
            bottom: 26 + height,
            width: 600,
            height,
          };
    const line = todayMarks(chartTheme(colors), () => 1, null).annotations[
      "today"
    ];
    const color =
      typeof line?.borderColor === "function"
        ? line.borderColor({ chart: { chartArea, ctx } })
        : line?.borderColor;
    return { color, made };
  };

  test("the theme's colors run down the line, evenly spaced", () => {
    /*- The plugin draws a line along its own length, so the colors
        run from 0 to the height of the chart's area. */
    const { color, made } = colorOf(TODAY_COLORS, 300);
    assert.deepEqual(made, [
      [
        [0, 0, 300, 0],
        [0, "today-1"],
        [1 / 3, "today-2"],
        [2 / 3, "today-3"],
        [1, "today-4"],
      ],
    ]);
    assert.equal(typeof color, "object");
  });

  test("two colors run from the line's top to its bottom", () => {
    const { made } = colorOf(["today-1", "today-2"], 120);
    assert.deepEqual(made, [
      [
        [0, 0, 120, 0],
        [0, "today-1"],
        [1, "today-2"],
      ],
    ]);
  });

  test("before the chart is laid out, the line has the first color", () => {
    assert.deepEqual(colorOf(["today-1", "today-2"], null), {
      color: "today-1",
      made: [],
    });
    assert.deepEqual(colorOf(["today-1", "today-2"], 0), {
      color: "today-1",
      made: [],
    });
  });

  test("a theme with one color draws the line in it, and one with none in no color", () => {
    assert.deepEqual(colorOf(["today-1"], 300), {
      color: "today-1",
      made: [],
    });
    assert.deepEqual(colorOf([], 300), { color: "", made: [] });
  });
});
