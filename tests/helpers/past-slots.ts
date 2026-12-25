/**
 * Test helper: past transactions and listed entries in slots a test
 * states, for the tests of what the app keeps of the chain's past.
 *
 * Whether a transaction can be kept is told by its slot: one at or
 * below the newest slot the network has made final is kept, and a
 * newer one is read again (`lib/chain/edge.ts`). The builders of
 * `service-past.ts` number a transaction's slot by its time. A test of
 * what is kept states each slot itself, with these.
 *
 * A staking transaction made here has the time of its slot: one second
 * for each slot ({@link timeOf}). Each stake is 25 tokens of six
 * decimals, locked for 90 days.
 *
 * @module
 */
import type { SignatureInfo } from "../../lib/chain/chain-client.ts";
import type {
  PastTransaction,
  PastTransfer,
} from "../../lib/chain/past-transaction.ts";
import type { PastStake } from "../../lib/staking/wallet-history.ts";
import {
  claimCall,
  depositCall,
  pastOf,
  withdrawCall,
  type PastAbout,
} from "./service-past.ts";

/** When the block of slot 0 was made here: seconds since 1970. */
const SLOT_ZERO_AT = 1_750_000_000n;

/** The tokens of each stake made here, in the token's smallest unit. */
const STAKED = 25_000_000n;

/** The lock-up of each stake made here, in seconds: 90 days. */
const LOCKED_FOR = 7_776_000n;

/**
 * When the block of a slot was made, in the pasts made here.
 *
 * @param slot - The slot.
 * @returns The moment, in seconds since 1970: one second for each slot.
 */
export function timeOf(slot: bigint): bigint {
  return SLOT_ZERO_AT + slot;
}

/**
 * Places a past transaction in a slot.
 *
 * @param slot - The slot of its block.
 * @param transaction - The transaction.
 * @returns The transaction, in that slot.
 */
export function inSlot(
  slot: bigint,
  transaction: PastTransaction,
): PastTransaction {
  return { ...transaction, slot };
}

/**
 * The transaction that made a stake.
 *
 * @param slot - The slot of its block.
 * @param signature - Its signature: any name a test tells it by.
 * @param about - The program, the pool, the wallet and the receipt.
 * @param nonce - The stake's number.
 * @returns The transaction: one deposit.
 */
export function stakeIn(
  slot: bigint,
  signature: string,
  about: PastAbout,
  nonce: number,
): PastTransaction {
  const terms = { nonce, amount: STAKED, lockupSeconds: LOCKED_FOR };
  return inSlot(
    slot,
    pastOf(signature, timeOf(slot), [depositCall(about, terms)]),
  );
}

/**
 * A transaction that claimed a stake's rewards.
 *
 * @param slot - The slot of its block.
 * @param signature - Its signature: any name a test tells it by.
 * @param about - The program, the pool, the wallet and the receipt.
 * @param paid - The token transfers the program made beneath the claim.
 * @returns The transaction: one claim.
 */
export function claimIn(
  slot: bigint,
  signature: string,
  about: PastAbout,
  paid: ReadonlyArray<PastTransfer>,
): PastTransaction {
  return inSlot(
    slot,
    pastOf(signature, timeOf(slot), [claimCall(about, paid)]),
  );
}

/**
 * The transaction that unstaked a stake.
 *
 * @param slot - The slot of its block.
 * @param signature - Its signature: any name a test tells it by.
 * @param about - The program, the pool, the wallet and the receipt.
 * @param paid - The token transfers the program made beneath the
 *   withdrawal.
 * @returns The transaction: one withdrawal.
 */
export function unstakeIn(
  slot: bigint,
  signature: string,
  about: PastAbout,
  paid: ReadonlyArray<PastTransfer>,
): PastTransaction {
  return inSlot(
    slot,
    pastOf(signature, timeOf(slot), [withdrawCall(about, paid)]),
  );
}

/**
 * The stake that {@link stakeIn} makes, as its deposit alone tells it
 * in a pool of two reward vaults: open, and paid nothing yet.
 *
 * @param slot - The slot of the deposit's block.
 * @param signature - The deposit's signature.
 * @param about - The program, the pool, the wallet and the receipt.
 * @param nonce - The stake's number.
 * @returns The stake.
 */
export function stakeMadeIn(
  slot: bigint,
  signature: string,
  about: PastAbout,
  nonce: number,
): PastStake {
  return {
    nonce,
    receipt: about.receipt,
    amount: STAKED,
    lockupDuration: LOCKED_FOR,
    depositedAt: timeOf(slot),
    depositSignature: signature,
    endedAt: null,
    withdrawSignature: null,
    paid: [0n, 0n],
    claims: 0,
  };
}

/**
 * One entry of a list of an address's past.
 *
 * @param slot - The slot of its block.
 * @param signature - Its signature: any name a test tells it by.
 * @param blockTime - When its block was made: seconds since 1970;
 *   `null` when the endpoint does not know.
 * @param failed - Whether the transaction failed.
 * @returns The entry.
 */
export function listedAt(
  slot: bigint,
  signature: string,
  blockTime: bigint | null,
  failed = false,
): SignatureInfo {
  return { signature, slot, blockTime, failed };
}

/**
 * Entries of a list of an address's past, newest first, all of one
 * moment and each in a slot of its own, for a list too long to write
 * out.
 *
 * @param count - How many.
 * @param name - What each one's signature opens with: the entries are
 *   `name-0`, `name-1` and so on.
 * @param newest - The slot of the first entry. Each entry after it is
 *   one slot lower, so `count` must not be more than this.
 * @param at - When each one's block was made: seconds since 1970.
 * @param failed - Whether the transactions failed.
 * @returns The entries.
 */
export function listedRun(
  count: number,
  name: string,
  newest: bigint,
  at: bigint,
  failed = false,
): Array<SignatureInfo> {
  return Array.from({ length: count }, (_, index) =>
    listedAt(newest - BigInt(index), `${name}-${index}`, at, failed),
  );
}
