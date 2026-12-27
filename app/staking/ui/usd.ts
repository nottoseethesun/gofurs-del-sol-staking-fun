/**
 * What an amount of a token is worth in US dollars, as the page
 * writes it.
 *
 * The server reads each token's price from a price service
 * (`lib/prices/`), and sends the prices with every overview. A value
 * is the amount times the price: an estimate, and not what a sale
 * would bring. A token with no price has no value, which the page
 * writes as `---`.
 *
 * @module
 */
import type {
  PoolView,
  PriceView,
  TokenView,
} from "../../../lib/staking/view-types.ts";
import { DOT, MISSING, bothTimes } from "./format.ts";

/** The smallest value written in full: a cent. */
const CENT = 0.01;

/** A token and an amount of it. */
export interface Holding {
  /** The amount, in the token's smallest unit. */
  readonly amount: string | bigint;
  /** The token. */
  readonly token: TokenView;
}

/** The prices of the latest read, by each token's mint. */
export type Prices = Readonly<Record<string, PriceView>>;

/**
 * An amount of a token as a number of whole tokens. A very large
 * amount loses its last digits, which a dollar value never shows.
 *
 * @param amount - The amount, in the token's smallest unit.
 * @param decimals - The token's decimal places.
 * @returns The whole tokens.
 */
export function wholeTokens(amount: string | bigint, decimals: number): number {
  return Number(BigInt(amount)) / 10 ** decimals;
}

/**
 * Writes a value in US dollars.
 *
 * @param usd - The value; `null` when there is none.
 * @returns Such as `$1,234.56`, `<$0.01` or `---`.
 */
export function usdText(usd: number | null): string {
  if (usd === null || !Number.isFinite(usd)) {
    return MISSING;
  }
  if (usd > 0 && usd < CENT) {
    return "<$0.01";
  }
  return usd.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2,
  });
}

/**
 * Writes one whole token's price. A price under a dollar keeps four
 * digits that count, since a token may be worth a small part of a
 * cent.
 *
 * @param usd - The price of one whole token.
 * @returns Such as `$182.40` or `$0.00001234`.
 */
export function priceText(usd: number): string {
  if (!Number.isFinite(usd)) {
    return MISSING;
  }
  return usd >= 1
    ? usdText(usd)
    : usd.toLocaleString("en-US", {
        style: "currency",
        currency: "USD",
        maximumSignificantDigits: 4,
      });
}

/**
 * What holdings are worth together.
 *
 * @param holdings - The holdings.
 * @param prices - The prices.
 * @returns The value in US dollars; `null` when a held token has no
 *   price, since a sum that leaves one out would mislead.
 */
export function worthOf(
  holdings: ReadonlyArray<Holding>,
  prices: Prices,
): number | null {
  let sum = 0;
  for (const holding of holdings) {
    if (BigInt(holding.amount) === 0n) {
      continue;
    }
    const price = prices[holding.token.mint];
    if (price === undefined) {
      return null;
    }
    sum += wholeTokens(holding.amount, holding.token.decimals) * price.usd;
  }
  return sum;
}

/**
 * Writes what holdings are worth together, as an estimate.
 *
 * @param holdings - The holdings.
 * @param prices - The prices.
 * @returns Such as `≈ $1,234.56`, or `---` when a price is missing.
 */
export function worthText(
  holdings: ReadonlyArray<Holding>,
  prices: Prices,
): string {
  const worth = worthOf(holdings, prices);
  return worth === null ? MISSING : `≈ ${usdText(worth)}`;
}

/**
 * Lists the tokens of a pool that amounts are held in: the staked token
 * and each reward token, each of them once.
 *
 * @param pool - The pool.
 * @returns The tokens, the staked one first.
 */
export function pricedTokens(pool: PoolView): Array<TokenView> {
  const all = [pool.token, ...pool.rewards.map((reward) => reward.token)];
  return all.filter(
    (token, at) => all.findIndex((other) => other.mint === token.mint) === at,
  );
}

/**
 * Tells whether two reads of the prices give every token one value.
 *
 * @param one - The prices of a read.
 * @param other - Those of another.
 * @returns `true` when each token has the same price in both, or none
 *   in either, whenever each was read.
 */
export function samePrices(one: Prices, other: Prices): boolean {
  const mints = new Set([...Object.keys(one), ...Object.keys(other)]);
  return [...mints].every((mint) => one[mint]?.usd === other[mint]?.usd);
}

/**
 * Writes the prices the values are worked out from.
 *
 * @param tokens - The tokens to name, in order.
 * @param prices - The prices.
 * @returns Such as `1 GOFURS ≈ $0.00001234 (GeckoTerminal) · prices from …`,
 *   or a sentence saying that no price has been read yet.
 */
export function pricesText(
  tokens: ReadonlyArray<TokenView>,
  prices: Prices,
): string {
  const lines: Array<string> = [];
  let oldest: number | null = null;
  for (const token of tokens) {
    const price = prices[token.mint];
    if (price === undefined) {
      lines.push(`no price for ${token.symbol}`);
      continue;
    }
    lines.push(`1 ${token.symbol} ≈ ${priceText(price.usd)} (${price.source})`);
    oldest = oldest === null ? price.at : Math.min(oldest, price.at);
  }
  if (oldest === null) {
    return (
      "No price has been read yet, so no value in US dollars is shown. " +
      "Staking works the same without it."
    );
  }
  return [...lines, `prices from ${bothTimes(oldest)}`].join(DOT);
}
