/**
 * What the two charts of stakes say in US dollars: the timeline of a
 * wallet's stakes, and that of the pool's open stakes.
 *
 * Every value is an amount of tokens times today's price: the newest
 * price the app has read of the token (`usd.ts`). That is so for a
 * stake of the past, for one that is open, and for the days still to
 * come. The app reads no price of a past day, and guesses none for a
 * day ahead. So the value of a past stake is not what it was worth
 * then, and wherever values stand, words beside them say which prices
 * they use.
 *
 * Nothing here touches the page.
 *
 * @module
 */
import type { PoolView } from "../../../lib/staking/view-types.ts";
import { MISSING } from "./format.ts";
import type { RewardPlaces } from "./timeline-rewards.ts";
import {
  pricedTokens,
  pricesText,
  worthText,
  type Holding,
  type Prices,
} from "./usd.ts";

/** What stands over the values of a tooltip. */
export const WORTH_LEAD = "At today's prices, in $usd:";

/** What the note under a chart's title says of the values. */
export const WORTH_NOTE =
  "Values in US dollars use today's prices, for past, present and " +
  "future days alike.";

/** What the caption of a chart's table says of the values. */
export const WORTH_CAPTION = "Values in US dollars are at today's prices";

/** The amounts a chart gives together, for their values. */
export interface Valued {
  /** The tokens staked. */
  readonly staked: Holding;
  /**
   * What they earned, a part for each reward token the chart draws;
   * `null` when that is not known.
   */
  readonly earned: ReadonlyArray<Holding> | null;
  /** What the earnings are called, such as `Earned`. */
  readonly verb: string;
}

/**
 * Lists what stakes earned in the reward tokens a chart draws.
 *
 * @param pool - The pool: it names the staked token.
 * @param places - Which reward vault is drawn where.
 * @param same - What they earned in the staked token; `null` when it
 *   is not known.
 * @param other - What they earned in the other reward token; `null`
 *   likewise.
 * @returns A part for each of the two tokens the pool pays; `null` when
 *   one of them is not known.
 */
export function drawnRewards(
  pool: PoolView,
  places: RewardPlaces,
  same: bigint | null,
  other: bigint | null,
): Array<Holding> | null {
  const parts = [
    ...(places.same === null ? [] : [{ amount: same, token: pool.token }]),
    ...(places.otherToken === null
      ? []
      : [{ amount: other, token: places.otherToken }]),
  ];
  const known = parts.flatMap(({ amount, token }) =>
    amount === null ? [] : [{ amount, token }],
  );
  return known.length === parts.length ? known : null;
}

/**
 * Writes what the earnings are worth in all.
 *
 * @param valued - The amounts.
 * @param prices - Today's prices.
 * @returns The value; `---` when the earnings are not known, and when a
 *   price is missing.
 */
export function earnedWorth(
  { earned }: Pick<Valued, "earned">,
  prices: Prices,
): string {
  return earned === null ? MISSING : worthText(earned, prices);
}

/**
 * Writes the lines of a tooltip that hold values in US dollars.
 *
 * @param valued - The amounts.
 * @param prices - Today's prices.
 * @returns What the values use, the value of the tokens staked, and
 *   the value of what they earned in all; without the last for a pool
 *   that pays no reward. A value that is not known, or whose price is
 *   missing, is `---`.
 */
export function worthLines(valued: Valued, prices: Prices): Array<string> {
  const { staked, earned, verb } = valued;
  return [
    WORTH_LEAD,
    `Staked ${worthText([staked], prices)}`,
    ...(earned?.length === 0 ? [] : [`${verb} ${earnedWorth(valued, prices)}`]),
  ];
}

/**
 * Says which prices the values of one stake use.
 *
 * @param pool - The pool: it names the staked token and the reward
 *   tokens.
 * @param prices - Today's prices.
 * @returns The sentence, with each price and when it was read; or that
 *   no price has been read yet.
 */
export function pricesUsed(pool: PoolView, prices: Prices): string {
  const tokens = pricedTokens(pool);
  const read = pricesText(tokens, prices);
  return tokens.some((token) => prices[token.mint] !== undefined)
    ? `Values in US dollars use today's prices, whatever the stake's ` +
        `dates: ${read}.`
    : read;
}
