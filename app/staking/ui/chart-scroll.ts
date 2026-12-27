/**
 * A bar chart that is wider than its figure, and scrolls sideways in
 * it.
 *
 * The chart is drawn as wide as all its bars need, and its figure shows
 * so many of them at a time. The browser itself scrolls it: with the
 * scrollbar, a finger, a wheel, or the arrow keys. Nothing is drawn
 * again while it scrolls.
 *
 * The axis of values would scroll away with the chart. So a copy of it
 * lies over it, on a canvas of its own that keeps the figure's edge.
 * The copy is taken from the chart's own canvas at every draw, so the
 * two are always alike.
 *
 * The chart starts at its end, where the latest bars are, and keeps its
 * place when it is drawn again or gets another width. A chart whose bars
 * all fit is as wide as its figure: it does not scroll, and no key stops
 * at it.
 *
 * @module
 */
import type { Plugin, Scale, ScriptableTooltipContext } from "chart.js";
import { cloneTemplate, part } from "../../../lib/ui/template.ts";
import type { Figure } from "./chart-figure.ts";
import { TICK_SIZE } from "./chart-theme.ts";

/** Which end of a tooltip its pointer is at. */
type PointerEnd = "left" | "right";

/** What the chart of a figure that scrolls is built with. */
export interface ChartScroll {
  /** Lays the copy of the axis of values over the chart. */
  readonly plugin: Plugin<"bar">;
  /** Names as many bars along their axis as there is room for. */
  readonly nameBars: (axis: Scale) => void;
  /**
   * Chooses the side of a bar its tooltip stands on: the one with more
   * room in view.
   */
  readonly pointerEnd: (context: ScriptableTooltipContext<"bar">) => PointerEnd;
  /** Makes room for so many bars. Call it before each draw. */
  readonly setBars: (count: number) => void;
}

/**
 * The two values the stylesheet works the chart's width out of: how
 * wide the axis of values is, and how many times its figure the bars
 * need.
 */
const AXIS = "--gofurs-axis";
const VIEWS = "--gofurs-views";

/**
 * The room a bar's name needs along the axis, and how far a name reaches
 * to each side of its bar, in pixels. A name is two short lines, such as
 * `Mar` over `2027`.
 */
const NAME_ROOM = 3 * TICK_SIZE;
const NAME_REACH = 1.25 * TICK_SIZE;

/** How far the axis's lowest number reaches under the bars, in pixels. */
const NUMBER_REACH = 0.6 * TICK_SIZE;

/**
 * How many times as wide as its figure a chart's bars are.
 *
 * @param count - How many bars the chart has.
 * @param inView - How many of them show at a time.
 * @returns One when they all fit, and more when they do not.
 */
export function viewsOf(count: number, inView: number): number {
  return Math.max(1, count / inView);
}

/**
 * Chooses the bars that are named along their axis: every second one,
 * say, when each has room for half a name. The first bar that shows
 * while the chart is at its end is always named, so that no name is cut
 * at the axis of values there.
 *
 * @param count - How many bars the chart has.
 * @param inView - How many of them show at a time.
 * @param width - How wide the whole axis is, in pixels.
 * @returns The places of the bars that are named, in order.
 */
export function namedBars(
  count: number,
  inView: number,
  width: number,
): Array<number> {
  const step = Math.max(1, Math.ceil((NAME_ROOM * count) / width));
  const first = Math.max(0, count - inView) % step;
  return Array.from({ length: count }, (_, at) => at).filter(
    (at) => at % step === first,
  );
}

/**
 * Chooses which end of a tooltip its pointer is at.
 *
 * @param bar - Where the bar's middle is, along the chart.
 * @param from - Where the part of the chart that shows its bars starts.
 * @param to - Where that part ends.
 * @returns `left` for a bar in the first half, whose tooltip then stands
 *   on its right, and `right` for any other.
 */
export function endFor(bar: number, from: number, to: number): PointerEnd {
  return bar <= (from + to) / 2 ? "left" : "right";
}

/**
 * Lets a figure's chart scroll sideways, once it has more bars than are
 * to show at a time.
 *
 * @param figure - The figure, before its chart is built.
 * @param title - The figure's title.
 * @param inView - How many bars show at a time.
 * @param surface - The color the chart lies on.
 * @returns What the chart is built with.
 */
export function createChartScroll(
  figure: Figure,
  title: string,
  inView: number,
  surface: string,
): ChartScroll {
  const area = cloneTemplate("gofurs-plot-scroll-template", HTMLElement);
  const wide = part(area, "wide", HTMLDivElement);
  const axis = part(area, "axis", HTMLCanvasElement);
  figure.canvas.replaceWith(area);
  wide.prepend(figure.canvas);
  figure.plot.classList.add("gofurs-plot-scrolls");

  /*- How far the chart is scrolled: 0 at its start, 1 at its end. */
  let place = 1;
  const range = (): number => area.scrollWidth - area.clientWidth;
  area.addEventListener(
    "scroll",
    () => {
      place = range() > 0 ? area.scrollLeft / range() : place;
    },
    { passive: true },
  );

  return {
    plugin: {
      id: "gofursChartScroll",
      afterLayout: (chart) => {
        wide.style.setProperty(AXIS, `${chart.chartArea.left}px`);
        area.scrollLeft = place * range();
      },
      /*- By now the axes are drawn, and the bars are not. */
      beforeDatasetsDraw: (chart) => {
        const copy = axis.getContext("2d");
        if (copy === null) {
          return;
        }
        const ratio = chart.currentDevicePixelRatio;
        const { left, bottom } = chart.chartArea;
        axis.width = Math.ceil(left * ratio);
        axis.height = chart.canvas.height;
        axis.style.width = `${axis.width / ratio}px`;
        copy.fillStyle = surface;
        copy.fillRect(0, 0, axis.width, axis.height);
        copy.drawImage(chart.canvas, 0, 0);
        /*- The name of the first bar in view reaches under the numbers.
            The copy leaves it free. */
        copy.clearRect(
          (left - NAME_REACH) * ratio,
          (bottom + NUMBER_REACH) * ratio,
          axis.width,
          axis.height,
        );
      },
    },
    nameBars: (names) => {
      const named = new Set(namedBars(names.ticks.length, inView, names.width));
      names.ticks = names.ticks.filter((tick) => named.has(tick.value));
    },
    pointerEnd: ({ chart }) =>
      endFor(
        chart.getActiveElements()[0]?.element.x ?? 0,
        area.scrollLeft + chart.chartArea.left,
        area.scrollLeft + area.clientWidth,
      ),
    setBars: (count) => {
      const views = viewsOf(count, inView);
      wide.style.setProperty(VIEWS, `${views}`);
      if (views > 1) {
        area.tabIndex = 0;
        area.setAttribute("aria-label", `Chart: ${title}`);
      } else {
        area.removeAttribute("tabindex");
        area.removeAttribute("aria-label");
      }
    },
  };
}
