/**
 * Every open stake of the pool, as the Stats section's timeline needs
 * it: when it was made, when its lock-up ends, its tokens, and what it
 * may claim now.
 *
 * Only stakes that are open are here. A stake that was unstaked has no
 * account left on the chain, and reading every past transaction of the
 * pool would take an rpc endpoint many minutes. So the timeline shows
 * how today's stakes came to be, and when they unlock: it is not a
 * history of everything that was ever staked.
 *
 * Nothing is projected beyond what a stake may claim now. The program
 * pays only what someone sends to a reward vault, and nothing is
 * scheduled.
 *
 * @module
 */
import { usedRewardPools, type StakeReceipt } from "./layouts.ts";
import { claimableOf } from "./math.ts";
import type { PoolSnapshot } from "./pool-reader.ts";
import { rewardsNow } from "./views.ts";

/** Milliseconds in a second. */
const MS = 1000;

/** One open stake on the pool's timeline. */
export interface PoolSpanView {
  /** When the stake was made, in milliseconds since 1970. */
  readonly depositedAt: number;
  /** When its lock-up ends. */
  readonly unlocksAt: number;
  /** The tokens staked, in the token's smallest unit. */
  readonly amount: string;
  /** What it may claim now from each reward vault, in the pool's order. */
  readonly claimable: ReadonlyArray<string>;
}

/**
 * Lists the pool's open stakes for the timeline.
 *
 * @param snapshot - The pool, at the moment the receipts were read.
 * @param receipts - Every open stake's receipt.
 * @returns The stakes, oldest first.
 */
export function poolTimelineOf(
  snapshot: PoolSnapshot,
  receipts: ReadonlyArray<StakeReceipt>,
): ReadonlyArray<PoolSpanView> {
  const now = rewardsNow(snapshot);
  const used = usedRewardPools(snapshot.pool);
  return [...receipts]
    .sort((one, other) =>
      one.depositTimestamp === other.depositTimestamp
        ? 0
        : one.depositTimestamp < other.depositTimestamp
          ? -1
          : 1,
    )
    .map((receipt) => ({
      depositedAt: Number(receipt.depositTimestamp) * MS,
      unlocksAt: Number(receipt.depositTimestamp + receipt.lockupDuration) * MS,
      amount: receipt.depositAmount.toString(),
      claimable: used.map(({ index }, at) =>
        claimableOf(
          now[at] ?? 0n,
          receipt.claimedAmounts[index] ?? 0n,
          receipt.effectiveStake,
        ).toString(),
      ),
    }));
}
