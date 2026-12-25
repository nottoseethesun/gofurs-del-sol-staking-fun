/**
 * Reads what a past call of the staking program did: a deposit, a
 * claim, or a withdrawal. It is the reverse of `instructions.ts`,
 * which builds those three.
 *
 * A call is told apart by the eight bytes its data opens with. Its
 * accounts are read by their place in the list, as the program reads
 * them. A deposit's data says the stake's number, its tokens and its
 * lock-up. A claim's and a withdrawal's data say nothing more, so
 * what they paid is read from the token transfers the program made on
 * their behalf (`lib/chain/past-transaction.ts`).
 *
 * Any other call, of this program or another, reads as `null`.
 *
 * @module
 */
import {
  getStructDecoder,
  getU32Decoder,
  getU64Decoder,
  type FixedSizeDecoder,
} from "@solana/kit";
import type { PastCall, PastTransfer } from "../chain/past-transaction.ts";
import { CLAIM_ALL_KIND, DEPOSIT_KIND, WITHDRAW_KIND } from "./instructions.ts";

/** How many bytes name an instruction. */
const KIND_BYTES = 8;

/** Where a deposit's accounts list the stake pool and the receipt. */
const DEPOSIT_PLACES = { owner: 1, stakePool: 6, receipt: 7 } as const;

/** Where a claim's and a withdrawal's accounts list the same. */
const PAYING_PLACES = { owner: 0, stakePool: 1, receipt: 2 } as const;

/** A past deposit: the call that made a stake. */
export interface PastDeposit {
  readonly kind: "deposit";
  /** The wallet the stake belongs to. */
  readonly owner: string;
  /** The stake pool. */
  readonly stakePool: string;
  /** The stake's receipt. */
  readonly receipt: string;
  /** The stake's number among the wallet's stakes. */
  readonly nonce: number;
  /** The tokens staked, in the token's smallest unit. */
  readonly amount: bigint;
  /** The lock-up asked for, in seconds. */
  readonly lockupDuration: bigint;
}

/** A past claim or withdrawal: a call that paid a stake's rewards. */
export interface PastPayout {
  /** A withdrawal also returned the stake and closed its receipt. */
  readonly kind: "claim" | "withdraw";
  /** The wallet the stake belongs to. */
  readonly owner: string;
  /** The stake pool. */
  readonly stakePool: string;
  /** The stake's receipt. */
  readonly receipt: string;
  /** The token transfers the program made on the call's behalf. */
  readonly transfers: ReadonlyArray<PastTransfer>;
}

/** A past call of the staking program that the app reads. */
export type PastStakeCall = PastDeposit | PastPayout;

/**
 * The decoder of a deposit's arguments.
 *
 * @returns The decoder.
 */
function depositArguments(): FixedSizeDecoder<{
  nonce: number;
  amount: bigint;
  lockupDuration: bigint;
}> {
  return getStructDecoder([
    ["nonce", getU32Decoder()],
    ["amount", getU64Decoder()],
    ["lockupDuration", getU64Decoder()],
  ]);
}

/**
 * Tells whether a call's data opens with an instruction's name.
 *
 * @param data - The call's data.
 * @param kind - The eight bytes that name the instruction.
 * @returns Whether it does.
 */
function opensWith(data: Uint8Array, kind: ReadonlyArray<number>): boolean {
  return (
    data.length >= KIND_BYTES && kind.every((byte, at) => data[at] === byte)
  );
}

/**
 * Reads a deposit.
 *
 * @param call - The call.
 * @returns The deposit; `null` when the call lacks an account or a
 *   byte a deposit has.
 */
function depositOf(call: PastCall): PastDeposit | null {
  const decoder = depositArguments();
  const owner = call.accounts[DEPOSIT_PLACES.owner];
  const stakePool = call.accounts[DEPOSIT_PLACES.stakePool];
  const receipt = call.accounts[DEPOSIT_PLACES.receipt];
  if (
    owner === undefined ||
    stakePool === undefined ||
    receipt === undefined ||
    call.data.length < KIND_BYTES + decoder.fixedSize
  ) {
    return null;
  }
  return {
    kind: "deposit",
    owner,
    stakePool,
    receipt,
    ...decoder.decode(call.data, KIND_BYTES),
  };
}

/**
 * Reads a claim or a withdrawal.
 *
 * @param call - The call.
 * @param kind - Which of the two it is.
 * @returns The payout; `null` when the call lacks an account one has.
 */
function payoutOf(call: PastCall, kind: PastPayout["kind"]): PastPayout | null {
  const owner = call.accounts[PAYING_PLACES.owner];
  const stakePool = call.accounts[PAYING_PLACES.stakePool];
  const receipt = call.accounts[PAYING_PLACES.receipt];
  if (owner === undefined || stakePool === undefined || receipt === undefined) {
    return null;
  }
  return { kind, owner, stakePool, receipt, transfers: call.transfers };
}

/**
 * Reads a past call as one of the staking program's three.
 *
 * @param call - The call.
 * @param program - The staking program.
 * @returns What it did; `null` when it called another program, or was
 *   none of the three.
 */
export function pastStakeCall(
  call: PastCall,
  program: string,
): PastStakeCall | null {
  if (call.program !== program) {
    return null;
  }
  if (opensWith(call.data, DEPOSIT_KIND)) {
    return depositOf(call);
  }
  if (opensWith(call.data, CLAIM_ALL_KIND)) {
    return payoutOf(call, "claim");
  }
  if (opensWith(call.data, WITHDRAW_KIND)) {
    return payoutOf(call, "withdraw");
  }
  return null;
}
