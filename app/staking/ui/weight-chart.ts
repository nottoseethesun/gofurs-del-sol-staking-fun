/**
 * The chart of weight by lock-up: a line from the weight of the pool's
 * shortest lock-up to the weight of its longest, with a marker at the
 * lock-up the stake form shows.
 *
 * The server sends points along the line (`StatsView.weightCurve`).
 * The weight rises evenly with the lock-up (`lib/staking/math.ts`), so
 * the line is straight, and a lock-up between two points has the weight
 * the line's two ends give it. The marker is one more point of the
 * line, and the only one that is drawn. A lock-up longer than the
 * longest counts as the longest, as the program records it. A lock-up
 * shorter than the shortest has no weight, and no marker.
 *
 * Pointing anywhere over the chart shows the weight of the nearest
 * point, under a thin line that marks it.
 *
 * @module
 */
import { Chart } from "chart.js";
import type {
  ChartConfiguration,
  ChartDataset,
  Plugin,
  ScriptableContext,
  Tick,
  TooltipItem,
} from "chart.js";
import type { StatsView } from "../../../lib/staking/stats.ts";
import { createFigure, type FigureInfo } from "./chart-figure.ts";
import {
  axisNumber,
  motion,
  tickLook,
  tooltipLook,
  type ChartTheme,
} from "./chart-theme.ts";
import { weightText } from "./format.ts";

/** A point of the line the server sends. */
type CurvePoint = StatsView["weightCurve"][number];

/** A point the chart draws. */
interface Plotted {
  /** The lock-up, in days. */
  readonly days: number;
  /** Its weight. */
  readonly weight: number;
  /** Whether it is the lock-up the stake form shows. */
  readonly marked: boolean;
}

/** A point, as Chart.js takes it. */
interface Spot {
  readonly x: number;
  readonly y: number;
}

/** The chart of weight by lock-up. */
export interface WeightChart {
  /** Draws the line of a read. */
  readonly draw: (curve: ReadonlyArray<CurvePoint>) => void;
  /** Says, in the chart's place, why there is no chart yet. */
  readonly say: (message: string) => void;
  /** Marks a lock-up on the line; `null` for none. */
  readonly setLockup: (days: number | null) => void;
}

/** The figure's title. */
const TITLE = "Weight by lock-up";

/** The sentence under the title. */
const NOTE =
  "A longer lock-up gives a stake more weight, and so a larger share " +
  "of every reward.";

/** What the figure says when the server sent no line. */
const NO_LINE = "The pool's weights could not be drawn.";

/** The marker's radius, in pixels: 8 pixels show inside its ring. */
const MARKER = 5;

/** The width of the ring around the marker, in the surface's color. */
const RING = 2;

/** How far from a point a pointer still counts as on it, in pixels. */
const REACH = 12;

/**
 * Writes a lock-up.
 *
 * @param days - The lock-up, in days.
 * @returns Such as `365 days`.
 */
function lockupText(days: number): string {
  const count = Number(days.toFixed(2));
  return `${count.toLocaleString("en-US")} ${count === 1 ? "day" : "days"}`;
}

/**
 * Works out the weight of a lock-up, from the two ends of the line.
 *
 * @param curve - The points of the line, shortest lock-up first.
 * @param days - The lock-up, in days.
 * @returns The lock-up the program would record, with its weight;
 *   `null` when the lock-up is shorter than the pool's shortest, or
 *   there is no line.
 */
function weightAt(
  curve: ReadonlyArray<CurvePoint>,
  days: number,
): CurvePoint | null {
  const first = curve[0];
  const last = curve.at(-1);
  if (first === undefined || last === undefined || !(days >= first.days)) {
    return null;
  }
  const recorded = Math.min(days, last.days);
  const span = last.days - first.days;
  const rise = last.weight - first.weight;
  return {
    days: recorded,
    weight:
      span === 0
        ? first.weight
        : first.weight + (rise * (recorded - first.days)) / span,
  };
}

/**
 * Lists the points the chart draws: the line's own, and the marked
 * lock-up among them.
 *
 * @param curve - The points of the line, shortest lock-up first.
 * @param lockup - The lock-up to mark, in days; `null` for none.
 * @returns The points, shortest lock-up first.
 */
function plotted(
  curve: ReadonlyArray<CurvePoint>,
  lockup: number | null,
): Array<Plotted> {
  const marked = lockup === null ? null : weightAt(curve, lockup);
  if (marked === null) {
    return curve.map((point) => ({ ...point, marked: false }));
  }
  if (curve.some((point) => point.days === marked.days)) {
    return curve.map((point) => ({
      ...point,
      marked: point.days === marked.days,
    }));
  }
  return [
    ...curve.map((point) => ({ ...point, marked: false })),
    { ...marked, marked: true },
  ].sort((a, b) => a.days - b.days);
}

/**
 * Says the chart's main finding in words.
 *
 * @param points - The points the chart draws.
 * @returns The sentences a screen reader says for the chart.
 */
function summaryOf(points: ReadonlyArray<Plotted>): string {
  const first = points[0];
  const last = points.at(-1);
  if (first === undefined || last === undefined) {
    return NO_LINE;
  }
  const marked = points.find((point) => point.marked);
  return (
    `Line chart of weight by lock-up. The weight rises evenly from ` +
    `${weightText(first.weight)} for ${lockupText(first.days)} to ` +
    `${weightText(last.weight)} for ${lockupText(last.days)}.` +
    (marked === undefined ? "" : ` ${markedText(marked)}`)
  );
}

/**
 * Says the weight of the marked lock-up.
 *
 * @param marked - The marked point.
 * @returns The sentence.
 */
function markedText(marked: Plotted): string {
  return (
    `A lock-up of ${lockupText(marked.days)} has weight ` +
    `${weightText(marked.weight)}.`
  );
}

/**
 * Writes a number along the axis of lock-ups.
 *
 * @param value - The number of days.
 * @param _index - The tick's place, which is not used.
 * @param ticks - Every tick of the axis.
 * @returns The number, written as the whole axis writes its numbers.
 */
function dayTick(
  value: string | number,
  _index: number,
  ticks: ReadonlyArray<Tick>,
): string {
  return axisNumber(
    Number(value),
    Math.max(...ticks.map((tick) => tick.value)),
  );
}

/**
 * Builds what draws a thin line down the chart at the point pointed
 * at, under the chart's own line.
 *
 * @param theme - The charts' colors and font.
 * @returns The Chart.js plugin.
 */
function crosshair(theme: ChartTheme): Plugin<"line"> {
  return {
    id: "gofursCrosshair",
    beforeDatasetsDraw: (chart) => {
      const active = chart.getActiveElements()[0];
      if (active === undefined) {
        return;
      }
      const { ctx, chartArea } = chart;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(active.element.x, chartArea.top);
      ctx.lineTo(active.element.x, chartArea.bottom);
      ctx.lineWidth = 1;
      ctx.strokeStyle = theme.text;
      ctx.stroke();
      ctx.restore();
    },
  };
}

/**
 * Builds the chart's configuration.
 *
 * @param theme - The charts' colors and font.
 * @param dataset - The line.
 * @param pointAt - Finds the point drawn at a place in the line.
 * @returns The configuration for Chart.js.
 */
function configOf(
  theme: ChartTheme,
  dataset: ChartDataset<"line", Array<Spot>>,
  pointAt: (at: number | undefined) => Plotted | undefined,
): ChartConfiguration<"line", Array<Spot>> {
  const ticks = tickLook(theme);
  return {
    type: "line",
    data: { datasets: [dataset] },
    plugins: [crosshair(theme)],
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: motion(),
      interaction: { mode: "index", intersect: false },
      layout: { padding: { top: 10, right: 14 } },
      plugins: {
        tooltip: {
          ...tooltipLook(theme),
          callbacks: {
            title: (items: Array<TooltipItem<"line">>) => {
              const point = pointAt(items[0]?.dataIndex);
              return point === undefined
                ? ""
                : `A lock-up of ${lockupText(point.days)}`;
            },
            label: (item: TooltipItem<"line">) => {
              const point = pointAt(item.dataIndex);
              return point === undefined
                ? ""
                : `Weight ${weightText(point.weight)}`;
            },
            footer: (items: Array<TooltipItem<"line">>) =>
              pointAt(items[0]?.dataIndex)?.marked === true
                ? "The lock-up the stake form shows"
                : "",
          },
        },
      },
      scales: {
        x: {
          type: "linear",
          grid: { display: false },
          border: { color: theme.grid },
          title: {
            display: true,
            text: "Lock-up, in days",
            color: theme.text,
            font: ticks.font,
          },
          ticks: {
            ...ticks,
            maxTicksLimit: 7,
            includeBounds: false,
            callback: dayTick,
          },
        },
        y: {
          type: "linear",
          grid: { color: theme.grid, drawTicks: false },
          border: { display: false },
          ticks: {
            ...ticks,
            maxTicksLimit: 6,
            callback: (value: string | number) => weightText(Number(value)),
          },
        },
      },
    },
  };
}

/**
 * Builds the chart of weight by lock-up, in a figure of its own.
 *
 * @param host - Where the figure goes.
 * @param theme - The charts' colors and font.
 * @param info - The figure's circled "i".
 * @returns The chart.
 */
export function createWeightChart(
  host: Element,
  theme: ChartTheme,
  info: FigureInfo,
): WeightChart {
  const figure = createFigure(host, { title: TITLE, note: NOTE, info });
  let curve: ReadonlyArray<CurvePoint> = [];
  let lockup: number | null = null;
  let points: ReadonlyArray<Plotted> = [];

  const dataset: ChartDataset<"line", Array<Spot>> = {
    data: [],
    borderColor: theme.line,
    borderWidth: 2,
    tension: 0,
    clip: MARKER + RING,
    pointRadius: (context: ScriptableContext<"line">) =>
      points[context.dataIndex]?.marked === true ? MARKER : 0,
    pointHoverRadius: MARKER,
    pointHitRadius: REACH,
    pointBackgroundColor: theme.line,
    pointBorderColor: theme.surface,
    pointBorderWidth: RING,
    pointHoverBackgroundColor: theme.line,
    pointHoverBorderColor: theme.surface,
    pointHoverBorderWidth: RING,
  };
  const chart = new Chart<"line", Array<Spot>>(
    figure.canvas,
    configOf(theme, dataset, (at) =>
      at === undefined ? undefined : points[at],
    ),
  );

  /*- Draws the line and the marker as they stand. A change of the
      marker alone is drawn at once: the stake form may change it at
      every move of a slider. */
  const render = (mode?: "none"): void => {
    points = plotted(curve, lockup);
    const marked = points.find((point) => point.marked);
    const first = points[0];
    const last = points.at(-1);
    const days = chart.options.scales?.["x"];
    dataset.data = points.map((point) => ({ x: point.days, y: point.weight }));
    /*- The axis runs from the shortest lock-up to the longest, so the
        line spans the chart. Its numbers are round ones in between. */
    if (days !== undefined && first !== undefined && last !== undefined) {
      days.min = first.days;
      days.max = last.days;
    }
    chart.update(mode);
    figure.setNote(
      marked === undefined ? NOTE : `${NOTE} ${markedText(marked)}`,
    );
    figure.setSummary(summaryOf(points));
    figure.setEmpty(points.length === 0 ? NO_LINE : null);
    figure.setTable({
      caption: TITLE,
      columns: [
        { heading: "Lock-up", numeric: false },
        { heading: "Weight", numeric: true },
      ],
      rows: points.map((point) => ({
        cells: [
          point.marked
            ? `${lockupText(point.days)} (in the stake form)`
            : lockupText(point.days),
          weightText(point.weight),
        ],
        marked: point.marked,
      })),
    });
  };

  return {
    draw: (next) => {
      curve = next;
      render();
    },
    say: (message) => {
      figure.setEmpty(message);
    },
    setLockup: (days) => {
      if (days === lockup) {
        return;
      }
      lockup = days;
      if (curve.length > 0) {
        render("none");
      }
    },
  };
}
