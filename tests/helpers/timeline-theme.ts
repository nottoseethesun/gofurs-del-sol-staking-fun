/**
 * Test helper: a made-up theme for the page's charts, for the tests
 * of the two timelines of stakes. Every color of the theme is its own
 * name, so that a test reads which color a mark took. The charts hand
 * a color on as the text it is, so a name does as well as a color
 * code.
 *
 * @module
 */
import type { ChartTheme } from "../../app/staking/ui/chart-theme.ts";

/** The colors of the line of today that the made-up theme has. */
export const TODAY_COLORS: ReadonlyArray<string> = [
  "today-1",
  "today-2",
  "today-3",
  "today-4",
];

/**
 * Makes a theme whose every color is its own name.
 *
 * @param today - The colors of the line of today, from the top down.
 * @returns The theme.
 */
export function chartTheme(
  today: ReadonlyArray<string> = TODAY_COLORS,
): ChartTheme {
  return {
    bar: "bar",
    barLit: "bar-lit",
    line: "line",
    grid: "grid",
    text: "text",
    ink: "ink",
    usd: "usd",
    dark: "dark",
    surface: "surface",
    heatNone: "heat-none",
    heatHoldings: "heat-holdings",
    heatHoldingsLow: "heat-holdings-low",
    heatPool: "heat-pool",
    heatPoolLow: "heat-pool-low",
    highlight: "highlight",
    timeline: {
      staked: {
        rest: "staked",
        lit: "staked-lit",
        planned: "staked-planned",
        plannedLit: "staked-planned-lit",
      },
      earned: {
        rest: "earned",
        lit: "earned-lit",
        planned: "earned-planned",
        plannedLit: "earned-planned-lit",
      },
      other: "other",
      today,
    },
    font: "sans-serif",
  };
}
