/**
 * The symbols in front of a bar chart's names, such as the 🦈 of a Sea
 * Creature size.
 *
 * A symbol is larger than the name after it, as everywhere in the app
 * (`size-mark.ts`), and Chart.js writes a name in one size. So a name
 * along the axis is written without its symbol. This makes room for the
 * symbols in front of the names, and draws them there.
 *
 * It is for a chart whose bars lie on their side, with their names at the
 * left.
 *
 * @module
 */
import type { Plugin, Scale } from "chart.js";
import { TICK_SIZE, type ChartTheme } from "./chart-theme.ts";

/** What a chart with symbols is built with. */
export interface NameSymbols {
  /** Makes the axis of the names wider, by the room the symbols take. */
  readonly makeRoom: (names: Scale) => void;
  /** Draws the symbols. */
  readonly plugin: Plugin<"bar">;
}

/** How large a symbol is, in pixels: `styles.css` has the same ratio. */
const SYMBOL_SIZE = 1.5 * TICK_SIZE;

/** The gap between a symbol and its name, in pixels. */
const GAP = 5;

/**
 * Draws a symbol in front of each name of a chart's bars.
 *
 * @param theme - The charts' colors and font.
 * @param symbolAt - Finds a bar's symbol by its place; nothing for a bar
 *   that has none.
 * @returns What the chart is built with.
 */
export function nameSymbols(
  theme: ChartTheme,
  symbolAt: (at: number) => string,
): NameSymbols {
  const font = `${SYMBOL_SIZE}px ${theme.font}`;
  return {
    makeRoom: (names) => {
      const { ctx } = names;
      ctx.save();
      ctx.font = font;
      const widest = names.ticks.reduce(
        (most, _, at) => Math.max(most, ctx.measureText(symbolAt(at)).width),
        0,
      );
      ctx.restore();
      names.width += widest > 0 ? widest + GAP : 0;
    },
    plugin: {
      id: "gofursNameSymbols",
      /*- By now the names are drawn, and no tooltip is. */
      beforeDatasetsDraw: (chart) => {
        const { ctx } = chart;
        ctx.save();
        ctx.textAlign = "right";
        ctx.textBaseline = "middle";
        for (const [at, name] of (
          chart.scales["y"]?.getLabelItems() ?? []
        ).entries()) {
          const [end = 0, middle = 0] = name.options.translation ?? [];
          ctx.font = name.font.string;
          const { width } = ctx.measureText(`${name.label}`);
          ctx.font = font;
          ctx.fillText(symbolAt(at), end - width - GAP, middle);
        }
        ctx.restore();
      },
    },
  };
}
