/**
 * A Sea Creature size, as the page writes it: the size's symbol, and its
 * name after it.
 *
 * The server sends a size as one text, such as `🦈 Super Shark`. The page
 * writes the symbol larger than the words around it (`styles.css`). A
 * chart's axis is drawn, and there the symbol is drawn as much larger
 * (`chart-symbols.ts`).
 *
 * @module
 */
import { cloneTemplate, part } from "../../../lib/ui/template.ts";

/** A size, in its parts. */
export interface SizeParts {
  /** Its symbol; nothing for a text without one. */
  readonly symbol: string;
  /** Its name, or a text without a symbol as it is. */
  readonly name: string;
}

/** The symbol of a size: its first word, when no letter or digit is in it. */
const SYMBOL = /^[^\p{L}\p{N}\s]+(?=\s)/u;

/**
 * Tells a size's symbol from its name.
 *
 * @param size - The size, as the server names it.
 * @returns The two parts.
 */
export function sizeParts(size: string): SizeParts {
  const symbol = SYMBOL.exec(size)?.[0] ?? "";
  return { symbol, name: size.slice(symbol.length).trimStart() };
}

/**
 * Writes a size.
 *
 * @param size - The size, as the server names it, or the sign of a
 *   missing value.
 * @returns The symbol and the name, not yet in the page; a text without a
 *   symbol as it is.
 */
export function sizeMark(size: string): Element | string {
  const { symbol, name } = sizeParts(size);
  if (symbol === "") {
    return name;
  }
  const root = cloneTemplate("gofurs-size-template", HTMLSpanElement);
  part(root, "symbol", HTMLSpanElement).textContent = symbol;
  part(root, "name", HTMLSpanElement).textContent = name;
  return root;
}
