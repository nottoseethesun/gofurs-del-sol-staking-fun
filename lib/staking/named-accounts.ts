/**
 * The accounts the app works with, each named for a person and said
 * in a sentence: what Settings → Contract Addresses lists.
 *
 * The pool's own accounts come from the pool, as the chain holds it,
 * and not from the configuration. So the list shows what the app
 * really uses.
 *
 * @module
 */
import type { PoolSnapshot } from "./pool-reader.ts";

/** An account the app works with, for Settings → Contract Addresses. */
export interface NamedAccount {
  /** What the account is. */
  readonly label: string;
  /** Its address. */
  readonly address: string;
  /** What it does, in a sentence. */
  readonly about: string;
}

/**
 * The accounts the app works with, named for a person.
 *
 * @param snapshot - The pool, at one moment.
 * @param burnAddresses - Owners whose holdings count as burned.
 * @returns The accounts.
 */
export function namedAccounts(
  snapshot: PoolSnapshot,
  burnAddresses: ReadonlyArray<string>,
): ReadonlyArray<NamedAccount> {
  const { shape, pool } = snapshot;
  const token = shape.token.symbol;
  const stakeToken = shape.stakeToken.symbol;
  return [
    {
      label: "Staking program",
      address: shape.program,
      about:
        "The on-chain program that holds the rules of staking. Every " +
        "transaction this app prepares calls it.",
    },
    {
      label: "Stake pool",
      address: shape.stakePool,
      about:
        `The program's account for ${token} staking: its settings and ` +
        "its running totals.",
    },
    {
      label: `${token} token`,
      address: shape.token.mint,
      about: "The token that is staked: its mint.",
    },
    {
      label: `${stakeToken} staking token`,
      address: shape.stakeToken.mint,
      about:
        "The token a staker receives for a stake, and returns to " +
        "unstake: its mint.",
    },
    {
      label: "Stake vault",
      address: shape.vault,
      about: `The pool's token account that holds every staked ${token}.`,
    },
    ...shape.rewards.map((reward, at) => ({
      label: `Reward vault ${at + 1} (${reward.token.symbol})`,
      address: reward.vault,
      about:
        `The pool's token account that pays rewards in ` +
        `${reward.token.symbol}. Whatever arrives here is shared among ` +
        "the stakers.",
    })),
    {
      label: "Pool authority",
      address: pool.authority,
      about:
        "The wallet that may change the pool's settings: add a reward " +
        "vault, switch deposits off, or allow early withdrawals.",
    },
    {
      label: "Pool creator",
      address: pool.creator,
      about: "The wallet that created the pool.",
    },
    ...burnAddresses.map((address) => ({
      label: "Burn address",
      address,
      about:
        `No one holds this address's key. ${token} sent to it is gone ` +
        "for good, so the app leaves it out of the circulating supply.",
    })),
  ];
}
