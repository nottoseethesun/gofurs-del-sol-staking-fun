/**
 * Terminal colors, as ANSI escape sequences, for the logs.
 *
 * Colors are 24-bit: a terminal needs truecolor support to show them.
 * Each is written once, in a constant named for it (`colors.ts`). There
 * it is a hex color, `#RRGGBB`. Here it is turned into an escape.
 *
 * @module
 */

/** Ends every color and style, back to the terminal's own. */
export const RESET = "\x1b[0m";

/** A color, as `#RRGGBB`. */
export type HexColor = `#${string}`;

/** A text color on a background color. */
export interface ColorPair {
  readonly foreground: HexColor;
  readonly background: HexColor;
}

/**
 * Turns a hex color into the decimal triple an escape takes.
 *
 * @param hex - The color, as `#RRGGBB`.
 * @returns Its red, green and blue, as `R;G;B`.
 * @throws When it is not six hex digits after `#`.
 */
function rgb(hex: HexColor): string {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) {
    throw new Error(`not a #RRGGBB color: ${hex}`);
  }
  return [1, 3, 5]
    .map((start) => Number.parseInt(hex.slice(start, start + 2), 16))
    .join(";");
}

/**
 * The escape that sets a background color alone.
 *
 * @param background - The color.
 * @returns The escape.
 */
export function backgroundOf(background: HexColor): string {
  return `\x1b[48;2;${rgb(background)}m`;
}

/**
 * The escape that sets a text color and a background color.
 *
 * @param colors - The pair.
 * @returns The escape.
 */
export function styleOf(colors: ColorPair): string {
  return `\x1b[38;2;${rgb(colors.foreground)};48;2;${rgb(colors.background)}m`;
}
