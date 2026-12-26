/**
 * The two heat maps of the Stats section.
 *
 * Both maps show the same wallets in the same places: one square for
 * each, in rank order, ten to a row. The first map colors a square by
 * the wallet's share of the circulating supply, and the second by its
 * share of the staking pool. So a wallet that holds much and stakes
 * little is light in one map and dark in the other. A click on a
 * square opens its wallet on the block explorer, and each map's table
 * lists every wallet with a link to the same place.
 *
 * A map's colors run from a darker shade of the map's own color to
 * that color, over the shares the map shows: one hue, the lighter the
 * larger the share. The steps follow the share's logarithm, since the
 * largest holder has thousands of times the smallest's. The scale's
 * top is the largest share shown. Its bottom is the smallest, or a
 * tenth of the top when that is less, so wallets that hold about the
 * same look about the same. A wallet with no share is off the scale:
 * its square is dim, in a color of its own. The legend says what both
 * ends stand for, and shows the dim square where there is one.
 *
 * A square's color is the text `color-mix(in oklab, <high> P%,
 * <low>)`, where the two colors are custom properties of the
 * stylesheet, read as they are written there. A canvas takes that
 * text as a fill, so the browser mixes the colors and this module
 * works out none. Chart.js cannot read such a color, and it works one
 * out for a square that is pointed at, so that square's colors are
 * named here too.
 *
 * @module
 */
import { Chart } from "chart.js";
import type {
  ChartConfiguration,
  ChartDataset,
  Plugin,
  ScriptableContext,
  TooltipItem,
} from "chart.js";
import type { MatrixDataPoint } from "chartjs-chart-matrix";
import { formatShare } from "../../../lib/format-amount.ts";
import type { HeatCell } from "../../../lib/staking/holders.ts";
import type { HeatmapView } from "../../../lib/staking/stats.ts";
import type { TokenView } from "../../../lib/staking/view-types.ts";
import {
  createFigure,
  legendItem,
  scaleItem,
  type Column,
  type TableView,
} from "./chart-figure.ts";
import { tooltipLook, type ChartTheme } from "./chart-theme.ts";
import { holderName, wordsFor, type Words } from "./chart-words.ts";
import type { ClientInfo } from "./client-info.ts";
import { countText } from "./format.ts";
import type { TokenMarks } from "./marks.ts";

/** What the heat maps use from the rest of the page. */
export interface HeatmapsDeps {
  /** Where the maps' figures go. */
  readonly host: Element;
  /** What the server told the page when it opened. */
  readonly info: ClientInfo;
  /** Writes amounts of tokens. */
  readonly marks: TokenMarks;
  /** The charts' colors and font. */
  readonly theme: ChartTheme;
}

/** The two heat maps. */
export interface Heatmaps {
  /** Draws the squares of a read. */
  readonly draw: (heat: HeatmapView, token: TokenView) => void;
  /** Says, in each map's place, why there are no maps yet. */
  readonly say: (message: string) => void;
}

/** A map's color scale: the shares its two ends stand for. */
export interface Scale {
  /** The share that has the darkest color. */
  readonly low: number;
  /** The share that has the lightest color. */
  readonly high: number;
}

/** What differs between the two maps. */
interface MapSpec {
  /** The title while no wallets are shown, or whatever they are. */
  readonly title: string;
  /** The sentence under the title. */
  readonly note: string;
  /** Which of the theme's colors is the map's lightest. */
  readonly high: "heatHoldings" | "heatPool";
  /** The theme's color for the map's smallest share. */
  readonly low: "heatHoldingsLow" | "heatPoolLow";
  /** The class that draws the map's colors in the legend. */
  readonly swatch: string;
  /** What the legend calls a square with no share. */
  readonly none: string;
  /** What a square's share is a share of. */
  readonly of: string;
  /** The share that colors a square. */
  readonly share: (cell: HeatCell) => number;
  /** The table's columns, after the wallet and its rank. */
  readonly columns: ReadonlyArray<Column>;
  /** A wallet's cells for those columns. */
  readonly cells: (cell: HeatCell, words: Words) => ReadonlyArray<string>;
  /** What a tooltip says after the map's own share. */
  readonly more: (cell: HeatCell, words: Words) => ReadonlyArray<string>;
}

/** What both maps show after one read. */
interface Shown {
  /** The wallets, in rank order. */
  readonly cells: ReadonlyArray<HeatCell>;
  /** The rank of the wallet searched for, when it is among them. */
  readonly found: number | null;
  /** Writes amounts, and links to the explorer. */
  readonly words: Words;
}

/** One heat map, in the page. */
interface HeatMap {
  /** Draws the squares of a read, under a title. */
  readonly draw: (shown: Shown, title: string) => void;
  /** Says, in the map's place, why there is no map yet. */
  readonly say: (message: string) => void;
}

/** How many squares a row holds. */
const COLUMNS = 10;

/** The gap between two squares, in pixels. */
const GAP = 2;

/** The space between the squares and the edge of their ground. */
const EDGE = 4;

/** How round a square's corners are, in pixels. */
const ROUND = 3;

/** The width of the outline of a square, in pixels. */
const OUTLINE = 2;

/**
 * A square at least this wide has its wallet's rank written on it. A
 * screen 390 pixels wide draws its squares a little under 28 wide.
 */
const NUMBERED_FROM = 26;

/** The largest a rank is written, in pixels. */
const RANK_SIZE = 13;

/** The least a scale spans: its top is this many times its bottom. */
const LEAST_SPAN = 10;

/** How much of the ink is mixed into a square that is pointed at. */
const LIT = 22;

/** What a map says when the server sent no wallet. */
const NO_HOLDERS = "No wallet holds the token.";

/** The map of all a wallet's tokens. */
const HOLDINGS: MapSpec = {
  title: "The Largest Holders, by All Their Tokens",
  note:
    "One square for each wallet, the largest first, row by row. A " +
    "lighter square holds a larger share of the circulating supply.",
  high: "heatHoldings",
  low: "heatHoldingsLow",
  swatch: "gofurs-legend-swatch-holdings",
  none: "No tokens",
  of: "of the circulating supply",
  share: (cell) => cell.supplyShare,
  columns: [
    { heading: "All its tokens", numeric: true },
    { heading: "Share of the circulating supply", numeric: true },
  ],
  cells: (cell, words) => [
    words.amount(cell.total),
    formatShare(cell.supplyShare),
  ],
  more: (cell, words) => [
    `All its tokens: ${words.amount(cell.total)}`,
    `Staked: ${words.amount(cell.staked)}`,
    `${formatShare(cell.poolShare)} of the staking pool`,
  ],
};

/** The map of a wallet's share of the staking pool. */
const POOL: MapSpec = {
  title: "The Same Wallets, by Their Share of the Staking Pool",
  note:
    "The same squares in the same places. A lighter square has a " +
    "larger share of the staking pool, and a dim one has no stake.",
  high: "heatPool",
  low: "heatPoolLow",
  swatch: "gofurs-legend-swatch-pool",
  none: "No stake",
  of: "of the staking pool",
  share: (cell) => cell.poolShare,
  columns: [
    { heading: "Tokens staked", numeric: true },
    { heading: "Share of the staking pool", numeric: true },
  ],
  cells: (cell, words) => [
    words.amount(cell.staked),
    formatShare(cell.poolShare),
  ],
  more: (cell, words) => [
    `Staked: ${words.amount(cell.staked)}`,
    `All its tokens: ${words.amount(cell.total)}`,
    `${formatShare(cell.supplyShare)} of the circulating supply`,
  ],
};

/**
 * Fits a color scale to the shares a map shows.
 *
 * @param shares - Each square's share.
 * @returns The scale; `null` when no square has a share.
 */
export function scaleOf(shares: ReadonlyArray<number>): Scale | null {
  const some = shares.filter((share) => share > 0);
  if (some.length === 0) {
    return null;
  }
  const high = Math.max(...some);
  return { low: Math.min(Math.min(...some), high / LEAST_SPAN), high };
}

/**
 * Finds a share's step of a scale, by the share's logarithm.
 *
 * @param share - The share.
 * @param scale - The scale; `null` when no square has a share.
 * @returns From 0, the darkest color, to 100, the lightest; `null` for
 *   no share, which is off the scale.
 */
export function stepOf(share: number, scale: Scale | null): number | null {
  if (scale === null || !(share > 0)) {
    return null;
  }
  const along = Math.log(share / scale.low) / Math.log(scale.high / scale.low);
  return Math.round(100 * Math.min(1, Math.max(0, along)));
}

/**
 * How many rows a map of so many squares has.
 *
 * @param count - How many squares.
 * @returns The rows: at least one.
 */
function rowsOf(count: number): number {
  return Math.max(1, Math.ceil(count / COLUMNS));
}

/**
 * Titles the first map.
 *
 * @param heat - The heat maps of a read.
 * @returns What the squares are, in a few words.
 */
function titleOf(heat: HeatmapView): string {
  const first = heat.cells[0];
  const last = heat.cells.at(-1);
  if (heat.mode === "around" && first !== undefined && last !== undefined) {
    return (
      `Holders number ${countText(first.rank)} to ` +
      `${countText(last.rank)}, by all their tokens`
    );
  }
  const count = countText(heat.cells.length);
  return heat.cells.length === 1
    ? "The largest holder, by all its tokens"
    : `The ${count} Largest Holders, by All Their Tokens`;
}

/**
 * Writes the ranks on a map's squares, when the squares are wide
 * enough for the longest of them.
 *
 * @param chart - The map.
 * @param shown - What the map shows.
 * @param steps - Each square's step of the scale; `null` for a
 *   square with no share.
 * @param theme - The charts' colors and font.
 */
function writeRanks(
  chart: Chart<"matrix", Array<MatrixDataPoint>>,
  shown: Shown,
  steps: ReadonlyArray<number | null>,
  theme: ChartTheme,
): void {
  const x = chart.scales["x"];
  const y = chart.scales["y"];
  if (x === undefined || y === undefined) {
    return;
  }
  const width = x.width / COLUMNS - GAP;
  if (width < NUMBERED_FROM) {
    return;
  }
  const { ctx } = chart;
  const rows = rowsOf(shown.cells.length);
  const longest = Math.max(...shown.cells.map((cell) => cell.rank));
  const size = Math.min(RANK_SIZE, Math.floor(width * 0.36));
  ctx.save();
  ctx.font = `600 ${size}px ${theme.font}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  if (ctx.measureText(String(longest)).width <= width - 2 * OUTLINE - 2) {
    shown.cells.forEach((cell, at) => {
      /*- Every color of the scale is light enough for the dark ink.
          The dim square of a wallet with no share takes the light. */
      ctx.fillStyle = (steps[at] ?? null) === null ? theme.ink : theme.dark;
      ctx.fillText(
        String(cell.rank),
        x.getPixelForValue(((at % COLUMNS) + 0.5) / COLUMNS),
        y.getPixelForValue((Math.floor(at / COLUMNS) + 0.5) / rows),
      );
    });
  }
  ctx.restore();
}

/**
 * Builds one heat map, in a figure of its own.
 *
 * @param deps - What the heat maps use from the rest of the page.
 * @param spec - What is this map's own.
 * @returns The map.
 */
function heatMap(deps: HeatmapsDeps, spec: MapSpec): HeatMap {
  const { theme } = deps;
  const high = theme[spec.high];
  const figure = createFigure(deps.host, {
    title: spec.title,
    note: spec.note,
    info: null,
  });
  figure.plot.classList.add("gofurs-plot-square");
  let shown: Shown | null = null;
  let steps: ReadonlyArray<number | null> = [];
  /*- How many rows the map's ground was last shaped for; none yet. */
  let shaped = 0;

  const low = theme[spec.low];
  const fill = (at: number): string => {
    const step = steps[at] ?? null;
    return step === null
      ? theme.heatNone
      : `color-mix(in oklab, ${high} ${step}%, ${low})`;
  };
  const isFound = (at: number): boolean =>
    shown !== null &&
    shown.found !== null &&
    shown.cells[at]?.rank === shown.found;
  const side = (
    context: ScriptableContext<"matrix">,
    axis: "x" | "y",
  ): number => {
    const scale = context.chart.scales[axis];
    if (scale === undefined) {
      return 0;
    }
    const length =
      axis === "x"
        ? scale.width / COLUMNS
        : scale.height / rowsOf(shown?.cells.length ?? 0);
    return Math.max(0, length - GAP);
  };

  const dataset: ChartDataset<"matrix", Array<MatrixDataPoint>> = {
    data: [],
    borderRadius: ROUND,
    width: (context: ScriptableContext<"matrix">) => side(context, "x"),
    height: (context: ScriptableContext<"matrix">) => side(context, "y"),
    backgroundColor: (context: ScriptableContext<"matrix">) =>
      fill(context.dataIndex),
    hoverBackgroundColor: (context: ScriptableContext<"matrix">) =>
      `color-mix(in oklab, ${theme.ink} ${LIT}%, ${fill(context.dataIndex)})`,
    borderColor: theme.highlight,
    borderWidth: (context: ScriptableContext<"matrix">) =>
      isFound(context.dataIndex) ? OUTLINE : 0,
    hoverBorderColor: (context: ScriptableContext<"matrix">) =>
      isFound(context.dataIndex) ? theme.highlight : theme.ink,
    hoverBorderWidth: OUTLINE,
  };
  const ranks: Plugin<"matrix"> = {
    id: "gofursRanks",
    afterDatasetsDraw: (drawn) => {
      if (shown !== null) {
        writeRanks(drawn, shown, steps, theme);
      }
    },
  };
  const cellAt = (at: number | undefined): HeatCell | undefined =>
    at === undefined ? undefined : shown?.cells[at];
  const config: ChartConfiguration<"matrix", Array<MatrixDataPoint>> = {
    type: "matrix",
    data: { datasets: [dataset] },
    plugins: [ranks],
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      layout: { padding: EDGE },
      onHover: (_event, elements) => {
        figure.canvas.classList.toggle("gofurs-plot-link", elements.length > 0);
      },
      plugins: {
        tooltip: {
          ...tooltipLook(theme),
          callbacks: {
            title: (items: Array<TooltipItem<"matrix">>) => {
              const cell = cellAt(items[0]?.dataIndex);
              return cell === undefined
                ? ""
                : `Number ${countText(cell.rank)} · ` +
                    holderName(cell.owner, cell.label);
            },
            label: (item: TooltipItem<"matrix">) => {
              const cell = cellAt(item.dataIndex);
              return cell === undefined
                ? ""
                : `${formatShare(spec.share(cell))} ${spec.of}`;
            },
            footer: (items: Array<TooltipItem<"matrix">>) => {
              const cell = cellAt(items[0]?.dataIndex);
              return cell === undefined || shown === null
                ? []
                : [...spec.more(cell, shown.words)];
            },
          },
        },
      },
      scales: {
        x: { type: "linear", display: false, min: 0, max: 1, offset: false },
        y: {
          type: "linear",
          display: false,
          reverse: true,
          min: 0,
          max: 1,
          offset: false,
        },
      },
    },
  };
  const chart = new Chart<"matrix", Array<MatrixDataPoint>>(
    figure.canvas,
    config,
  );
  /*- Chart.js hands a click on only after a frame has passed. A new
      tab opens for certain only from the click's own handler, so the
      canvas listens for itself and asks the chart which square was
      hit. */
  figure.canvas.addEventListener("click", (event) => {
    const hit = chart.getElementsAtEventForMode(
      event,
      "nearest",
      { intersect: true },
      false,
    )[0];
    const cell = cellAt(hit?.index);
    if (cell !== undefined && shown !== null) {
      window.open(
        shown.words.page(cell.owner),
        "_blank",
        "noopener,noreferrer",
      );
    }
  });

  return {
    draw: (next, title) => {
      const rows = rowsOf(next.cells.length);
      const scale = scaleOf(next.cells.map(spec.share));
      shown = next;
      steps = next.cells.map((cell) => stepOf(spec.share(cell), scale));
      dataset.data = next.cells.map((_cell, at) => ({
        x: ((at % COLUMNS) + 0.5) / COLUMNS,
        y: (Math.floor(at / COLUMNS) + 0.5) / rows,
      }));
      if (rows !== shaped) {
        shaped = rows;
        figure.plot.style.aspectRatio = `${COLUMNS} / ${rows}`;
        chart.resize();
      }
      chart.update();
      figure.setTitle(title);
      figure.setSummary(summaryOf(next, spec, scale));
      figure.setEmpty(next.cells.length === 0 ? NO_HOLDERS : null);
      figure.setLegend(legendOf(next, spec, scale));
      figure.setTable(tableOf(next, spec, title));
    },
    say: (message) => {
      figure.setEmpty(message);
    },
  };
}

/**
 * Says a map's main finding in words.
 *
 * @param shown - What the map shows.
 * @param spec - What is this map's own.
 * @param scale - The map's color scale; `null` when no square has a
 *   share.
 * @returns The sentences a screen reader says for the map.
 */
function summaryOf(shown: Shown, spec: MapSpec, scale: Scale | null): string {
  const count = shown.cells.length;
  if (count === 0) {
    return NO_HOLDERS;
  }
  const top = shown.cells.reduce<HeatCell | undefined>(
    (most, cell) =>
      most === undefined || spec.share(cell) > spec.share(most) ? cell : most,
    undefined,
  );
  const without = shown.cells.filter((cell) => !(spec.share(cell) > 0)).length;
  const wallets = count === 1 ? "1 wallet" : `${countText(count)} wallets`;
  const none = count === 1 ? "It has no share." : "None of them has a share.";
  const lack = without === 1 ? "has none" : "have none";
  return (
    `Heat map of ${wallets} in rank order, ${COLUMNS} to a row, ` +
    `colored by each wallet's share ${spec.of}.` +
    (top === undefined || scale === null
      ? ` ${none}`
      : ` The largest share is ${formatShare(scale.high)}, of number ` +
        `${countText(top.rank)}, ${holderName(top.owner, top.label)}.` +
        (without === 0
          ? ""
          : ` ${countText(without)} of the wallets ${lack}.`)) +
    (shown.found === null
      ? ""
      : ` The wallet searched for is number ${countText(shown.found)}.`)
  );
}

/**
 * Builds a map's legend: its color scale, the dim square of a wallet
 * with no share where there is one, and the outline of the wallet
 * searched for when it is among the squares.
 *
 * @param shown - What the map shows.
 * @param spec - What is this map's own.
 * @param scale - The map's color scale; `null` when no square has a
 *   share.
 * @returns The legend's items.
 */
function legendOf(
  shown: Shown,
  spec: MapSpec,
  scale: Scale | null,
): Array<Element> {
  const items: Array<Element> = [];
  if (scale !== null) {
    const low = formatShare(scale.low);
    const high = formatShare(scale.high);
    items.push(
      scaleItem(
        spec.swatch,
        low,
        high,
        `Colors: the lighter a square, the larger its share ${spec.of}, ` +
          `from ${low} at the darkest to ${high} at the lightest.`,
      ),
    );
  }
  if (shown.cells.some((cell) => !(spec.share(cell) > 0))) {
    items.push(legendItem(["gofurs-legend-swatch-none"], spec.none));
  }
  if (shown.found !== null) {
    items.push(
      legendItem(["gofurs-legend-swatch-found"], "The wallet you searched for"),
    );
  }
  return items;
}

/**
 * Lists a map's wallets as a table.
 *
 * @param shown - What the map shows.
 * @param spec - What is this map's own.
 * @param title - The map's title.
 * @returns The table: a row for each wallet, in rank order.
 */
function tableOf(shown: Shown, spec: MapSpec, title: string): TableView {
  return {
    caption: title,
    columns: [
      { heading: "Wallet", numeric: false },
      { heading: "Rank", numeric: true },
      ...spec.columns,
    ],
    rows: shown.cells.map((cell) => ({
      cells: [
        shown.words.link(cell.owner, cell.label),
        countText(cell.rank),
        ...spec.cells(cell, shown.words),
      ],
      marked: cell.rank === shown.found,
    })),
  };
}

/**
 * Builds the two heat maps, each in a figure of its own.
 *
 * @param deps - What the heat maps use from the rest of the page.
 * @returns The maps.
 * @throws When the page lacks the template the figures are copied
 *   from, or the charts were not set up first (`charts.ts`).
 */
export function createHeatmaps(deps: HeatmapsDeps): Heatmaps {
  const holdings = heatMap(deps, HOLDINGS);
  const pool = heatMap(deps, POOL);
  return {
    draw: (heat, token) => {
      const shown: Shown = {
        cells: heat.cells,
        found: heat.highlight,
        words: wordsFor(deps.info, deps.marks, token),
      };
      holdings.draw(shown, titleOf(heat));
      pool.draw(shown, POOL.title);
    },
    say: (message) => {
      holdings.say(message);
      pool.say(message);
    },
  };
}
