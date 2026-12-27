/**
 * The row of an endpoint in a list that a person ranks: its name, how it
 * stands, its rank, and what moves it.
 *
 * Network Connection and History Providers both draw their rows with it.
 * History Providers adds to each what else it has.
 *
 * @module
 */
import { cloneTemplate, part } from "../../../lib/ui/template.ts";
import { showDot, type DotWords } from "./endpoint-words.ts";

/** An endpoint's row. */
export interface EndpointRow {
  /** The row, for the list. */
  readonly item: HTMLLIElement;
  /** Says how the endpoint stands, and in its tag which choice it is. */
  readonly say: (words: DotWords, tag: string) => void;
}

/**
 * Builds the row of an endpoint.
 *
 * @param name - The endpoint's name. The two buttons that move the row
 *   say it too, so that a screen reader tells which row each one moves.
 * @returns The row. How its endpoint stands is not said yet.
 */
export function createEndpointRow(name: string): EndpointRow {
  const item = cloneTemplate("gofurs-endpoint-template", HTMLLIElement);
  const dot = part(item, "dot", HTMLSpanElement);
  const state = part(item, "state", HTMLParagraphElement);
  const choice = part(item, "tag", HTMLSpanElement);
  part(item, "name", HTMLSpanElement).textContent = name;
  for (const way of ["up", "down"]) {
    const button = part(item, way, HTMLButtonElement);
    button.title = `Move ${name} ${way === "up" ? "Up" : "Down"}`;
    button.setAttribute("aria-label", button.title);
  }
  return {
    item,
    say: (words, tag) => {
      showDot(dot, words);
      state.textContent = words.says;
      choice.textContent = tag;
    },
  };
}

/**
 * Names the endpoints whose rows are given.
 *
 * @param rows - Each endpoint's row, by its name.
 * @param items - The rows' elements, in the order they stand in.
 * @returns The names, in that order.
 */
export function namesOf(
  rows: ReadonlyMap<string, { readonly item: Element }>,
  items: ReadonlyArray<Element>,
): ReadonlyArray<string> {
  const names = new Map([...rows].map(([name, { item }]) => [item, name]));
  return items.flatMap((item) => names.get(item) ?? []);
}
