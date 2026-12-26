/**
 * The app's reads of the chain and its sends to it, each through the
 * Rpc Decider (`lib/rpc/rpc-decider.ts`). No other module calls the
 * chain.
 *
 * Every read asks for the `confirmed` state, and for an answer at
 * least as new as any the app has seen. So a read never goes back in
 * time when the decider moves to another endpoint. Each read's answer
 * says which slot it is from.
 *
 * A send hands the signed transaction to the network and waits for no
 * result. `lib/chain/follow.ts` finds out what became of it.
 *
 * @module
 */
import {
  SOLANA_ERROR__JSON_RPC__SERVER_ERROR_FILTER_TRANSACTION_NOT_FOUND as UNKNOWN,
  address as toAddress,
  getBase64Encoder,
  isSolanaError,
  signature as toSignature,
  type Address,
  type Base64EncodedWireTransaction,
  type Rpc,
  type SolanaRpcApi,
} from "@solana/kit";
import type { RpcDecider } from "../rpc/rpc-decider.ts";
import { pastTransaction, type PastTransaction } from "./past-transaction.ts";

/** An account, as read from the chain. */
export interface ChainAccount {
  /** The account's address. */
  readonly address: Address;
  /** The program that owns the account. */
  readonly owner: Address;
  /** The account's SOL, in lamports. */
  readonly lamports: bigint;
  /** The account's bytes. */
  readonly data: Uint8Array;
}

/** Several accounts, read together. */
export interface AccountsRead {
  /** The slot the answer is from. */
  readonly slot: bigint;
  /** Each account, in the order asked for; `null` where there is none. */
  readonly accounts: ReadonlyArray<ChainAccount | null>;
}

/** Which of a program's accounts to list. */
export interface ProgramQuery {
  /** Only accounts of this size, in bytes. */
  readonly dataSize: number;
  /** Only accounts that hold this address at this place. */
  readonly holds: { readonly offset: number; readonly address: Address };
  /** The part of each account to return; the whole when omitted. */
  readonly slice?: { readonly offset: number; readonly length: number };
}

/** A program's accounts, listed together. */
export interface ProgramAccountsRead {
  /** The slot the answer is from. */
  readonly slot: bigint;
  /** Each account's address, and the bytes asked for. */
  readonly accounts: ReadonlyArray<{
    readonly address: Address;
    readonly data: Uint8Array;
  }>;
}

/** A blockhash, and the last block a transaction that names it can land in. */
export interface Lifetime {
  /** The blockhash. */
  readonly blockhash: string;
  /** The height of the last block the blockhash is good for. */
  readonly lastValidBlockHeight: bigint;
}

/** What running a transaction without sending it showed. */
export interface Simulation {
  /** The slot the answer is from. */
  readonly slot: bigint;
  /** The chain's record of the failure; `null` when it would succeed. */
  readonly err: unknown;
  /** What the programs logged. */
  readonly logs: ReadonlyArray<string>;
  /** The compute units it used; `null` when the node did not say. */
  readonly units: bigint | null;
}

/** How a simulation treats the transaction's signatures and blockhash. */
export type SimulationMode =
  /** Unsigned: no signature is checked, and any blockhash will do. */
  | "unsigned"
  /** Signed: checked exactly as the network will check it. */
  | "signed";

/** A transaction's status, as one endpoint reports it. */
export interface StatusRead {
  /** The slot the endpoint had reached when it answered. */
  readonly slot: bigint;
  /** `null` when the endpoint has no record of the transaction. */
  readonly status: {
    /** The slot the transaction landed in. */
    readonly slot: bigint;
    /** The chain's record of its failure; `null` when it succeeded. */
    readonly err: unknown;
    /** How settled its block is. */
    readonly confirmationStatus: "processed" | "confirmed" | "finalized";
  } | null;
}

/** How far the chain has got. */
export interface Tip {
  /** The latest slot. */
  readonly slot: bigint;
  /** The height of that slot's block. */
  readonly blockHeight: bigint;
}

/** A transaction that named an address. */
export interface SignatureInfo {
  /** The transaction's signature. */
  readonly signature: string;
  /** The slot of its block. */
  readonly slot: bigint;
  /**
   * When its block was made, by the chain's clock: seconds since 1970;
   * `null` when the endpoint does not know.
   */
  readonly blockTime: bigint | null;
  /** Whether the transaction failed. */
  readonly failed: boolean;
}

/** The most transactions one read of an address's past lists. */
export const SIGNATURES_PER_READ = 1000;

/**
 * The fewest one read lists while the list goes on. It need not be as
 * many as were asked for: a node that is moving its newest
 * transactions to its long-term store finds some in both, and leaves
 * those out. A provider of the chain's past must list this many at a
 * time (`lib/rpc/health.ts`). So a read that lists fewer has come to
 * the end.
 */
export const FEWEST_PER_READ = SIGNATURES_PER_READ / 2;

/** Which part of an address's past a read lists. */
export interface SignatureRange {
  /** Lists only transactions older than this one; `null` for no bound. */
  readonly before: string | null;
  /**
   * Lists only transactions newer than this one; `null` for no bound.
   * An endpoint that has no record of it lists older ones too.
   */
  readonly until: string | null;
}

/** The app's reads of the chain and its sends to it. */
export interface ChainClient {
  /** The network's genesis hash, which tells the networks apart. */
  readonly genesisHash: () => Promise<string>;
  /** Reads up to 100 accounts in one request. */
  readonly accounts: (
    addresses: ReadonlyArray<Address>,
    signal?: AbortSignal,
  ) => Promise<AccountsRead>;
  /** Lists a program's accounts of one size that hold one address. */
  readonly programAccounts: (
    program: Address,
    query: ProgramQuery,
    signal?: AbortSignal,
  ) => Promise<ProgramAccountsRead>;
  /**
   * The transactions that named an address, newest first: at most
   * {@link SIGNATURES_PER_READ}, all within the range.
   */
  readonly signatures: (
    address: Address,
    range: SignatureRange,
    signal?: AbortSignal,
  ) => Promise<ReadonlyArray<SignatureInfo>>;
  /**
   * A past transaction: its calls, and the token transfers each made;
   * `null` when the endpoint has no record of it, or none of what it
   * did.
   */
  readonly transaction: (
    signature: string,
    signal?: AbortSignal,
  ) => Promise<PastTransaction | null>;
  /** A fresh blockhash for a new transaction. */
  readonly lifetime: () => Promise<Lifetime>;
  /** Runs a transaction without sending it. */
  readonly simulate: (
    wire: Base64EncodedWireTransaction,
    mode: SimulationMode,
  ) => Promise<Simulation>;
  /** Hands a signed transaction to the network. */
  readonly send: (
    wire: Base64EncodedWireTransaction,
    signal?: AbortSignal,
  ) => Promise<void>;
  /** A transaction's status. */
  readonly status: (
    signature: string,
    signal?: AbortSignal,
  ) => Promise<StatusRead>;
  /** How far the chain has got, at the settledness asked for. */
  readonly tip: (
    commitment: "confirmed" | "finalized",
    signal?: AbortSignal,
  ) => Promise<Tip>;
  /**
   * The priority fees recently paid by transactions that changed any
   * of the accounts named: micro-lamports per compute unit, one figure
   * for each recent slot.
   */
  readonly recentFees: (
    accounts: ReadonlyArray<Address>,
  ) => Promise<ReadonlyArray<bigint>>;
}

/** The most accounts one `getMultipleAccounts` request may name. */
export const MAX_ACCOUNTS_PER_READ = 100;

/**
 * Builds the chain client over a kit RPC.
 *
 * @param rpc - The RPC every request goes through.
 * @param slotFloor - The highest slot the app has seen in an answer.
 * @returns The client.
 */
export function chainClientFromRpc(
  rpc: Rpc<SolanaRpcApi>,
  slotFloor: () => bigint,
): ChainClient {
  /*- At least as new as anything already seen, once anything has been.
      Without the floor, a move to another endpoint could show a wallet
      its balance from before its last transaction. */
  const atLeastSeen = () => {
    const floor = slotFloor();
    return floor > 0n ? { minContextSlot: floor } : {};
  };
  const confirmed = () => ({
    commitment: "confirmed" as const,
    ...atLeastSeen(),
  });
  const bytesOf = (base64: string) =>
    Uint8Array.from(getBase64Encoder().encode(base64));

  return {
    genesisHash: async () => rpc.getGenesisHash().send(),
    accounts: async (addresses, signal) => {
      if (addresses.length > MAX_ACCOUNTS_PER_READ) {
        throw new RangeError(
          `one read names ${MAX_ACCOUNTS_PER_READ} accounts at most`,
        );
      }
      const { context, value } = await rpc
        .getMultipleAccounts([...addresses], {
          encoding: "base64",
          ...confirmed(),
        })
        .send({ abortSignal: signal });
      return {
        slot: context.slot,
        accounts: value.map((account, index) => {
          const address = addresses[index];
          if (account === null || address === undefined) {
            return null;
          }
          return {
            address,
            owner: account.owner,
            lamports: account.lamports,
            data: bytesOf(account.data[0]),
          };
        }),
      };
    },
    programAccounts: async (program, query, signal) => {
      const { context, value } = await rpc
        .getProgramAccounts(program, {
          encoding: "base64",
          withContext: true,
          filters: [
            { dataSize: BigInt(query.dataSize) },
            {
              memcmp: {
                offset: BigInt(query.holds.offset),
                bytes: query.holds.address,
                encoding: "base58",
              },
            },
          ],
          ...(query.slice === undefined ? {} : { dataSlice: query.slice }),
          ...confirmed(),
        })
        .send({ abortSignal: signal });
      return {
        slot: context.slot,
        accounts: value.map(({ pubkey, account }) => ({
          address: pubkey,
          data: bytesOf(account.data[0]),
        })),
      };
    },
    lifetime: async () => {
      const { value } = await rpc.getLatestBlockhash(confirmed()).send();
      return value;
    },
    simulate: async (wire, mode) => {
      const { context, value } = await rpc
        .simulateTransaction(wire, {
          encoding: "base64",
          ...(mode === "unsigned"
            ? { sigVerify: false, replaceRecentBlockhash: true }
            : { sigVerify: true, replaceRecentBlockhash: false }),
          ...confirmed(),
        })
        .send();
      return {
        slot: context.slot,
        err: value.err,
        logs: value.logs ?? [],
        units: value.unitsConsumed ?? null,
      };
    },
    signatures: async (address, { before, until }, signal) => {
      const list = async (stop: string | null) =>
        rpc
          .getSignaturesForAddress(address, {
            ...confirmed(),
            limit: SIGNATURES_PER_READ,
            ...(before === null ? {} : { before: toSignature(before) }),
            ...(stop === null ? {} : { until: toSignature(stop) }),
          })
          .send({ abortSignal: signal });
      /*- A node that has no record of the place to stop may answer with
          an error, and no list. The reader tells by the slots where to
          stop, so the node is asked again, for a list with no stop. */
      const listed = await list(until).catch(async (error: unknown) => {
        if (until === null || !isSolanaError(error, UNKNOWN)) {
          throw error;
        }
        return list(null);
      });
      return listed.map((entry) => ({
        signature: entry.signature,
        slot: entry.slot,
        blockTime: entry.blockTime,
        failed: entry.err !== null,
      }));
    },
    transaction: async (signature, signal) => {
      const listed = await rpc
        .getTransaction(toSignature(signature), {
          commitment: "confirmed",
          encoding: "jsonParsed",
          maxSupportedTransactionVersion: 0,
        })
        .send({ abortSignal: signal });
      return listed === null ? null : pastTransaction(signature, listed);
    },
    send: async (wire, signal) => {
      /*- No preflight: `follow.ts` has simulated the signed
          transaction already, and a node's preflight could refuse a
          transaction another node has taken. */
      await rpc
        .sendTransaction(wire, { encoding: "base64", skipPreflight: true })
        .send({ abortSignal: signal });
    },
    status: async (signature, signal) => {
      const { context, value } = await rpc
        .getSignatureStatuses([toSignature(signature)], {
          searchTransactionHistory: true,
        })
        .send({ abortSignal: signal });
      const [status] = value;
      if (status === null || status === undefined) {
        return { slot: context.slot, status: null };
      }
      return {
        slot: context.slot,
        status: {
          slot: status.slot,
          err: status.err,
          confirmationStatus: status.confirmationStatus ?? "processed",
        },
      };
    },
    tip: async (commitment, signal) => {
      const { absoluteSlot, blockHeight } = await rpc
        .getEpochInfo(commitment === "confirmed" ? confirmed() : { commitment })
        .send({ abortSignal: signal });
      return { slot: absoluteSlot, blockHeight };
    },
    recentFees: async (accounts) => {
      const fees = await rpc
        .getRecentPrioritizationFees(accounts.map((item) => toAddress(item)))
        .send();
      return fees.map((fee) => BigInt(fee.prioritizationFee));
    },
  };
}

/**
 * Connects the chain client to the Rpc Decider.
 *
 * @param decider - The decider, started or about to be.
 * @returns The client.
 */
export function connectChain(
  decider: Pick<RpcDecider, "rpc" | "slotFloor">,
): ChainClient {
  return chainClientFromRpc(decider.rpc, decider.slotFloor);
}
