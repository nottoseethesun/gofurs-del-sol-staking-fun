/**
 * What the charts of the two timelines of stakes share: their axes,
 * their bars, the line of today, their keys and their tooltips.
 *
 * A timeline has an axis of days along its foot and an axis of the
 * staked token on its left. What a pool pays in the staked token is
 * drawn on the bars, as their top part. What it pays in another token
 * has an axis of its own on the right, in a color of its own
 * (`timeline-rewards.ts` says which token that is).
 *
 * A bar is a rectangle of the heat maps' kind (`chartjs-chart-matrix`).
 * It is placed by a corner, and its width and height are worked out
 * from the axes at every draw. So it spans its days exactly, however
 * wide the page is ({@link barLayer}).
 *
 * A tooltip gives amounts of tokens, and what they are worth in US
 * dollars. Chart.js writes each part of a tooltip in one color, and
 * the values have a color of their own. So the amounts stand above the
 * tooltip's body, and the values are its body ({@link tipWriter}).
 *
 * The line of today is drawn by `chartjs-plugin-annotation`, in the
 * colors of the page's header, with a flag above the chart
 * ({@link todayMarks}). The plugin's own type declarations do not
 * resolve under this project's module resolution, so this module
 * describes the few of the plugin's options it sets.
 *
 * @module
 */
import type {
  ChartArea,
  ChartDataset,
  Scale,
  ScaleOptions,
  ScriptableContext,
  Tick,
} from "chart.js";
import type { MatrixDataPoint } from "chartjs-chart-matrix";
import { legendItem } from "./chart-figure.ts";
import {
  TICK_SIZE,
  axisNumber,
  tickLook,
  type ChartTheme,
  type PartColors,
} from "./chart-theme.ts";
import {
  dayTicks,
  splitBar,
  tickText,
  type BarSplit,
  type TickStep,
  type TimeRange,
} from "./timeline-layout.ts";

/** A set of a timeline's rectangles, for Chart.js. */
export type MatrixSet = ChartDataset<"matrix", Array<MatrixDataPoint>>;

/** A bar of a timeline: a rectangle over a span of days. */
export interface Bar {
  /** When it starts, in milliseconds since 1970. */
  readonly from: number;
  /** When it ends. */
  readonly to: number;
  /** What it stands on, in tokens. */
  readonly base: number;
  /** The tokens staked: the height of its lower part. */
  readonly staked: number;
  /** What they earned in the same token: the height of its top part. */
  readonly earned: number;
  /** Whether its days are still to come. */
  readonly planned: boolean;
}

/** The bars of a timeline, as two sets of rectangles. */
export interface BarLayer {
  /** The parts of what was earned: drawn over the other set. */
  readonly earned: MatrixSet;
  /** The parts of the tokens staked. */
  readonly staked: MatrixSet;
  /** Gives the layer the bars of a draw. */
  readonly set: (bars: ReadonlyArray<Bar>) => void;
}

/** What a timeline's axes show at one draw. */
export interface Frame {
  /** The days the timeline spans. */
  readonly range: TimeRange;
  /** The highest the bars stand, in tokens. */
  readonly top: number;
  /**
   * The axis of the other reward token: its title, and the largest
   * amount drawn against it. `null` hides the axis.
   */
  readonly other: { readonly title: string; readonly top: number } | null;
}

/** What a timeline's key says of its marks. */
export interface KeyWords {
  /** Of the lower part of a bar. */
  readonly staked: string;
  /** Of the top part of a bar; `null` when no bar has one. */
  readonly earned: string | null;
  /**
   * Of the marks of the other reward token, and the class that draws
   * their swatch; `null` when there are none.
   */
  readonly other: { readonly swatch: string; readonly label: string } | null;
  /** Of a bar over days still to come; `null` when there is none. */
  readonly planned: string | null;
}

/** The lines of a timeline's tooltip, in their four parts. */
export interface TimelineTip {
  /** What is pointed at. */
  readonly title: ReadonlyArray<string>;
  /** Its amounts of tokens. */
  readonly amounts: ReadonlyArray<string>;
  /** What the amounts are worth in US dollars. */
  readonly worth: ReadonlyArray<string>;
  /** Its dates, and what else there is to say. */
  readonly more: ReadonlyArray<string>;
}

/** The mark a tooltip is written for, as far as a timeline looks at it. */
export interface TipItem {
  /** The place of the mark's set among the chart's sets. */
  readonly datasetIndex: number;
  /** The mark's place in its set. */
  readonly dataIndex: number;
}

/** What writes the parts of a tooltip, for Chart.js. */
export interface TipWriter {
  readonly title: (items: ReadonlyArray<TipItem>) => Array<string>;
  readonly beforeBody: (items: ReadonlyArray<TipItem>) => Array<string>;
  readonly label: (item: TipItem) => Array<string>;
  readonly labelTextColor: () => string;
  readonly footer: (items: ReadonlyArray<TipItem>) => Array<string>;
}

/** What the annotation plugin hands an option that is worked out. */
interface MarkContext {
  /** The chart the mark is drawn on. */
  readonly chart: {
    /** Where the chart's marks are drawn; none before it is laid out. */
    readonly chartArea: ChartArea | undefined;
    /** What the chart is drawn with. */
    readonly ctx: CanvasRenderingContext2D;
  };
}

/** A line of the annotation plugin, as far as a timeline sets it. */
interface LineMark {
  readonly type: "line";
  /** The axis the line crosses. */
  readonly scaleID: string;
  /** Where on that axis the line stands. */
  readonly value: () => number;
  readonly display: () => boolean;
  /** Whether the axis is widened to hold the line. */
  readonly adjustScaleRange: boolean;
  /**
   * When the line is drawn: before the set of a place, or after every
   * set.
   */
  readonly drawTime: number | "afterDatasetsDraw";
  readonly borderColor:
    string | ((context: MarkContext) => CanvasGradient | string);
  readonly borderWidth: number;
  /** The words on the line. */
  readonly label?: {
    readonly display: boolean;
    readonly content: string;
    /** Which end of the line the words stand at. */
    readonly position: "start" | "center" | "end";
    /** How far the words are moved down the chart, in pixels. */
    readonly yAdjust: number;
    readonly backgroundColor: string;
    readonly color: string;
    readonly font: {
      readonly family: string;
      readonly size: number;
      readonly weight: "normal" | "bold";
    };
    readonly padding: { readonly x: number; readonly y: number };
    readonly borderRadius: number;
  };
}

/** The annotation plugin's options, as far as a timeline sets them. */
export interface TodayMarks {
  /** Whether the marks are cut off at the edge of the chart's area. */
  readonly clip: boolean;
  /** The marks, by their names. */
  readonly annotations: Readonly<Record<string, LineMark>>;
}

/** An axis's options, as far as a draw sets them. */
interface AxisOptions {
  min?: unknown;
  max?: unknown;
  suggestedMax?: unknown;
  display?: unknown;
  title?: { text?: unknown };
}

/** A bar's shape at one draw, in pixels. */
interface Shape {
  /** How wide it is. */
  readonly width: number;
  /** The gap, at each of its ends, that keeps it clear of the next. */
  readonly clear: number;
  /** How its height is divided. */
  readonly split: BarSplit;
}

/** The id of the axis of days. */
const DAYS_AXIS = "x";

/** The id of the axis of the staked token. */
const AMOUNT_AXIS = "y";

/** The id of the axis of the other reward token. */
export const OTHER_AXIS = "other";

/** The least a bar is drawn wide, in pixels. */
const LEAST_WIDTH = 2;

/**
 * A bar at least this wide keeps a pixel clear at each of its ends, so
 * that two bars side by side stand a gap apart.
 */
const CLEAR_FROM = 6;

/** How much higher the other token's axis reaches than its marks. */
const HEADROOM = 1.15;

/** How wide the line of today is, in pixels. */
const TODAY_WIDTH = 2;

/** How wide the surface is kept clear at each side of the line. */
const TODAY_CLEAR = 1;

/** The room above the chart for the flag of today, in pixels. */
export const FLAG_ROOM = 26;

/** How far the flag of today is lifted, to stand above the chart. */
const FLAG_LIFT = 27;

/** The shape of a bar that cannot be placed yet. */
const NO_SHAPE: Shape = {
  width: 0,
  clear: 0,
  split: { earned: 0, gap: 0, staked: 0, lift: 0 },
};

/** Writes an amount of less than one in full: `0.0005`. */
const SMALL = new Intl.NumberFormat("en-US", { maximumFractionDigits: 9 });

/**
 * Chooses a part's color.
 *
 * @param part - The part's colors.
 * @param planned - Whether the part lies over days still to come.
 * @param lit - Whether its stake is pointed at or chosen.
 * @returns The color.
 */
function colorOf(part: PartColors, planned: boolean, lit: boolean): string {
  if (planned) {
    return lit ? part.plannedLit : part.planned;
  }
  return lit ? part.lit : part.rest;
}

/**
 * Builds the bars of a timeline.
 *
 * Each bar is two rectangles. The part of the tokens staked stands on
 * the bar's foot. The part of what they earned hangs from the bar's
 * top, and carries the gap under it as an edge in the surface's
 * color. So the top of a bar is drawn exactly where its amounts put
 * it.
 *
 * @param theme - The charts' colors and font.
 * @param isLit - Tells whether the bar at a place is lit: its stake
 *   is pointed at or chosen.
 * @param joined - Whether the bars stand side by side with no gap, as
 *   the stretches of the pool's timeline do. Each then reaches a pixel
 *   under the next, so that no seam shows between two. Bars that are
 *   not joined stand a gap apart, as the pieces of a wallet's stakes
 *   do.
 * @returns The layer.
 */
export function barLayer(
  theme: ChartTheme,
  isLit: (at: number) => boolean,
  joined: boolean,
): BarLayer {
  let bars: ReadonlyArray<Bar> = [];
  const shapeOf = (context: ScriptableContext<"matrix">): Shape => {
    const bar = bars[context.dataIndex];
    const days = context.chart.scales[DAYS_AXIS];
    const amounts = context.chart.scales[AMOUNT_AXIS];
    if (bar === undefined || days === undefined || amounts === undefined) {
      return NO_SHAPE;
    }
    const span =
      days.getPixelForValue(bar.to) - days.getPixelForValue(bar.from);
    const top = amounts.getPixelForValue(bar.base + bar.staked + bar.earned);
    const middle = amounts.getPixelForValue(bar.base + bar.staked);
    const bottom = amounts.getPixelForValue(bar.base);
    const width = joined ? Math.max(1, span) + 1 : Math.max(LEAST_WIDTH, span);
    return {
      width,
      clear: !joined && width >= CLEAR_FROM ? 1 : 0,
      split: splitBar(bottom - top, middle - top, bar.base > 0),
    };
  };
  const isPlanned = (at: number): boolean => bars[at]?.planned === true;
  /*- One of the two sets. `heightOf` gives the height of the set's
      part of a bar, and of the gap under that part. */
  const part = (
    colors: PartColors,
    anchorY: "top" | "bottom",
    heightOf: (split: BarSplit) => readonly [number, number],
  ): MatrixSet => ({
    data: [],
    anchorX: "left",
    anchorY,
    width: (context: ScriptableContext<"matrix">) => shapeOf(context).width,
    height: (context: ScriptableContext<"matrix">) => {
      const [height, gap] = heightOf(shapeOf(context).split);
      return height + gap;
    },
    borderWidth: (context: ScriptableContext<"matrix">) => {
      const shape = shapeOf(context);
      return {
        left: shape.clear,
        right: shape.clear,
        bottom: heightOf(shape.split)[1],
      };
    },
    borderColor: theme.surface,
    hoverBorderColor: theme.surface,
    backgroundColor: (context: ScriptableContext<"matrix">) =>
      colorOf(colors, isPlanned(context.dataIndex), isLit(context.dataIndex)),
    hoverBackgroundColor: (context: ScriptableContext<"matrix">) =>
      colorOf(colors, isPlanned(context.dataIndex), true),
  });
  const earned = part(theme.timeline.earned, "top", (split) => [
    split.earned,
    split.gap,
  ]);
  const staked = part(theme.timeline.staked, "bottom", (split) => [
    split.staked,
    split.lift,
  ]);
  return {
    earned,
    staked,
    set: (next) => {
      bars = next;
      earned.data = next.map((bar) => ({
        x: bar.from,
        y: bar.base + bar.staked + bar.earned,
      }));
      staked.data = next.map((bar) => ({ x: bar.from, y: bar.base }));
    },
  };
}

/**
 * Writes a number along an axis of amounts. An axis whose amounts are
 * all less than one writes them in full, since a reward in SOL may be
 * a few thousandths.
 *
 * @param value - The number.
 * @param _index - The tick's place, which is not used.
 * @param ticks - Every tick of the axis.
 * @returns The number, written as the whole axis writes its numbers.
 */
function amountTick(
  value: string | number,
  _index: number,
  ticks: ReadonlyArray<Tick>,
): string {
  const largest = Math.max(...ticks.map((tick) => tick.value));
  return largest >= 1
    ? axisNumber(Number(value), largest)
    : SMALL.format(Number(value));
}

/**
 * Builds the axis of days. Its marks are the starts of days, months
 * or years in UTC, as many as its width has room for.
 *
 * @param theme - The charts' colors and font.
 * @returns The axis's options, for Chart.js.
 */
function daysAxis(theme: ChartTheme): ScaleOptions<"linear"> {
  const look = tickLook(theme);
  /*- How far apart the marks were last set: the words of each mark
      depend on it. */
  let step: TickStep = { unit: "month", every: 1 };
  return {
    type: "linear",
    offset: false,
    grid: { color: theme.grid, drawOnChartArea: false, tickLength: 4 },
    border: { color: theme.grid },
    title: {
      display: true,
      text: "Days, in UTC",
      color: theme.text,
      font: look.font,
    },
    afterBuildTicks: (axis: Scale) => {
      const marks = dayTicks(axis.min, axis.max, axis.width);
      step = marks.step;
      axis.ticks = marks.at.map((value) => ({ value }));
    },
    ticks: {
      ...look,
      autoSkip: false,
      maxRotation: 0,
      callback: (
        value: string | number,
        index: number,
        ticks: ReadonlyArray<Tick>,
      ) => tickText(Number(value), step, ticks[index - 1]?.value ?? null),
    },
  };
}

/**
 * Builds an axis of amounts.
 *
 * @param theme - The charts' colors and font.
 * @param title - What the amounts are of.
 * @param side - Which side of the chart the axis stands on. The axis
 *   on the left draws the chart's grid lines, in the charts' own
 *   color for text. The axis on the right is written in the color
 *   of the marks that are read against it.
 * @returns The axis's options, for Chart.js.
 */
function amountAxis(
  theme: ChartTheme,
  title: string,
  side: "left" | "right",
): ScaleOptions<"linear"> {
  const look = tickLook(theme);
  const color = side === "left" ? theme.text : theme.timeline.other;
  return {
    type: "linear",
    position: side,
    display: side === "left",
    reverse: false,
    min: 0,
    grid: {
      color: theme.grid,
      drawOnChartArea: side === "left",
      drawTicks: false,
    },
    border: { display: false },
    title: { display: true, text: title, color, font: look.font },
    ticks: { ...look, color, maxTicksLimit: 6, callback: amountTick },
  };
}

/**
 * Builds a timeline's three axes: days, the staked token on the left,
 * and the other reward token on the right. The axis on the right is
 * hidden until a draw gives it marks ({@link fitAxes}).
 *
 * @param theme - The charts' colors and font.
 * @param staked - What the axis on the left is titled: the staked
 *   token.
 * @returns The axes' options, by their ids.
 */
export function timelineAxes(
  theme: ChartTheme,
  staked: string,
): Record<string, ScaleOptions<"linear">> {
  return {
    [DAYS_AXIS]: daysAxis(theme),
    [AMOUNT_AXIS]: amountAxis(theme, staked, "left"),
    [OTHER_AXIS]: amountAxis(theme, "", "right"),
  };
}

/**
 * Fits a timeline's axes to what a draw shows.
 *
 * @param axes - The chart's axes: `chart.options.scales`.
 * @param frame - What the axes are to show.
 */
export function fitAxes(
  axes: Record<string, AxisOptions | undefined> | undefined,
  frame: Frame,
): void {
  const days = axes?.[DAYS_AXIS];
  const amounts = axes?.[AMOUNT_AXIS];
  const other = axes?.[OTHER_AXIS];
  if (days === undefined || amounts === undefined || other === undefined) {
    return;
  }
  days.min = frame.range.min;
  days.max = frame.range.max;
  amounts.suggestedMax = frame.top > 0 ? frame.top : 1;
  other.display = frame.other !== null;
  if (frame.other !== null) {
    other.suggestedMax = frame.other.top * HEADROOM;
    if (other.title !== undefined) {
      other.title.text = frame.other.title;
    }
  }
}

/**
 * Colors the line of today: the theme's colors, from the line's top
 * to its bottom.
 *
 * @param chart - The chart the line is drawn on.
 * @param colors - The colors, from the top down.
 * @returns What the line is stroked with.
 */
function todayColor(
  chart: MarkContext["chart"],
  colors: ReadonlyArray<string>,
): CanvasGradient | string {
  const first = colors[0] ?? "";
  const height = chart.chartArea?.height ?? 0;
  if (colors.length < 2 || !(height > 0)) {
    return first;
  }
  /*- The plugin draws a line along its own length, from 0 at the
      line's start. A line down the chart starts at its top. */
  const gradient = chart.ctx.createLinearGradient(0, 0, height, 0);
  colors.forEach((color, at) => {
    gradient.addColorStop(at / (colors.length - 1), color);
  });
  return gradient;
}

/**
 * Builds the line of today: a thin line down the chart, with the
 * surface kept clear at each side of it so that it shows over a bar,
 * and a flag above the chart that names it. The first set of a chart
 * is drawn last, on top. The line is drawn just before the set of the
 * given place: over the sets after it, and under it and those before
 * it.
 *
 * @param theme - The charts' colors and font.
 * @param now - Gives the moment of today, in milliseconds since 1970;
 *   `null` while there is none to draw.
 * @param under - The place of the last set that is drawn over the
 *   line; `null` when the line is drawn over every set.
 * @returns The annotation plugin's options.
 */
export function todayMarks(
  theme: ChartTheme,
  now: () => number | null,
  under: number | null,
): TodayMarks {
  const shown = (): boolean => now() !== null;
  const at = (): number => now() ?? 0;
  const drawTime = under ?? "afterDatasetsDraw";
  return {
    clip: false,
    annotations: {
      clear: {
        type: "line",
        scaleID: DAYS_AXIS,
        value: at,
        display: shown,
        adjustScaleRange: false,
        drawTime,
        borderColor: theme.surface,
        borderWidth: TODAY_WIDTH + 2 * TODAY_CLEAR,
      },
      today: {
        type: "line",
        scaleID: DAYS_AXIS,
        value: at,
        display: shown,
        adjustScaleRange: false,
        drawTime,
        borderColor: (context) =>
          todayColor(context.chart, theme.timeline.today),
        borderWidth: TODAY_WIDTH,
        label: {
          display: true,
          content: "Today",
          position: "start",
          yAdjust: -FLAG_LIFT,
          backgroundColor: theme.dark,
          color: theme.ink,
          font: { family: theme.font, size: TICK_SIZE, weight: "bold" },
          padding: { x: 6, y: 3 },
          borderRadius: 4,
        },
      },
    },
  };
}

/**
 * Builds a timeline's key.
 *
 * @param words - What the key says of each mark.
 * @returns The key's items.
 */
export function timelineKey(words: KeyWords): Array<Element> {
  const items = [legendItem(["gofurs-legend-swatch-staked"], words.staked)];
  if (words.earned !== null) {
    items.push(legendItem(["gofurs-legend-swatch-earned"], words.earned));
  }
  if (words.other !== null) {
    items.push(legendItem([words.other.swatch], words.other.label));
  }
  if (words.planned !== null) {
    items.push(legendItem(["gofurs-legend-swatch-planned"], words.planned));
  }
  items.push(legendItem(["gofurs-legend-swatch-today"], "Today"));
  return items;
}

/**
 * Builds what writes a timeline's tooltip.
 *
 * @param theme - The charts' colors and font.
 * @param tipAt - Writes the lines for a mark; `null` when there is
 *   nothing to say of it.
 * @returns What Chart.js calls for each part of the tooltip.
 */
export function tipWriter(
  theme: ChartTheme,
  tipAt: (item: TipItem | undefined) => TimelineTip | null,
): TipWriter {
  return {
    title: (items) => [...(tipAt(items[0])?.title ?? [])],
    beforeBody: (items) => [...(tipAt(items[0])?.amounts ?? [])],
    label: (item) => [...(tipAt(item)?.worth ?? [])],
    labelTextColor: () => theme.usd,
    footer: (items) => [...(tipAt(items[0])?.more ?? [])],
  };
}
