/**
 * The colors of the terminal's log lines, by name. Each log category
 * takes a text color and a background color from here
 * (`log-line.ts`). The colors follow the page's theme: near-black
 * purple, Solana green, azure and light purple.
 *
 * @module
 */
import type { HexColor } from "./ansi.ts";

/** Near-black purple: the `staking` category's background. */
export const NIGHT_PURPLE: HexColor = "#12061F";

/** Mint green: the `staking` category's text. */
export const MINT_GREEN: HexColor = "#88E5A2";

/** Conduit charcoal: the `rpc` category's background. */
export const CONDUIT_CHARCOAL: HexColor = "#2B2B2B";

/** Azure: the `rpc` category's text. */
export const AZURE: HexColor = "#74BDF7";

/** Deep violet: the `tx` category's background. */
export const DEEP_VIOLET: HexColor = "#2E116A";

/** Pale lilac: the `tx` category's text. */
export const PALE_LILAC: HexColor = "#D8AFFE";

/** Deep teal: the `stats` category's background. */
export const DEEP_TEAL: HexColor = "#01403A";

/** Bright aqua: the `stats` category's text. */
export const BRIGHT_AQUA: HexColor = "#74FBEA";

/** Slate: the `http` category's background. */
export const SLATE: HexColor = "#263238";

/** Sun gold: the `http` category's text. */
export const SUN_GOLD: HexColor = "#FDDC74";
