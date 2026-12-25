/**
 * A stake pool's switches. The pool's account holds them as one byte,
 * a bit for each. Only the pool's authority can set them.
 *
 * @module
 */

/** The bit of each switch. */
const BITS = {
  /** Stakes may be withdrawn before their lock-up ends. */
  escapeHatch: 1,
  /** The pool takes no new stakes. */
  depositsDisabled: 4,
  /** A new stake mints no staking tokens. */
  depositIgnoresStakeTokens: 8,
  /** A withdrawal burns no staking tokens. */
  withdrawIgnoresStakeTokens: 16,
} as const;

/** A stake pool's switches, each as a yes or a no. */
export interface PoolFlags {
  /** Stakes may be withdrawn before their lock-up ends. */
  readonly escapeHatch: boolean;
  /** The pool takes no new stakes. */
  readonly depositsDisabled: boolean;
  /** A new stake mints no staking tokens. */
  readonly depositIgnoresStakeTokens: boolean;
  /** A withdrawal burns no staking tokens. */
  readonly withdrawIgnoresStakeTokens: boolean;
}

/**
 * Reads a stake pool's switches from its byte.
 *
 * @param flags - The byte, from the pool's account.
 * @returns Each switch.
 */
export function poolFlags(flags: number): PoolFlags {
  return {
    escapeHatch: (flags & BITS.escapeHatch) !== 0,
    depositsDisabled: (flags & BITS.depositsDisabled) !== 0,
    depositIgnoresStakeTokens: (flags & BITS.depositIgnoresStakeTokens) !== 0,
    withdrawIgnoresStakeTokens: (flags & BITS.withdrawIgnoresStakeTokens) !== 0,
  };
}
