/**
 * The rewards the two timelines of stakes draw: which of the pool's
 * reward vaults is drawn where, and how the amounts are written.
 *
 * A pool may pay rewards in several tokens. What is paid in the staked
 * token is drawn on the timelines' bars, as their top part. The first
 * other reward token, SOL in the Gofurs del Sol pool, has an axis of
 * its own on the right of each chart. Any further reward token is not
 * drawn: the detail of a stake lists every one.
 *
 * Nothing here touches the page.
 *
 * @module
 */
import { formatAmount } from "../../../lib/format-amount.ts";
import type { PoolView, TokenView } from "../../../lib/staking/view-types.ts";
import type { TokenMarks } from "./marks.ts";

/** Which of the pool's reward vaults a timeline draws, and where. */
export interface RewardPlaces {
  /**
   * The place, among the pool's reward vaults, of the one that pays
   * the staked token; `null` when none does.
   */
  readonly same: number | null;
  /**
   * The place of the first vault that pays another token; `null` when
   * none does.
   */
  readonly other: number | null;
  /** The token that vault pays; `null` when there is no such vault. */
  readonly otherToken: TokenView | null;
}

/**
 * Writes the amounts a timeline shows, as plain text: to a few
 * decimal places, and a small amount to its first digits, so that an
 * amount that is not nothing is never written as nothing.
 */
export interface AmountWords {
  /**
   * Writes an amount of the staked token, such as `$gofurs 1,234.56`,
   * or `$gofurs 0.0041` for a small one.
   */
  readonly staked: (amount: bigint) => string;
  /**
   * Writes an amount of the other reward token, such as `0.0274 SOL`.
   * It writes nothing when the pool has no such token.
   */
  readonly other: (amount: bigint) => string;
  /**
   * Writes the number alone of an amount of the staked token, for a
   * column whose heading names the token.
   */
  readonly stakedNumber: (amount: bigint) => string;
  /** Writes the number alone of an amount of the other reward token. */
  readonly otherNumber: (amount: bigint) => string;
}

/** The most decimal places a chart writes of the staked token. */
const STAKED_PLACES = 2;

/** The most decimal places a chart writes of another reward token. */
const OTHER_PLACES = 6;

/**
 * How many of its digits an amount keeps when the usual decimal places
 * would cut all of them away.
 */
const SMALL_DIGITS = 2;

/**
 * Finds which reward vault is drawn where.
 *
 * @param pool - The pool.
 * @returns The place of the vault that pays the staked token, and of
 *   the first that pays another.
 */
export function rewardPlaces(pool: PoolView): RewardPlaces {
  const same = pool.rewards.findIndex(
    (reward) => reward.token.mint === pool.token.mint,
  );
  const other = pool.rewards.findIndex(
    (reward) => reward.token.mint !== pool.token.mint,
  );
  return {
    same: same < 0 ? null : same,
    other: other < 0 ? null : other,
    otherToken: pool.rewards[other]?.token ?? null,
  };
}

/**
 * Tells how many decimal places an amount is written to: the most a
 * chart writes of its token. An amount that is not nothing is never
 * written as nothing: one too small for those places is written to its
 * first digits instead, so `0.004123` is `0.0041`. Digits past the
 * places are dropped, never rounded up (`formatAmount`).
 *
 * @param amount - The amount, in the token's smallest unit; it is not
 *   negative.
 * @param decimals - How many decimal places the smallest unit is.
 * @param most - The most decimal places a chart writes of the token.
 * @returns The places.
 */
function placesOf(amount: bigint, decimals: number, most: number): number {
  const usual = Math.min(decimals, most);
  const digits = amount.toString().length;
  /*- An amount of more digits than the usual places cut away keeps a
      digit, and so does nothing: it is written as the rest are. */
  if (amount === 0n || digits > decimals - usual) {
    return usual;
  }
  return Math.min(decimals, decimals - digits + SMALL_DIGITS);
}

/**
 * Builds what writes a timeline's amounts.
 *
 * @param marks - Writes amounts of tokens.
 * @param pool - The pool: it names the staked token.
 * @param places - Which reward vault is drawn where.
 * @returns The writers.
 */
export function amountWords(
  marks: TokenMarks,
  pool: PoolView,
  places: RewardPlaces,
): AmountWords {
  const { token } = pool;
  const { otherToken } = places;
  const stakedPlaces = (amount: bigint): number =>
    placesOf(amount, token.decimals, STAKED_PLACES);
  const ofOther = (
    amount: bigint,
    write: (token: TokenView, places: number) => string,
  ): string =>
    otherToken === null
      ? ""
      : write(otherToken, placesOf(amount, otherToken.decimals, OTHER_PLACES));
  return {
    staked: (amount) =>
      marks.text({ amount, token, places: stakedPlaces(amount) }),
    other: (amount) =>
      ofOther(amount, (paid, digits) =>
        marks.text({ amount, token: paid, places: digits }),
      ),
    stakedNumber: (amount) =>
      formatAmount(amount, token.decimals, stakedPlaces(amount)),
    otherNumber: (amount) =>
      ofOther(amount, (paid, digits) =>
        formatAmount(amount, paid.decimals, digits),
      ),
  };
}
