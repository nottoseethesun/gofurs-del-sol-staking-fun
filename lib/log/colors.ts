/**
 * The colors of the log lines, by name: those of the terminal, then
 * those of the page's own log, in the browser's console. `log-line.ts`
 * and `lib/ui/page-log.ts` say which category of line takes which. They
 * are the colors of LP Ranger's two logs, so the two apps read alike.
 *
 * @module
 */
import type { HexColor } from "./ansi.ts";

/** Azure blue: the app's own lines, and its launcher's. */
export const AZURE_BLUE: HexColor = "#00BFFF";

/** Light purple: the `rpc` category, and the text of a success. */
export const LIGHT_PURPLE: HexColor = "#C8A0FF";

/** Deep azure: the background of a success. */
export const DEEP_AZURE: HexColor = "#003C78";

/** Dollar Bill Green: the `tx` category's background. */
export const DOLLAR_BILL_GREEN: HexColor = "#85BB65";

/** Light brown: the `history` category. */
export const LIGHT_BROWN: HexColor = "#A07850";

/** Lawn green: the `prices` category. */
export const LAWN_GREEN: HexColor = "#7CFC00";

/** Dirty White: the `updates` category. */
export const DIRTY_WHITE: HexColor = "#E8E4C9";

/** Dark white: the `stats` category. */
export const DARK_WHITE: HexColor = "#E1D9D1";

/** Light gray: the `wallet` category's text, and the page's `page`. */
export const LIGHT_GRAY: HexColor = "#D3D3D3";

/** Dark forest green: the `wallet` category's background. */
export const DARK_FOREST_GREEN: HexColor = "#0F460F";

/** White: the `http` category's background. */
export const WHITE: HexColor = "#FFFFFF";

/**
 * Black: the text on Dollar Bill Green, and on Road Sign Yellow; the
 * background of the page's `page` lines.
 */
export const BLACK: HexColor = "#000000";

/** Road Sign Yellow: the background of a warning's mark. */
export const ROAD_SIGN_YELLOW: HexColor = "#FFCC00";

/** Yellow: the text of an error's mark. */
export const YELLOW: HexColor = "#FFFF00";

/** Dull red: the background of an error's mark. */
export const DULL_RED: HexColor = "#8B0000";

/** Pale sky blue: the text of the page's `overview` lines. */
export const PALE_SKY_BLUE: HexColor = "#77DDFF";

/** Midnight blue: the background of the page's `overview` lines. */
export const MIDNIGHT_BLUE: HexColor = "#111122";

/** Lime: the text of the page's `tx` lines. */
export const LIME: HexColor = "#00FF00";

/** Ink blue: the background of the page's `tx` lines. */
export const INK_BLUE: HexColor = "#001122";

/** Aqua: the text of the page's `wallet` lines. */
export const AQUA: HexColor = "#00FFFF";

/** Deep navy: the background of the page's `wallet` lines. */
export const DEEP_NAVY: HexColor = "#001133";

/** Cerulean: the page's `history` lines. */
export const CERULEAN: HexColor = "#00CCFF";

/** Pale lime: the page's `stored` lines. */
export const PALE_LIME: HexColor = "#CCFF88";

/** Amber: the text of the page's `stats` lines. */
export const AMBER: HexColor = "#FFAA00";

/** Dark brown: the background of the page's `stats` lines. */
export const DARK_BROWN: HexColor = "#331100";

/** Lavender: the lines of the page's settings, dates and prices. */
export const LAVENDER: HexColor = "#CC88FF";
