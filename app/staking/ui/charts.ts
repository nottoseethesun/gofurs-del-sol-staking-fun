/**
 * The six charts of the Stats section: five bar charts, and the line
 * of weight by lock-up (`weight-chart.ts`).
 *
 * Each chart has a figure of its own (`chart-figure.ts`). A chart is
 * built once, when the section is built, and is given new figures at
 * every read: it is never taken down and built again. Every chart has
 * one series, so none has a legend, and each has one axis of values.
 * What does not fit that axis is told in the tooltip and in the table:
 * a group's share of the staked tokens, say, beside its tokens.
 *
 * This module draws the bar charts, and `chart-bars.ts` says what each
 * one shows. A bar is thin, with its far end rounded and its near end
 * square on the baseline. Pointing anywhere along a bar's column, or
 * its row, shows its tooltip, so a thin bar is as easy to reach as a
 * thick one.
 *
 * Chart.js draws only what is registered with it. {@link setUpCharts}
 * registers the pieces these charts, the heat maps and the two
 * timelines of stakes use. The page's entry calls it once, before any
 * chart is built.
 *
 * @module
 */
import {
  BarController,
  BarElement,
  CategoryScale,
  Chart,
  LineController,
  LineElement,
  LinearScale,
  PointElement,
  Tooltip,
} from "chart.js";
import type { ChartConfiguration, ChartDataset, TooltipItem } from "chart.js";
import { MatrixController, MatrixElement } from "chartjs-chart-matrix";
import Annotation from "chartjs-plugin-annotation";
import type { StatsView } from "../../../lib/staking/stats.ts";
import type { TokenView } from "../../../lib/staking/view-types.ts";
import {
  BAR_CHARTS,
  noteOf,
  type Bar,
  type BarSpec,
  type BarView,
  type Label,
} from "./chart-bars.ts";
import { createFigure } from "./chart-figure.ts";
import { createChartScroll, type ChartScroll } from "./chart-scroll.ts";
import { nameSymbols } from "./chart-symbols.ts";
import {
  motion,
  numberTick,
  tickLook,
  tooltipLook,
  type ChartTheme,
} from "./chart-theme.ts";
import { wordsFor } from "./chart-words.ts";
import type { ClientInfo } from "./client-info.ts";
import type { TokenMarks } from "./marks.ts";
import { createWeightChart } from "./weight-chart.ts";

/** What the charts use from the rest of the page. */
export interface ChartsDeps {
  /** Where the charts' figures go. */
  readonly host: Element;
  /** What the server told the page when it opened. */
  readonly info: ClientInfo;
  /** Writes amounts of tokens. */
  readonly marks: TokenMarks;
  /** Opens the help topic of a key. */
  readonly help: (key: string) => void;
  /** The charts' colors and font. */
  readonly theme: ChartTheme;
}

/** The six charts. */
export interface Charts {
  /** Draws the figures of a read. */
  readonly draw: (stats: StatsView, token: TokenView) => void;
  /** Says, in each chart's place, why there are no charts yet. */
  readonly say: (message: string) => void;
  /** Marks a lock-up on the chart of weight; `null` for none. */
  readonly setLockup: (days: number | null) => void;
}

/** A bar chart, in the page. */
interface BarChart {
  /** Draws the bars of a read. */
  readonly draw: (view: BarView) => void;
  /** Says, in the chart's place, why there is no chart yet. */
  readonly say: (message: string) => void;
}

/** The widest a bar is drawn, in pixels. */
const BAR_WIDTH = 24;

/** How round a bar's far end is, in pixels. */
const BAR_ROUND = 4;

/**
 * Registers the pieces of Chart.js that the page's charts draw with:
 * bars, a line, the squares of the heat maps and of the timelines,
 * the two kinds of axis, the tooltip, and the plugin that draws a
 * timeline's line of today (`chartjs-plugin-annotation`). The page's
 * entry calls it once, before any chart is built.
 */
export function setUpCharts(): void {
  Chart.register(
    BarController,
    BarElement,
    CategoryScale,
    LinearScale,
    LineController,
    LineElement,
    PointElement,
    Tooltip,
    MatrixController,
    MatrixElement,
    Annotation,
  );
}

/**
 * Builds a bar chart's configuration.
 *
 * @param spec - What is fixed about the chart.
 * @param theme - The charts' colors and font.
 * @param dataset - The bars.
 * @param barAt - Finds the bar drawn at a place.
 * @param scroll - What lets the chart scroll; `null` for one that does
 *   not.
 * @returns The configuration for Chart.js.
 */
function configOf(
  spec: BarSpec,
  theme: ChartTheme,
  dataset: ChartDataset<"bar", Array<number>>,
  barAt: (at: number | undefined) => Bar | undefined,
  scroll: ChartScroll | null,
): ChartConfiguration<"bar", Array<number>, Label> {
  const ticks = tickLook(theme);
  const symbols = spec.sideways
    ? nameSymbols(theme, (at) => barAt(at)?.symbol ?? "")
    : null;
  const names = {
    type: "category" as const,
    grid: { display: false },
    border: { color: theme.grid },
    title: {
      display: spec.axis !== null,
      text: spec.axis ?? "",
      color: theme.text,
      font: ticks.font,
    },
    ticks: {
      ...ticks,
      maxRotation: 0,
      autoSkip: !spec.sideways && scroll === null,
      autoSkipPadding: 8,
    },
    ...(scroll === null ? {} : { afterBuildTicks: scroll.nameBars }),
    ...(symbols === null ? {} : { afterFit: symbols.makeRoom }),
  };
  const values = {
    type: "linear" as const,
    beginAtZero: true,
    grid: { color: theme.grid, drawTicks: false },
    border: { display: false },
    ticks: {
      ...ticks,
      maxTicksLimit: spec.sideways ? 5 : 6,
      ...(spec.counts ? { precision: 0 } : {}),
      callback: numberTick,
    },
  };
  return {
    type: "bar",
    data: { labels: [], datasets: [dataset] },
    plugins: [scroll, symbols].flatMap((part) =>
      part === null ? [] : [part.plugin],
    ),
    options: {
      indexAxis: spec.sideways ? "y" : "x",
      responsive: true,
      maintainAspectRatio: false,
      animation: motion(),
      interaction: {
        mode: "index",
        intersect: false,
        axis: spec.sideways ? "y" : "x",
      },
      layout: { padding: { top: 8, right: spec.sideways ? 16 : 4 } },
      plugins: {
        tooltip: {
          ...tooltipLook(theme),
          ...(scroll === null ? {} : { xAlign: scroll.pointerEnd }),
          callbacks: {
            title: (items: Array<TooltipItem<"bar">>) =>
              barAt(items[0]?.dataIndex)?.name ?? "",
            label: (item: TooltipItem<"bar">) =>
              barAt(item.dataIndex)?.lead ?? "",
            footer: (items: Array<TooltipItem<"bar">>) => [
              ...(barAt(items[0]?.dataIndex)?.more ?? []),
            ],
          },
        },
      },
      scales: spec.sideways ? { x: values, y: names } : { x: names, y: values },
    },
  };
}

/**
 * Builds a bar chart, in a figure of its own.
 *
 * @param deps - What the charts use from the rest of the page.
 * @param spec - What is fixed about the chart.
 * @returns The chart.
 */
function barChart(deps: ChartsDeps, spec: BarSpec): BarChart {
  const { theme } = deps;
  const figure = createFigure(deps.host, {
    title: spec.title,
    note: spec.note,
    info: { label: spec.about, open: () => deps.help(spec.key) },
  });
  const scroll =
    spec.inView === null
      ? null
      : createChartScroll(figure, spec.title, spec.inView.bars, theme.surface);
  let bars: ReadonlyArray<Bar> = [];
  /*- Chart.js works a color out of another for a bar that is pointed
      at, and cannot read a `color-mix()`. So both of that bar's colors
      are named here. */
  const dataset: ChartDataset<"bar", Array<number>> = {
    data: [],
    backgroundColor: theme.bar,
    hoverBackgroundColor: theme.barLit,
    borderWidth: 0,
    hoverBorderColor: theme.barLit,
    borderRadius: BAR_ROUND,
    maxBarThickness: BAR_WIDTH,
  };
  const chart = new Chart<"bar", Array<number>, Label>(
    figure.canvas,
    configOf(
      spec,
      theme,
      dataset,
      (at) => (at === undefined ? undefined : bars[at]),
      scroll,
    ),
  );
  return {
    draw: (view) => {
      bars = view.empty === null ? view.bars : [];
      chart.data.labels = bars.map((bar) => bar.tick);
      dataset.data = bars.map((bar) => bar.value);
      scroll?.setBars(bars.length);
      chart.update();
      /*- The width of a chart that scrolls follows from what was just
          laid out. Chart.js would see the new width by itself, but holds
          one that comes as the bars stop moving until the next draw. */
      chart.resize();
      figure.setNote(noteOf(spec, bars.length));
      figure.setSummary(view.empty ?? view.summary);
      figure.setEmpty(view.empty);
      figure.setTable({
        caption: spec.title,
        columns: spec.columns(deps.info.tokenText),
        rows: bars.map((bar) => ({ cells: bar.cells, marked: false })),
      });
    },
    say: (message) => {
      figure.setEmpty(message);
    },
  };
}

/**
 * Builds the six charts, each in a figure of its own, in the order the
 * section shows them.
 *
 * @param deps - What the charts use from the rest of the page.
 * @returns The charts.
 * @throws When the page lacks the template the figures are copied
 *   from, or {@link setUpCharts} was not called first.
 */
export function createCharts(deps: ChartsDeps): Charts {
  const bars = BAR_CHARTS.map((spec) => ({
    spec,
    chart: barChart(deps, spec),
  }));
  const weight = createWeightChart(deps.host, deps.theme, {
    label: "About Weight by Lock-up",
    open: () => deps.help("chart-weight-curve"),
  });
  return {
    draw: (stats, token) => {
      const words = wordsFor(deps.info, deps.marks, token);
      for (const { spec, chart } of bars) {
        chart.draw(spec.view(stats, words));
      }
      weight.draw(stats.weightCurve);
    },
    say: (message) => {
      for (const { chart } of bars) {
        chart.say(message);
      }
      weight.say(message);
    },
    setLockup: weight.setLockup,
  };
}
