/**
 * Terminal colors, as ANSI escape sequences, for the logs.
 *
 * Colors are 24-bit: a terminal needs truecolor support to show them.
 * Each is written once, in a constant named for it (`colors.ts`). There
 * it is a hex color, `#RRGGBB`. Here it is turned into an escape. One
 * color has no hex of its own: a terminal's magenta is whatever its
 * theme says.
 *
 * @module
 */

/** Ends every color and style, back to the terminal's own. */
export const RESET = "\x1b[0m";

/** A color, as `#RRGGBB`. */
export type HexColor = `#${string}`;

/** A color the terminal's theme decides, by its name. */
export type ThemeColor = "magenta";

/** How a piece of text is shown. */
export interface TextStyle {
  /** The text's own color. */
  readonly foreground: HexColor | ThemeColor;
  /** The color behind it; the terminal's own when omitted. */
  readonly background?: HexColor;
  /** Whether it is bold; not when omitted. */
  readonly bold?: boolean;
}

/** The code that turns bold type on. */
const BOLD = "1";

/** Each theme color's code, as a text color. */
const THEME_CODES: Readonly<Record<ThemeColor, string>> = { magenta: "35" };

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
 * The escape that starts a style.
 *
 * @param style - The style.
 * @returns The escape. {@link RESET} ends it.
 */
export function styleOf(style: TextStyle): string {
  const { foreground, background, bold = false } = style;
  const codes = [
    ...(bold ? [BOLD] : []),
    foreground === "magenta"
      ? THEME_CODES[foreground]
      : `38;2;${rgb(foreground)}`,
    ...(background === undefined ? [] : [`48;2;${rgb(background)}`]),
  ];
  return `\x1b[${codes.join(";")}m`;
}
