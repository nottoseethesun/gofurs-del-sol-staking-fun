/**
 * Test helper: wallets' pasts on a chain held in memory, with a note
 * of each read of the chain, for the tests of the read that goes on
 * from what was kept (`lib/staking/wallet-history.ts`,
 * `lib/staking/wallet-pasts.ts`).
 *
 * Each stake number of a wallet has one receipt address
 * (`lib/staking/addresses.ts`). A test puts a number's transactions on
 * the chain: the list of its receipt, and a record of each. The code
 * under test is given the chain's reads of the lists, of the
 * transactions and of the chain's tip, and the wait for the provider
 * of the past to catch up, each noted as it is asked for.
 * So a test reads which part of a list a read asked for, and which
 * transactions it read. The newest slot the network has made final is
 * the chain's slot, which a test sets.
 *
 * @module
 */
import type { Address } from "@solana/kit";
import type { PastReads } from "../../lib/chain/past-chain.ts";
import type { PastTransaction } from "../../lib/chain/past-transaction.ts";
import { receiptAddress } from "../../lib/staking/addresses.ts";
import { fakeChain, type FakeChain } from "./fake-chain.ts";
import { putPast, type PastAbout } from "./service-past.ts";

/** Whose past a bench holds. */
export interface PastOwner {
  /** The staking program. */
  readonly program: Address;
  /** The stake pool. */
  readonly stakePool: Address;
  /** The wallet whose past a test tells, unless it names another. */
  readonly wallet: Address;
}

/** One list of an address's past that was asked for. */
export interface ListAsked {
  /** The address. */
  readonly address: Address;
  /** The transaction the list was to begin after; `null` for none. */
  readonly before: string | null;
  /** The transaction the list was to stop at; `null` for none. */
  readonly until: string | null;
}

/** What a test asks to be told of while the chain is read. */
export interface PastWatch {
  /**
   * Called as each transaction is asked for, before the chain answers;
   * `null` for no call.
   */
  transaction: ((signature: string) => void) | null;
  /**
   * Waited for each time the provider of the past is to catch up;
   * `null` for a provider that is never behind.
   */
  reach: (() => Promise<void>) | null;
}

/** Wallets' pasts on a chain held in memory, and what was asked of it. */
export interface PastBench {
  /** The chain. */
  readonly chain: FakeChain;
  /** The chain's reads, for the code under test: each is noted. */
  readonly client: PastReads;
  /** Each list asked for, in order. */
  readonly lists: Array<ListAsked>;
  /** The signature of each transaction asked for, in order. */
  readonly read: Array<string>;
  /** How settled a tip each ask for the chain's tip wanted, in order. */
  readonly tips: Array<"confirmed" | "finalized">;
  /** Each slot the provider of the past was waited for, in order. */
  readonly waits: Array<bigint>;
  /** What a test is told of while the chain is read: a test sets it. */
  readonly watch: PastWatch;
  /**
   * The accounts a call on one stake number names.
   *
   * @param nonce - The stake number.
   * @param wallet - The wallet, when it is not the bench's own.
   */
  readonly about: (nonce: number, wallet?: Address) => Promise<PastAbout>;
  /**
   * Puts one stake number's past on the chain, in the place of any it
   * had; returns the number's accounts.
   *
   * @param nonce - The stake number.
   * @param oldestFirst - Its transactions, oldest first, given the
   *   accounts their calls name.
   * @param wallet - The wallet, when it is not the bench's own.
   */
  readonly tell: (
    nonce: number,
    oldestFirst: (about: PastAbout) => ReadonlyArray<PastTransaction>,
    wallet?: Address,
  ) => Promise<PastAbout>;
  /** Sets the newest slot the network has made final. */
  readonly makeFinal: (slot: bigint) => void;
  /**
   * Drops every note taken so far, so that a test reads what a later
   * read of the chain asked for.
   */
  readonly clearNotes: () => void;
}

/**
 * Makes a chain with no past, and the noted reads of it.
 *
 * @param owner - The program, the pool, and the bench's own wallet.
 * @returns The bench.
 */
export function pastBench(owner: PastOwner): PastBench {
  const chain = fakeChain();
  const lists: Array<ListAsked> = [];
  const read: Array<string> = [];
  const tips: Array<"confirmed" | "finalized"> = [];
  const waits: Array<bigint> = [];
  const watch: PastWatch = { transaction: null, reach: null };
  const about = async (
    nonce: number,
    wallet: Address = owner.wallet,
  ): Promise<PastAbout> => ({
    program: owner.program,
    stakePool: owner.stakePool,
    wallet,
    receipt: await receiptAddress(
      owner.program,
      wallet,
      owner.stakePool,
      nonce,
    ),
  });
  return {
    chain,
    client: {
      signatures: (address, range, signal) => {
        lists.push({ address, before: range.before, until: range.until });
        return chain.client.signatures(address, range, signal);
      },
      transaction: (signature, signal) => {
        read.push(signature);
        watch.transaction?.(signature);
        return chain.client.transaction(signature, signal);
      },
      tip: (commitment, signal) => {
        tips.push(commitment);
        return chain.client.tip(commitment, signal);
      },
      reach: async (slot) => {
        waits.push(slot);
        await watch.reach?.();
      },
    },
    lists,
    read,
    tips,
    waits,
    watch,
    about,
    tell: async (nonce, oldestFirst, wallet) => {
      const accounts = await about(nonce, wallet);
      putPast(chain, accounts.receipt, [...oldestFirst(accounts)].reverse());
      return accounts;
    },
    makeFinal: (slot) => {
      chain.state.slot = slot;
    },
    clearNotes: () => {
      lists.length = 0;
      read.length = 0;
      tips.length = 0;
      waits.length = 0;
    },
  };
}
