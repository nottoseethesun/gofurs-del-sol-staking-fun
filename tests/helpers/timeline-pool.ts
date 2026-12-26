/**
 * Test helper: the made-up open stakes of a pool, for the tests of the
 * pool's timeline (`app/staking/ui/pool-timeline.ts`).
 *
 * Three stakes are open at the chain's clock, 2026-12-25 12:00 UTC:
 *
 * - the first, of 2 tokens, was made on 2026-10-15 and its lock-up
 *   ended on 2026-11-14;
 * - the second, of 3 tokens, was made on 2026-11-20 at 06:00 and is
 *   locked until 2027-01-19 at 06:00;
 * - the third, of 5 tokens, was made on 2026-12-10 and is locked until
 *   2027-02-08.
 *
 * Nothing is built when this module loads: each test asks for what it
 * needs.
 *
 * @module
 */
import { shownOf, type Shown } from "../../app/staking/ui/pool-timeline.ts";
import type { Prices } from "../../app/staking/ui/usd.ts";
import type { PoolSpanView } from "../../lib/staking/pool-timeline.ts";
import type { PoolView, TokenView } from "../../lib/staking/view-types.ts";
import {
  gofurs,
  marksOf,
  poolOf,
  pricesToday,
  sol,
} from "./timeline-stakes.ts";

/** The chain's clock of the made-up pool: 2026-12-25 12:00 UTC. */
export const POOL_NOW = Date.UTC(2026, 11, 25, 12);

/** When the first stake was made: 2026-10-15 00:00 UTC. */
export const FIRST_MADE = Date.UTC(2026, 9, 15);

/** When the second stake was made: 2026-11-20 06:00 UTC. */
export const SECOND_MADE = Date.UTC(2026, 10, 20, 6);

/** When the third stake was made: 2026-12-10 00:00 UTC. */
export const THIRD_MADE = Date.UTC(2026, 11, 10);

/** When the second stake's lock-up ends: 2027-01-19 06:00 UTC. */
export const SECOND_UNLOCKS = Date.UTC(2027, 0, 19, 6);

/** When the third stake's lock-up ends: 2027-02-08 00:00 UTC. */
export const THIRD_UNLOCKS = Date.UTC(2027, 1, 8);

/**
 * Makes the pool as it stands at a moment.
 *
 * @param rewards - The token each of its reward vaults pays, in the
 *   pool's order: the staked token and then SOL when omitted.
 * @param now - The chain's clock, in milliseconds since 1970.
 * @returns The pool.
 */
export function poolAt(
  rewards: ReadonlyArray<TokenView> = [gofurs(), sol()],
  now: number = POOL_NOW,
): PoolView {
  return { ...poolOf(rewards), chainTime: now };
}

/**
 * Makes the first stake: 2 tokens, its lock-up over. It may claim 0.5
 * of the first reward token and 0.001 SOL.
 *
 * @returns The stake.
 */
export function firstSpan(): PoolSpanView {
  return {
    depositedAt: FIRST_MADE,
    unlocksAt: Date.UTC(2026, 10, 14),
    amount: "2000000",
    claimable: ["500000", "1000000"],
  };
}

/**
 * Makes the second stake: 3 tokens, still locked. It may claim 0.25 of
 * the first reward token and 0.002 SOL.
 *
 * @returns The stake.
 */
export function secondSpan(): PoolSpanView {
  return {
    depositedAt: SECOND_MADE,
    unlocksAt: SECOND_UNLOCKS,
    amount: "3000000",
    claimable: ["250000", "2000000"],
  };
}

/**
 * Makes the third stake: 5 tokens, still locked, with nothing to
 * claim.
 *
 * @returns The stake.
 */
export function thirdSpan(): PoolSpanView {
  return {
    depositedAt: THIRD_MADE,
    unlocksAt: THIRD_UNLOCKS,
    amount: "5000000",
    claimable: ["0", "0"],
  };
}

/**
 * Lists the three open stakes, the oldest first.
 *
 * @returns The stakes.
 */
export function openSpans(): Array<PoolSpanView> {
  return [firstSpan(), secondSpan(), thirdSpan()];
}

/**
 * Works out what the pool's timeline shows, with the page's own writer
 * of amounts.
 *
 * @param spans - The pool's open stakes: the three of
 *   {@link openSpans} when omitted.
 * @param pool - The pool: that of {@link poolAt} when omitted.
 * @param prices - The prices: those of {@link pricesToday} when
 *   omitted.
 * @returns What the chart shows.
 */
export function shownFor(
  spans: ReadonlyArray<PoolSpanView> = openSpans(),
  pool: PoolView = poolAt(),
  prices: Prices = pricesToday(),
): Shown {
  return shownOf(spans, pool, marksOf(pool), prices);
}
