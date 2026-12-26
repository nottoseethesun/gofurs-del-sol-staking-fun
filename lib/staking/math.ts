/**
 * The staking program's arithmetic, repeated here step for step: a
 * stake's weight, its effective stake, the staking tokens it mints, and
 * the rewards it may claim. Every figure the app shows before a
 * transaction comes from here, so it matches what the program then
 * does, down to the rounding.
 *
 * All of it is whole-number arithmetic, as the program's is: each
 * division drops its remainder.
 *
 * - A stake's weight runs in a straight line from the pool's base
 *   weight, at the shortest lock-up, to its top weight, at the longest.
 *   Weights are scaled by 10^9: 1,000,000,000 is a weight of 1.
 * - A stake's effective stake is its tokens times its weight. It is the
 *   stake's share of every reward: the pool divides each reward by the
 *   total of all effective stakes.
 * - The pool keeps, for each reward vault, the rewards one unit of
 *   effective stake has earned so far, scaled by 10^18. A receipt keeps
 *   that figure as it stood when the stake last claimed. The difference,
 *   times the effective stake, is what the stake may claim.
 *
 * @module
 */

/** The scale of a weight: this many is a weight of 1. */
export const SCALE = 1_000_000_000n;

/** The scale of rewards per effective stake: {@link SCALE} squared. */
export const SCALE_SQUARED = SCALE * SCALE;

/** The largest number an unsigned 64-bit field holds. */
export const U64_MAX = (1n << 64n) - 1n;

/** The four numbers that set a pool's weights. */
export interface WeightRule {
  /** The weight of the shortest lock-up, scaled by 10^9. */
  readonly baseWeight: bigint;
  /** The weight of the longest lock-up, scaled by 10^9. */
  readonly maxWeight: bigint;
  /** The shortest lock-up, in seconds. */
  readonly minDuration: bigint;
  /** The longest lock-up, in seconds. */
  readonly maxDuration: bigint;
}

/**
 * The lock-up the program records for a stake: the one asked for, or
 * the pool's longest when that is shorter.
 *
 * @param rule - The pool's weights and lock-ups.
 * @param duration - The lock-up asked for, in seconds.
 * @returns The lock-up recorded, in seconds.
 */
export function lockupRecorded(rule: WeightRule, duration: bigint): bigint {
  return duration < rule.maxDuration ? duration : rule.maxDuration;
}

/**
 * A stake's weight for its lock-up.
 *
 * @param rule - The pool's weights and lock-ups.
 * @param duration - The lock-up, in seconds.
 * @returns The weight, scaled by 10^9.
 * @throws {RangeError} When the lock-up is shorter than the pool's
 *   shortest, which the program refuses.
 */
export function stakeWeight(rule: WeightRule, duration: bigint): bigint {
  if (duration < rule.minDuration) {
    throw new RangeError("the lock-up is shorter than the pool's shortest");
  }
  const span = rule.maxDuration - rule.minDuration;
  if (span === 0n) {
    return rule.baseWeight;
  }
  const past = duration - rule.minDuration;
  const along = ((past < span ? past : span) * SCALE) / span;
  const weight =
    rule.baseWeight + (along * (rule.maxWeight - rule.baseWeight)) / SCALE;
  return weight > rule.baseWeight ? weight : rule.baseWeight;
}

/**
 * A stake's effective stake.
 *
 * @param amount - The tokens staked, in the token's smallest unit.
 * @param weight - The stake's weight, scaled by 10^9.
 * @returns The tokens times the weight.
 */
export function effectiveStakeOf(amount: bigint, weight: bigint): bigint {
  return amount * weight;
}

/**
 * How many decimal digits the program drops from a stake's staking
 * tokens, so that staking every token at the top weight still fits an
 * unsigned 64-bit number.
 *
 * @param maxWeight - The pool's top weight, scaled by 10^9.
 * @returns The digits dropped: 0 for a top weight of 1, 1 for 2.
 */
export function digitShift(maxWeight: bigint): number {
  let shift = 0;
  while ((maxWeight * U64_MAX) / SCALE / 10n ** BigInt(shift) > U64_MAX) {
    shift += 1;
  }
  return shift;
}

/**
 * The staking tokens a stake mints, and burns when it is withdrawn.
 *
 * @param effectiveStake - The stake's effective stake.
 * @param maxWeight - The pool's top weight, scaled by 10^9.
 * @returns The staking tokens, in their smallest unit.
 */
export function stakeTokensOf(
  effectiveStake: bigint,
  maxWeight: bigint,
): bigint {
  return effectiveStake / SCALE / 10n ** BigInt(digitShift(maxWeight));
}

/** What the pool has counted of one reward vault. */
export interface RewardCount {
  /** The rewards per effective stake so far, scaled by 10^18. */
  readonly rewardsPerEffectiveStake: bigint;
  /** The vault's balance when the pool last counted it. */
  readonly lastAmount: bigint;
}

/**
 * A reward vault's rewards per effective stake as the program would
 * count them now. The program counts a vault's new tokens only when a
 * transaction touches the pool. So the figure in the pool's account
 * lags the vault's balance until then.
 *
 * @param counted - What the pool's account holds for the vault.
 * @param vaultAmount - The vault's balance now.
 * @param totalWeightedStake - Every open stake's effective stake.
 * @returns The rewards per effective stake, scaled by 10^18.
 */
export function rewardsPerStakeNow(
  counted: RewardCount,
  vaultAmount: bigint,
  totalWeightedStake: bigint,
): bigint {
  if (totalWeightedStake === 0n || vaultAmount <= counted.lastAmount) {
    return counted.rewardsPerEffectiveStake;
  }
  return (
    counted.rewardsPerEffectiveStake +
    ((vaultAmount - counted.lastAmount) * SCALE_SQUARED) / totalWeightedStake
  );
}

/**
 * What a stake may claim from one reward vault.
 *
 * @param rewardsPerStake - The vault's rewards per effective stake now.
 * @param claimed - That figure as the stake's receipt holds it.
 * @param effectiveStake - The stake's effective stake.
 * @returns The reward, in the reward token's smallest unit.
 */
export function claimableOf(
  rewardsPerStake: bigint,
  claimed: bigint,
  effectiveStake: bigint,
): bigint {
  if (rewardsPerStake <= claimed) {
    return 0n;
  }
  return ((rewardsPerStake - claimed) * effectiveStake) / SCALE_SQUARED;
}

/**
 * A fraction as a plain number, for a chart or a share. Both parts are
 * scaled down together first, so that neither loses its leading digits.
 *
 * @param part - The share.
 * @param whole - What it is a share of.
 * @returns The part over the whole; 0 when the whole is 0.
 */
export function fractionOf(part: bigint, whole: bigint): number {
  if (whole <= 0n || part <= 0n) {
    return 0;
  }
  const PRECISION = 1_000_000_000_000n;
  return Number((part * PRECISION) / whole) / Number(PRECISION);
}
