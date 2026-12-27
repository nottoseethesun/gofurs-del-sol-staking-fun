/**
 * Test helper: a chain held in memory, behind the app's own
 * {@link ChainClient}. A test puts accounts and past transactions on
 * it, hands its `client` to the code under test, and then reads what
 * the code asked for and what it sent. Nothing here reaches a network.
 *
 * It keeps the limits of the real client, so code that breaks one
 * fails here too: one read names a hundred accounts at most, and one
 * read of an address's past lists a thousand transactions at most.
 *
 * @module
 */
import {
  getAddressEncoder,
  type Address,
  type Base64EncodedWireTransaction,
} from "@solana/kit";
import {
  MAX_ACCOUNTS_PER_READ,
  SIGNATURES_PER_READ,
  type ChainAccount,
  type ChainClient,
  type Lifetime,
  type ProgramQuery,
  type SignatureInfo,
  type SignatureRange,
  type Simulation,
  type SimulationMode,
  type StatusRead,
} from "../../lib/chain/chain-client.ts";
import type { PastTransaction } from "../../lib/chain/past-transaction.ts";
import { dummyAddress } from "./addresses.ts";

/** What the fake chain answers, which a test may change at any time. */
export interface FakeChainState {
  /** The slot every read answers from. */
  slot: bigint;
  /** The height of that slot's block. */
  blockHeight: bigint;
  /** The network's genesis hash. */
  genesisHash: string;
  /** The blockhash handed out for a new transaction. */
  lifetime: Lifetime;
  /** What a simulation shows, apart from its slot. */
  simulation: Omit<Simulation, "slot">;
  /** The priority fees recently paid. */
  fees: ReadonlyArray<bigint>;
  /**
   * Makes a method fail: given the method's name, the error to throw,
   * or `null` to let it answer. `null` for a chain that never fails.
   */
  failure: ((method: keyof ChainClient) => Error | null) | null;
  /**
   * Whether a method stays unanswered: such a call ends only once its
   * caller gives it up. `null` for a chain that answers every call.
   */
  silent: ((method: keyof ChainClient) => boolean) | null;
}

/** One simulation the code under test asked for. */
export interface SimulationAsked {
  /** The transaction. */
  readonly wire: Base64EncodedWireTransaction;
  /** How its signatures and blockhash were to be treated. */
  readonly mode: SimulationMode;
}

/** A chain held in memory. */
export interface FakeChain {
  /** The client the code under test is given. */
  readonly client: ChainClient;
  /** The accounts on the chain, by address. */
  readonly accounts: Map<Address, ChainAccount>;
  /** Each address's transactions, newest first. */
  readonly signatures: Map<Address, Array<SignatureInfo>>;
  /** The past transactions the chain has a record of, by signature. */
  readonly transactions: Map<string, PastTransaction>;
  /** Each transaction's status, by signature; none reads as unknown. */
  readonly statuses: Map<string, StatusRead["status"]>;
  /** Every transaction handed to the network, in order. */
  readonly sent: Array<Base64EncodedWireTransaction>;
  /** Every simulation asked for, in order. */
  readonly simulated: Array<SimulationAsked>;
  /** The name of each method called, in order. */
  readonly asked: Array<keyof ChainClient>;
  /** What the chain answers, which a test may change. */
  readonly state: FakeChainState;
}

/**
 * Whether an account is one a program query lists.
 *
 * @param account - The account.
 * @param program - The program that must own it.
 * @param query - The size it must have and the address it must hold.
 * @returns Whether it is listed.
 */
function listed(
  account: ChainAccount,
  program: Address,
  query: ProgramQuery,
): boolean {
  if (account.owner !== program || account.data.length !== query.dataSize) {
    return false;
  }
  const wanted = getAddressEncoder().encode(query.holds.address);
  const held = account.data.subarray(
    query.holds.offset,
    query.holds.offset + wanted.length,
  );
  return (
    held.length === wanted.length &&
    held.every((byte, index) => byte === wanted[index])
  );
}

/**
 * The part of an address's past that a range names.
 *
 * @param all - The address's transactions, newest first.
 * @param range - The bounds; a bound the list does not hold is ignored,
 *   as a node ignores one it has no record of.
 * @returns At most {@link SIGNATURES_PER_READ} of them, newest first.
 */
function within(
  all: ReadonlyArray<SignatureInfo>,
  range: SignatureRange,
): ReadonlyArray<SignatureInfo> {
  const beforeAt = all.findIndex((info) => info.signature === range.before);
  const untilAt = all.findIndex((info) => info.signature === range.until);
  const from = range.before === null || beforeAt === -1 ? 0 : beforeAt + 1;
  const to = range.until === null || untilAt === -1 ? all.length : untilAt;
  return all.slice(from, Math.max(from, to)).slice(0, SIGNATURES_PER_READ);
}

/**
 * Makes a chain held in memory.
 *
 * @param accounts - The accounts it starts with.
 * @returns The chain: its client, and what a test reads and changes.
 */
export function fakeChain(
  accounts: ReadonlyArray<ChainAccount> = [],
): FakeChain {
  const held = new Map(accounts.map((account) => [account.address, account]));
  const signatures = new Map<Address, Array<SignatureInfo>>();
  const transactions = new Map<string, PastTransaction>();
  const statuses = new Map<string, StatusRead["status"]>();
  const sent: Array<Base64EncodedWireTransaction> = [];
  const simulated: Array<SimulationAsked> = [];
  const asked: Array<keyof ChainClient> = [];
  const state: FakeChainState = {
    slot: 1_000n,
    blockHeight: 900n,
    genesisHash: dummyAddress(7),
    lifetime: { blockhash: dummyAddress(9), lastValidBlockHeight: 1_050n },
    simulation: { err: null, logs: [], units: 50_000n },
    fees: [],
    failure: null,
    silent: null,
  };
  /*- A promise's executor turns a throw into a rejection, so a method
      made to fail rejects as the real client's does. */
  const answer = <T>(
    method: keyof ChainClient,
    make: () => T,
    signal?: AbortSignal,
  ): Promise<T> =>
    new Promise((resolve, reject) => {
      asked.push(method);
      const error = state.failure?.(method) ?? null;
      if (error !== null) {
        throw error;
      }
      if (state.silent?.(method) === true) {
        signal?.addEventListener("abort", () => {
          reject(signal.reason);
        });
        return;
      }
      resolve(make());
    });
  const client: ChainClient = {
    accounts: (addresses) =>
      answer("accounts", () => {
        if (addresses.length > MAX_ACCOUNTS_PER_READ) {
          throw new RangeError(
            `one read names ${MAX_ACCOUNTS_PER_READ} accounts at most`,
          );
        }
        return {
          slot: state.slot,
          accounts: addresses.map((address) => held.get(address) ?? null),
        };
      }),
    programAccounts: (program, query) =>
      answer("programAccounts", () => ({
        slot: state.slot,
        accounts: [...held.values()]
          .filter((account) => listed(account, program, query))
          .map((account) => ({
            address: account.address,
            data:
              query.slice === undefined
                ? account.data
                : account.data.slice(
                    query.slice.offset,
                    query.slice.offset + query.slice.length,
                  ),
          })),
      })),
    signatures: (address, range) =>
      answer("signatures", () => within(signatures.get(address) ?? [], range)),
    transaction: (signature) =>
      answer("transaction", () => transactions.get(signature) ?? null),
    lifetime: () => answer("lifetime", () => state.lifetime),
    simulate: (wire, mode, signal) =>
      answer(
        "simulate",
        () => {
          simulated.push({ wire, mode });
          return { slot: state.slot, ...state.simulation };
        },
        signal,
      ),
    send: (wire, signal) =>
      answer(
        "send",
        () => {
          sent.push(wire);
        },
        signal,
      ),
    status: (signature, signal) =>
      answer(
        "status",
        () => ({
          slot: state.slot,
          status: statuses.get(signature) ?? null,
        }),
        signal,
      ),
    tip: (_commitment, signal) =>
      answer(
        "tip",
        () => ({ slot: state.slot, blockHeight: state.blockHeight }),
        signal,
      ),
    recentFees: () => answer("recentFees", () => state.fees),
  };
  return {
    client,
    accounts: held,
    signatures,
    transactions,
    statuses,
    sent,
    simulated,
    asked,
    state,
  };
}
