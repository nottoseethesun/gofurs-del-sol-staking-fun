/**
 * Tests of the symbols in front of a bar chart's names
 * (`app/staking/ui/chart-symbols.ts`): how much wider they make the axis
 * of the names, and where each one is drawn.
 *
 * A stand-in for the canvas measures each letter as half its font's size
 * wide, and a symbol as wide as its font's size. It notes what is drawn.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { Chart, Scale } from "chart.js";
import { nameSymbols } from "../app/staking/ui/chart-symbols.ts";
import { TICK_SIZE } from "../app/staking/ui/chart-theme.ts";
import { chartTheme } from "./helpers/timeline-theme.ts";

/** How large a symbol is, in pixels: half as large again as its name. */
const SYMBOL = 1.5 * TICK_SIZE;

/** The names along the axis, each with its symbol. */
const NAMES = [
  ["🦑", "Squid"],
  ["🔱", "Poseidon"],
  ["", "None"],
] as const;

/** Where the names end, in pixels. */
const END = 200;

/** What was drawn: the text, where it ends, and its middle. */
type Drawn = readonly [text: string, end: number, middle: number];

/**
 * Stands in for the canvas.
 *
 * @returns The stand-in, and what is drawn on it, in order.
 */
function canvas(): {
  readonly ctx: CanvasRenderingContext2D;
  readonly drawn: ReadonlyArray<Drawn>;
} {
  const drawn: Array<Drawn> = [];
  const ctx = {
    font: "",
    save: () => undefined,
    restore: () => undefined,
    measureText: (text: string) => {
      const size = Number.parseFloat(ctx.font);
      const wide = /^\p{L}/u.test(text) ? text.length * size * 0.5 : size;
      return { width: text === "" ? 0 : wide };
    },
    fillText: (text: string, end: number, middle: number) => {
      drawn.push([text, end, middle]);
    },
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, drawn };
}

/** The symbols of the names above. */
const SYMBOLS = nameSymbols(chartTheme(), (at) => NAMES[at]?.[0] ?? "");

describe("the symbols in front of a chart's names", () => {
  test("make the axis wider by the widest of them and a gap", () => {
    const names = {
      ctx: canvas().ctx,
      ticks: NAMES.map(() => ({})),
      width: 90,
    };
    SYMBOLS.makeRoom(names as unknown as Scale);
    assert.equal(names.width, 90 + SYMBOL + 5);
  });

  test("leave the axis as it is when no name has one", () => {
    const names = { ctx: canvas().ctx, ticks: [{}, {}], width: 90 };
    const { makeRoom } = nameSymbols(chartTheme(), () => "");
    makeRoom(names as unknown as Scale);
    assert.equal(names.width, 90);
  });

  test("are each drawn in front of its own name, on the middle of its line", () => {
    const { ctx, drawn } = canvas();
    const labels = NAMES.map(([, label], at) => ({
      label,
      font: { string: `${TICK_SIZE}px Test Sans` },
      options: { translation: [END, 40 * at] },
    }));
    const chart = { ctx, scales: { y: { getLabelItems: () => labels } } };
    const { beforeDatasetsDraw } = SYMBOLS.plugin;
    assert.ok(beforeDatasetsDraw);
    beforeDatasetsDraw.call(
      SYMBOLS.plugin,
      chart as unknown as Chart<"bar">,
      { cancelable: true },
      {},
    );
    const letter = 0.5 * TICK_SIZE;
    assert.deepEqual(drawn, [
      ["🦑", END - 5 * letter - 5, 0],
      ["🔱", END - 8 * letter - 5, 40],
      ["", END - 4 * letter - 5, 80],
    ]);
  });
});
