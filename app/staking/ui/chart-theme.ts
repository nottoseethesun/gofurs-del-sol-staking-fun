/**
 * What the page's charts draw with: the colors and the font of the
 * page's stylesheet, and the look every chart shares.
 *
 * Each color is a custom property of the stylesheet, read by its name
 * with `getComputedStyle`. The value read is the property's own text: a
 * color code, or a `color-mix()` of two. A canvas takes either as a
 * fill, so the charts hand the text on as it is. Chart.js cannot read a
 * `color-mix()`, and it works a color out of another in one case only:
 * a mark that is pointed at. So every chart names that color itself.
 *
 * A person who asked the system for less motion gets charts that do not
 * move: {@link motion} turns every animation off.
 *
 * @module
 */

/** The colors and the font the charts draw with. */
export interface ChartTheme {
  /** A bar at rest. */
  readonly bar: string;
  /** A bar that is pointed at. */
  readonly barLit: string;
  /** A line, and the markers on it. */
  readonly line: string;
  /** Grid lines, axes and a tooltip's edge. */
  readonly grid: string;
  /** Axis labels, and the lesser lines of a tooltip. */
  readonly text: string;
  /** A tooltip's leading line, and a number on a dark square. */
  readonly ink: string;
  /** A value in US dollars. */
  readonly usd: string;
  /** A tooltip's ground, and a number on a light square. */
  readonly dark: string;
  /** What a chart's marks lie on. */
  readonly surface: string;
  /** The color of a heat map's square that has no share. */
  readonly heatNone: string;
  /** The color of the largest share of the circulating supply. */
  readonly heatHoldings: string;
  /** The color of the smallest share of the circulating supply. */
  readonly heatHoldingsLow: string;
  /** The color of the largest share of the staking pool. */
  readonly heatPool: string;
  /** The color of the smallest share of the staking pool. */
  readonly heatPoolLow: string;
  /** The outline of the square of a wallet that was searched for. */
  readonly highlight: string;
  /** What the two timelines of stakes draw with. */
  readonly timeline: TimelineTheme;
  /** The font family. */
  readonly font: string;
}

/** The colors of one part of a timeline's bars. */
export interface PartColors {
  /** The part over days gone by. */
  readonly rest: string;
  /** The same, of a stake that is pointed at or chosen. */
  readonly lit: string;
  /** The part over days that are still to come. */
  readonly planned: string;
  /** The same, of a stake that is pointed at or chosen. */
  readonly plannedLit: string;
}

/** The colors of the two timelines of stakes. */
export interface TimelineTheme {
  /** The tokens staked. */
  readonly staked: PartColors;
  /** What the stakes earned in the staked token. */
  readonly earned: PartColors;
  /** What they earned in another token, and that token's axis. */
  readonly other: string;
  /** The line of today: its colors, from its top to its bottom. */
  readonly today: ReadonlyArray<string>;
}

/** A font of a tooltip. */
interface TooltipFont {
  readonly family: string;
  readonly size: number;
  readonly weight: "normal" | "bold";
}

/**
 * How every tooltip looks. A tooltip has three parts: what is pointed
 * at, then its value, then what else is known of it. The value leads:
 * it alone is bold, in the strongest ink. The two timelines of stakes
 * have a value in US dollars too, bold in a color of its own
 * (`timeline-chart.ts`).
 */
export interface TooltipLook {
  readonly backgroundColor: string;
  readonly borderColor: string;
  readonly borderWidth: number;
  readonly cornerRadius: number;
  readonly padding: number;
  readonly caretSize: number;
  readonly displayColors: boolean;
  readonly titleColor: string;
  readonly titleFont: TooltipFont;
  readonly titleMarginBottom: number;
  readonly bodyColor: string;
  readonly bodyFont: TooltipFont;
  readonly footerColor: string;
  readonly footerFont: TooltipFont;
  readonly footerMarginTop: number;
}

/** How the labels along an axis look. */
export interface TickLook {
  readonly color: string;
  readonly font: { readonly family: string; readonly size: number };
  readonly padding: number;
}

/** How long a chart takes to move to new figures, in milliseconds. */
const MOVE_MS = 300;

/** The size of the labels along an axis, in pixels. */
export const TICK_SIZE = 15;

/** From this value up, an axis writes its numbers short: `20K`. */
const SHORT_FROM = 10_000;

/** Writes a number in full, with its digits grouped: `2,500`. */
const FULL = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

/** Writes a number short: `2.5K`, `120M`. */
const SHORT = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});

/**
 * Reads the charts' colors and font from the stylesheet.
 *
 * @returns The theme.
 * @throws When the stylesheet does not set one of the properties.
 */
export function readTheme(): ChartTheme {
  const style = getComputedStyle(document.documentElement);
  const read = (name: string): string => {
    const value = style.getPropertyValue(name).trim().replace(/\s+/g, " ");
    if (value === "") {
      throw new Error(`the stylesheet does not set ${name}`);
    }
    return value;
  };
  return {
    bar: read("--gofurs-chart-bar-rest"),
    barLit: read("--gofurs-chart-bar"),
    line: read("--gofurs-chart-line"),
    grid: read("--gofurs-chart-grid"),
    text: read("--gofurs-chart-text"),
    ink: read("--gofurs-text"),
    usd: read("--gofurs-usd"),
    dark: read("--gofurs-page"),
    surface: read("--gofurs-chart-surface"),
    heatNone: read("--gofurs-heat-none"),
    heatHoldings: read("--gofurs-heat-holdings"),
    heatHoldingsLow: read("--gofurs-heat-holdings-low"),
    heatPool: read("--gofurs-heat-pool"),
    heatPoolLow: read("--gofurs-heat-pool-low"),
    highlight: read("--gofurs-highlight"),
    timeline: {
      staked: {
        rest: read("--gofurs-timeline-staked"),
        lit: read("--gofurs-timeline-staked-lit"),
        planned: read("--gofurs-timeline-staked-planned"),
        plannedLit: read("--gofurs-timeline-staked-planned-lit"),
      },
      earned: {
        rest: read("--gofurs-timeline-earned"),
        lit: read("--gofurs-timeline-earned-lit"),
        planned: read("--gofurs-timeline-earned-planned"),
        plannedLit: read("--gofurs-timeline-earned-planned-lit"),
      },
      other: read("--gofurs-timeline-other"),
      today: [
        read("--gofurs-timeline-today-1"),
        read("--gofurs-timeline-today-2"),
        read("--gofurs-timeline-today-3"),
        read("--gofurs-timeline-today-4"),
      ],
    },
    font: read("--gofurs-sans"),
  };
}

/**
 * How a chart moves to new figures: briefly, or not at all for a person
 * who asked the system for less motion.
 *
 * @returns The animation for Chart.js; `false` for none.
 */
export function motion(): false | { readonly duration: number } {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ? false
    : { duration: MOVE_MS };
}

/**
 * The look of a tooltip.
 *
 * @param theme - The charts' colors and font.
 * @returns The options that set it, for any kind of chart.
 */
export function tooltipLook(theme: ChartTheme): TooltipLook {
  const lesser: TooltipFont = {
    family: theme.font,
    size: 12,
    weight: "normal",
  };
  return {
    backgroundColor: theme.dark,
    borderColor: theme.grid,
    borderWidth: 1,
    cornerRadius: 6,
    padding: 10,
    caretSize: 5,
    displayColors: false,
    titleColor: theme.text,
    titleFont: lesser,
    titleMarginBottom: 4,
    bodyColor: theme.ink,
    bodyFont: { family: theme.font, size: 13, weight: "bold" },
    footerColor: theme.text,
    footerFont: lesser,
    footerMarginTop: 4,
  };
}

/**
 * The look of the labels along an axis.
 *
 * @param theme - The charts' colors and font.
 * @returns The options that set it.
 */
export function tickLook(theme: ChartTheme): TickLook {
  return {
    color: theme.text,
    font: { family: theme.font, size: TICK_SIZE },
    padding: 8,
  };
}

/**
 * Writes a number of an axis. One axis writes all its numbers one way:
 * in full while its largest is small, and short once it is not.
 *
 * @param value - The number.
 * @param largest - The largest number the axis writes.
 * @returns Such as `2,500`, or `2.5K` on an axis that reaches 10,000.
 */
export function axisNumber(value: number, largest: number): string {
  return largest >= SHORT_FROM ? SHORT.format(value) : FULL.format(value);
}

/**
 * Writes the number of one tick, as Chart.js asks for it.
 *
 * @param value - The number.
 * @param _index - The tick's place, which is not used.
 * @param ticks - Every tick of the axis.
 * @returns The number, written as the whole axis writes its numbers.
 */
export function numberTick(
  value: string | number,
  _index: number,
  ticks: ReadonlyArray<{ readonly value: number }>,
): string {
  return axisNumber(
    Number(value),
    Math.max(...ticks.map((tick) => tick.value)),
  );
}
