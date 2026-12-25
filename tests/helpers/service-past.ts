/**
 * Test helper: past transactions of the staking program, as the chain
 * client hands them on (`lib/chain/past-transaction.ts`), for the
 * tests of a wallet's past stakes and of the pool's past.
 *
 * Each call is built by the app's own instruction builders
 * (`lib/staking/instructions.ts`). The code under test reads a past
 * call back, which is the reverse of those builders. The accounts a
 * reader never looks at are made-up addresses.
 *
 * @module
 */
import type { Address, Instruction } from "@solana/kit";
import type { SignatureInfo } from "../../lib/chain/chain-client.ts";
import type {
  PastCall,
  PastTransaction,
  PastTransfer,
} from "../../lib/chain/past-transaction.ts";
import {
  claimAllInstruction,
  depositInstruction,
  withdrawInstruction,
} from "../../lib/staking/instructions.ts";
import { dummyAddress } from "./addresses.ts";
import type { FakeChain } from "./fake-chain.ts";

/** The accounts a past call of the staking program names. */
export interface PastAbout {
  /** The staking program. */
  readonly program: Address;
  /** The stake pool. */
  readonly stakePool: Address;
  /** The wallet the stake belongs to. */
  readonly wallet: Address;
  /** The stake's receipt. */
  readonly receipt: Address;
}

/** What a past deposit asked for. */
export interface PastTerms {
  /** The stake's number among the wallet's stakes. */
  readonly nonce: number;
  /** The tokens staked, in the token's smallest unit. */
  readonly amount: bigint;
  /** The lock-up asked for, in seconds. */
  readonly lockupSeconds: bigint;
}

/** Made-up accounts for the places no reader of the past looks at. */
const UNREAD = {
  vault: 240,
  stakeMint: 241,
  walletTokens: 242,
  walletStakeTokens: 243,
  paidInto: 244,
} as const;

/**
 * An instruction as a past transaction lists its call.
 *
 * @param instruction - The instruction, as the app builds it.
 * @param transfers - The token transfers the program made beneath it.
 * @returns The call.
 */
export function callOf(
  instruction: Instruction,
  transfers: ReadonlyArray<PastTransfer> = [],
): PastCall {
  return {
    program: instruction.programAddress,
    accounts: (instruction.accounts ?? []).map((account) => account.address),
    data: Uint8Array.from(instruction.data ?? []),
    transfers,
  };
}

/**
 * A past deposit: the call that made a stake.
 *
 * @param about - The program, the pool, the wallet and the receipt.
 * @param terms - The stake's number, its tokens and its lock-up.
 * @returns The call.
 */
export function depositCall(about: PastAbout, terms: PastTerms): PastCall {
  return callOf(
    depositInstruction({
      program: about.program,
      stakePool: about.stakePool,
      vault: dummyAddress(UNREAD.vault),
      stakeMint: dummyAddress(UNREAD.stakeMint),
      owner: about.wallet,
      from: dummyAddress(UNREAD.walletTokens),
      destination: dummyAddress(UNREAD.walletStakeTokens),
      receipt: about.receipt,
      rewardVaults: [],
      nonce: terms.nonce,
      amount: terms.amount,
      lockupDuration: terms.lockupSeconds,
    }),
  );
}

/**
 * A past claim of a stake's rewards.
 *
 * @param about - The program, the pool, the wallet and the receipt.
 * @param transfers - The token transfers the program made beneath it.
 * @returns The call.
 */
export function claimCall(
  about: PastAbout,
  transfers: ReadonlyArray<PastTransfer>,
): PastCall {
  return callOf(
    claimAllInstruction({
      program: about.program,
      stakePool: about.stakePool,
      owner: about.wallet,
      receipt: about.receipt,
      rewards: [],
    }),
    transfers,
  );
}

/**
 * A past withdrawal: the call that unstaked a stake.
 *
 * @param about - The program, the pool, the wallet and the receipt.
 * @param transfers - The token transfers the program made beneath it.
 * @returns The call.
 */
export function withdrawCall(
  about: PastAbout,
  transfers: ReadonlyArray<PastTransfer>,
): PastCall {
  return callOf(
    withdrawInstruction({
      program: about.program,
      stakePool: about.stakePool,
      vault: dummyAddress(UNREAD.vault),
      stakeMint: dummyAddress(UNREAD.stakeMint),
      owner: about.wallet,
      receipt: about.receipt,
      from: dummyAddress(UNREAD.walletStakeTokens),
      destination: dummyAddress(UNREAD.walletTokens),
      rewards: [],
    }),
    transfers,
  );
}

/**
 * A token transfer out of one account, into a made-up one.
 *
 * @param source - The token account the tokens left.
 * @param amount - How many, in the token's smallest unit.
 * @returns The transfer.
 */
export function transferFrom(source: string, amount: bigint): PastTransfer {
  return { source, destination: dummyAddress(UNREAD.paidInto), amount };
}

/**
 * A past transaction.
 *
 * @param signature - Its signature: any name a test tells it by.
 * @param at - When its block was made: seconds since 1970; `null`
 *   when the endpoint does not know.
 * @param calls - Its calls, in order.
 * @param failed - Whether it failed.
 * @returns The transaction.
 */
export function pastOf(
  signature: string,
  at: bigint | null,
  calls: ReadonlyArray<PastCall>,
  failed = false,
): PastTransaction {
  return { signature, slot: at ?? 0n, blockTime: at, failed, calls };
}

/**
 * A past transaction as the list of an address's past names it.
 *
 * @param transaction - The transaction.
 * @returns Its entry in the list.
 */
export function listedAs(transaction: PastTransaction): SignatureInfo {
  return {
    signature: transaction.signature,
    slot: transaction.slot,
    blockTime: transaction.blockTime,
    failed: transaction.failed,
  };
}

/**
 * Entries of a list of an address's past, all of one moment, for a
 * list too long to write out.
 *
 * @param count - How many.
 * @param name - What each one's signature opens with: the entries are
 *   `name-0`, `name-1` and so on.
 * @param at - When each one's block was made: seconds since 1970.
 * @param failed - Whether the transactions failed.
 * @returns The entries.
 */
export function listedEntries(
  count: number,
  name: string,
  at: bigint,
  failed = false,
): Array<SignatureInfo> {
  return Array.from({ length: count }, (_, index) => ({
    signature: `${name}-${index}`,
    slot: at,
    blockTime: at,
    failed,
  }));
}

/**
 * Puts an address's past on a chain held in memory: its list, and the
 * record of each transaction in it.
 *
 * @param chain - The chain.
 * @param address - The address the transactions named.
 * @param newestFirst - The transactions, newest first.
 */
export function putPast(
  chain: FakeChain,
  address: Address,
  newestFirst: ReadonlyArray<PastTransaction>,
): void {
  chain.signatures.set(address, newestFirst.map(listedAs));
  for (const transaction of newestFirst) {
    chain.transactions.set(transaction.signature, transaction);
  }
}
