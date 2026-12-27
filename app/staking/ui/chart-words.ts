/**
 * The words the charts of the Stats section share: an amount of the
 * staked token, a count of stakes, a holder's name, a holder's place on
 * the block explorer, and what stands in place of an empty chart.
 *
 * The server sends each amount as digits, in the token's smallest
 * unit. A chart writes it as the rest of the page does, with the
 * token's mark (`marks.ts`), and draws it as a number of whole tokens.
 * That number only sets the length of a bar, so the digits it loses to
 * rounding are never shown.
 *
 * @module
 */
import { formatAmount } from "../../../lib/format-amount.ts";
import type { TokenView } from "../../../lib/staking/view-types.ts";
import type { LinkCell } from "./chart-figure.ts";
import type { ClientInfo } from "./client-info.ts";
import { countText, elide } from "./format.ts";
import { addressPage } from "./links.ts";
import type { TokenMarks } from "./marks.ts";

/** What a chart or a list of the pool's stakes says when it has none. */
export const NO_OPEN_STAKES = "No stakes are open.";

/** The most decimal places the charts write of an amount. */
const PLACES = 2;

/** What the charts write about the staked token and its holders. */
export interface Words {
  /**
   * Writes an amount of the staked token.
   *
   * @param tokens - The amount, in the token's smallest unit.
   * @returns Such as `$gofurs 1,234.5`.
   */
  readonly amount: (tokens: string) => string;
  /**
   * Writes an amount's number alone, for a column whose heading names
   * the staked token.
   *
   * @param tokens - The amount, in the token's smallest unit.
   * @returns Such as `1,234.5`.
   */
  readonly number: (tokens: string) => string;
  /**
   * Turns an amount into a number of whole tokens, for drawing.
   *
   * @param tokens - The amount, in the token's smallest unit.
   * @returns The number of tokens, as near as a number holds it.
   */
  readonly size: (tokens: string) => number;
  /**
   * Finds a wallet's page on the block explorer.
   *
   * @param owner - The wallet.
   * @returns The page's address.
   */
  readonly page: (owner: string) => string;
  /**
   * Builds a table's link to a wallet on the block explorer.
   *
   * @param owner - The wallet.
   * @param label - The name of a well-known account; `null` for any
   *   other.
   * @returns The link: the shortened address, with the name to stand
   *   before it, if any.
   */
  readonly link: (owner: string, label: string | null) => LinkCell;
}

/**
 * Builds the charts' words for one token.
 *
 * @param info - What the server told the page when it opened.
 * @param marks - Writes amounts of tokens.
 * @param token - The staked token.
 * @returns The words.
 */
export function wordsFor(
  info: ClientInfo,
  marks: TokenMarks,
  token: TokenView,
): Words {
  const whole = 10 ** token.decimals;
  const page = (owner: string): string => addressPage(info, owner);
  return {
    amount: (tokens) => marks.text({ amount: tokens, token, places: PLACES }),
    number: (tokens) => formatAmount(BigInt(tokens), token.decimals, PLACES),
    size: (tokens) => Number(BigInt(tokens)) / whole,
    page,
    link: (owner, label) => ({
      lead: label ?? "",
      text: elide(owner),
      href: page(owner),
      title: owner,
    }),
  };
}

/**
 * Names a holder.
 *
 * @param owner - The holder's wallet.
 * @param label - The name of a well-known account; `null` for any
 *   other.
 * @returns The name, or the shortened address.
 */
export function holderName(owner: string, label: string | null): string {
  return label ?? elide(owner);
}

/**
 * Writes a count of stakes.
 *
 * @param count - How many stakes.
 * @returns Such as `1 stake` or `1,204 stakes`.
 */
export function stakesText(count: number): string {
  return count === 1 ? "1 stake" : `${countText(count)} stakes`;
}

/**
 * Shortens a name that is too long to stand along an axis. The whole
 * name stays in the chart's tooltip and in its table.
 *
 * @param text - The name.
 * @param most - The most characters to keep.
 * @returns The name, cut off with `…` when it was longer.
 */
export function shorten(text: string, most: number): string {
  const letters = Array.from(text);
  return letters.length <= most
    ? text
    : `${letters.slice(0, Math.max(1, most - 1)).join("")}…`;
}
