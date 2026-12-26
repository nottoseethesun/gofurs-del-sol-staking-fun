/**
 * A wallet's stakes, past and present, read from the chain's past.
 *
 * What the chain holds now shows only a wallet's open stakes: a
 * stake's receipt is closed when it is unstaked. And a receipt does
 * not say what its stake has been paid. Both are in the transactions
 * that named the receipt's address, which the chain keeps.
 *
 * - A wallet's stakes are numbered from 0, and each number has one
 *   receipt address (`addresses.ts`). A number is used again once its
 *   stake is unstaked. So one address may have held several stakes,
 *   one after another.
 * - For each number the app lists the address's transactions, reads
 *   each successful one, and follows the staking program's calls on
 *   that receipt in order. A deposit opens a stake. A claim pays it. A
 *   withdrawal pays it and ends it (`past-calls.ts`).
 * - What a call paid is the tokens that left each of the pool's reward
 *   vaults beneath it. A reward vault the pool no longer names is not
 *   counted.
 * - The app looks at each number from 0, through the highest number
 *   that holds an open stake. It stops after a run of numbers that
 *   were never used (`history.json`).
 * - A past transaction never changes, so each is read once and kept
 *   ({@link createTransactionKeeper}). The lists are read again each
 *   time: they say what is new.
 * - **What is final is told once.** A read gives back, for each stake
 *   number, the stakes its final transactions tell, with its place in
 *   the number's list (`lib/chain/edge.ts`). The next read is handed
 *   them, lists only what is newer, and goes on from the stake that
 *   was open. A transaction in a slot that is not yet final is read
 *   again at each read, and is in the stakes a read answers with, but
 *   never in what it gives back to keep.
 * - **A number's kept part moves only by a whole step.** When a list
 *   was cut short, a transaction could not be read, or a call was
 *   found with no deposit before it, the number keeps what it had, and
 *   the next read tries the step again.
 * - The transactions are read one at a time. An rpc endpoint takes
 *   few such reads a second, and they wait in the same lane as the
 *   sending of a transaction (`lib/rpc/request-queue.ts`). With one
 *   read waiting at most, a send is never held up behind a wallet's
 *   whole past.
 *
 * A read is whole, or it says it is not. `complete` is false when a
 * list was longer than the pages allowed, when there were more
 * transactions than one read takes, when the endpoint had no record of
 * a listed transaction, or when a claim or a withdrawal was found with
 * no deposit before it.
 *
 * @module
 */
import type { Address } from "@solana/kit";
import {
  SIGNATURES_PER_READ,
  type ChainClient,
  type SignatureInfo,
} from "../chain/chain-client.ts";
import { edgeAfter, isBelow, isTaken, type Edge } from "../chain/edge.ts";
import type {
  PastTransaction,
  PastTransfer,
} from "../chain/past-transaction.ts";
import { receiptAddress } from "./addresses.ts";
import { pastStakeCall } from "./past-calls.ts";

/** One stake, from the transaction that made it to the one that ended it. */
export interface PastStake {
  /** The stake's number among the wallet's stakes. */
  readonly nonce: number;
  /** The stake's receipt. */
  readonly receipt: Address;
  /** The tokens staked, in the token's smallest unit. */
  readonly amount: bigint;
  /** The lock-up asked for, in seconds. */
  readonly lockupDuration: bigint;
  /** When the transaction that made it landed: seconds since 1970. */
  readonly depositedAt: bigint;
  /** The transaction that made it. */
  readonly depositSignature: string;
  /** When it was unstaked: seconds since 1970; `null` when it was not. */
  readonly endedAt: bigint | null;
  /** The transaction that unstaked it; `null` when none did. */
  readonly withdrawSignature: string | null;
  /** What it has been paid from each reward vault, in the pool's order. */
  readonly paid: ReadonlyArray<bigint>;
  /** How many transactions claimed its rewards, its unstake aside. */
  readonly claims: number;
}

/** The part of one stake number's past that can no longer change. */
export interface NumberPast {
  /** How far the list of the number's receipt was taken, for good. */
  readonly edge: Edge;
  /**
   * The stakes the number's final transactions tell, oldest first. Only
   * the last of them can be open still.
   */
  readonly stakes: ReadonlyArray<PastStake>;
}

/** A wallet's stakes, as its past transactions tell them. */
export interface WalletPast {
  /** Each stake, oldest first. */
  readonly stakes: ReadonlyArray<PastStake>;
  /** Whether every transaction of every number looked at was read. */
  readonly complete: boolean;
  /** How many stake numbers were looked at, from 0. */
  readonly numbersRead: number;
  /**
   * What can be kept of each number's past, by number: `null` for a
   * number with nothing final. A later read goes on from it
   * ({@link PastAsk.kept}).
   */
  readonly kept: ReadonlyArray<NumberPast | null>;
}

/** How far a read of a wallet's past has got. */
export interface PastProgress {
  /** The stake numbers looked at so far. */
  readonly numbers: number;
  /** The transactions read so far. */
  readonly transactions: number;
}

/** One read of a wallet's past. */
export interface PastAsk {
  /** The wallet. */
  readonly wallet: Address;
  /**
   * The numbers of the wallet's open stakes. Every number up to the
   * highest is looked at.
   */
  readonly openNumbers: ReadonlyArray<number>;
  /** Told how far the read has got, after each step. */
  readonly tell?: (progress: PastProgress) => void;
  /** Ends the read early. */
  readonly signal?: AbortSignal;
  /**
   * What an earlier read gave back to keep, by number. The read lists
   * only what is newer. Every number it names is looked at.
   */
  readonly kept?: ReadonlyArray<NumberPast | null>;
  /**
   * The newest slot the network has made final. A transaction at or
   * below it can be kept. When it is left out, nothing is.
   */
  readonly finalSlot?: bigint;
}

/** Keeps past transactions, so that each is read once. */
export interface TransactionKeeper {
  /** A past transaction; `null` when the endpoint has no record of it. */
  readonly get: (
    signature: string,
    signal?: AbortSignal,
  ) => Promise<PastTransaction | null>;
}

/** Which stake number's transactions are being followed. */
export interface StakeNumber {
  /** The staking program. */
  readonly program: string;
  /** The stake pool. */
  readonly stakePool: string;
  /** The pool's reward vaults, in the pool's order. */
  readonly rewardVaults: ReadonlyArray<string>;
  /** The number. */
  readonly nonce: number;
  /** The number's receipt address. */
  readonly receipt: Address;
}

/** What a read of a wallet's past uses. */
export interface WalletPastDeps {
  /** Lists an address's past transactions. */
  readonly chain: Pick<ChainClient, "signatures">;
  /** Reads a past transaction, once. */
  readonly transactions: TransactionKeeper;
  /** The staking program. */
  readonly program: Address;
  /** The stake pool. */
  readonly stakePool: Address;
  /** The pool's reward vaults, in the pool's order. */
  readonly rewardVaults: ReadonlyArray<Address>;
  /** How many stake numbers a wallet has. */
  readonly slots: number;
  /** The most pages of one address's past that are read. */
  readonly maxPages: number;
  /** How many never-used numbers in a row end the look for more. */
  readonly emptyRun: number;
  /** The most transactions one read of a wallet takes. */
  readonly maxTransactions: number;
}

/**
 * Keeps past transactions in memory, the most recently used last.
 *
 * @param chain - Reads a past transaction.
 * @param kept - How many transactions are kept.
 * @returns The keeper, holding none.
 */
export function createTransactionKeeper(
  chain: Pick<ChainClient, "transaction">,
  kept: number,
): TransactionKeeper {
  const held = new Map<string, PastTransaction>();
  return {
    get: async (signature, signal) => {
      const found = held.get(signature);
      if (found !== undefined) {
        held.delete(signature);
        held.set(signature, found);
        return found;
      }
      const read = await chain.transaction(signature, signal);
      if (read !== null) {
        held.set(signature, read);
        const [oldest] = held.keys();
        if (held.size > kept && oldest !== undefined) {
          held.delete(oldest);
        }
      }
      return read;
    },
  };
}

/**
 * Adds up what a call paid from each reward vault.
 *
 * @param transfers - The token transfers made beneath the call.
 * @param rewardVaults - The pool's reward vaults, in the pool's order.
 * @returns The amount from each vault, in that order.
 */
function paidFrom(
  transfers: ReadonlyArray<PastTransfer>,
  rewardVaults: ReadonlyArray<string>,
): ReadonlyArray<bigint> {
  return rewardVaults.map((vault) =>
    transfers
      .filter((transfer) => transfer.source === vault)
      .reduce((sum, transfer) => sum + transfer.amount, 0n),
  );
}

/**
 * Follows one stake number's transactions, oldest first, and tells
 * the stakes it has held.
 *
 * @param transactions - The transactions that named the number's
 *   receipt, oldest first.
 * @param about - The number, and the pool's accounts.
 * @param before - The stakes that older transactions told already,
 *   oldest first. The last of them goes on when it is open still.
 * @returns The stakes, oldest first, and whether the transactions
 *   told each from its deposit on.
 */
export function followStakeNumber(
  transactions: ReadonlyArray<PastTransaction>,
  about: StakeNumber,
  before: ReadonlyArray<PastStake> = [],
): { readonly stakes: ReadonlyArray<PastStake>; readonly whole: boolean } {
  const last = before.at(-1);
  let open: PastStake | null =
    last !== undefined && last.endedAt === null ? last : null;
  const stakes: Array<PastStake> =
    open === null ? [...before] : before.slice(0, -1);
  let whole = true;
  for (const transaction of transactions) {
    if (transaction.failed) {
      continue;
    }
    for (const call of transaction.calls) {
      const did = pastStakeCall(call, about.program);
      if (
        did === null ||
        did.stakePool !== about.stakePool ||
        did.receipt !== about.receipt
      ) {
        continue;
      }
      if (transaction.blockTime === null) {
        /*- With no time it has no place on a timeline. */
        whole = false;
        continue;
      }
      if (did.kind === "deposit") {
        if (open !== null) {
          /*- A deposit cannot land on a receipt that is open. So the
              withdrawal between the two is missing from the list. */
          stakes.push(open);
          whole = false;
        }
        open = {
          nonce: about.nonce,
          receipt: about.receipt,
          amount: did.amount,
          lockupDuration: did.lockupDuration,
          depositedAt: transaction.blockTime,
          depositSignature: transaction.signature,
          endedAt: null,
          withdrawSignature: null,
          paid: about.rewardVaults.map(() => 0n),
          claims: 0,
        };
        continue;
      }
      if (open === null) {
        whole = false;
        continue;
      }
      const paid = paidFrom(did.transfers, about.rewardVaults);
      const sum: PastStake = {
        ...open,
        paid: open.paid.map((amount, at) => amount + (paid[at] ?? 0n)),
      };
      if (did.kind === "claim") {
        open = { ...sum, claims: open.claims + 1 };
      } else {
        stakes.push({
          ...sum,
          endedAt: transaction.blockTime,
          withdrawSignature: transaction.signature,
        });
        open = null;
      }
    }
  }
  if (open !== null) {
    stakes.push(open);
  }
  return { stakes, whole };
}

/**
 * Lists the transactions that named an address, back to an edge.
 *
 * @param deps - The chain client, and the most pages.
 * @param address - The address.
 * @param edge - How far the list was taken before; `null` for the
 *   whole list.
 * @param signal - Ends the read early.
 * @returns The transactions the edge does not cover, newest first,
 *   and whether the list reached the edge, or the address's first.
 */
async function listNewer(
  deps: Pick<WalletPastDeps, "chain" | "maxPages">,
  address: Address,
  edge: Edge | null,
  signal: AbortSignal | undefined,
): Promise<{
  readonly entries: ReadonlyArray<SignatureInfo>;
  readonly whole: boolean;
}> {
  /*- By signature, so that a transaction two pages both hold is
      taken once. */
  const listed = new Map<string, SignatureInfo>();
  let before: string | null = null;
  let whole = false;
  for (let page = 0; page < deps.maxPages && !whole; page += 1) {
    const entries = await deps.chain.signatures(
      address,
      { before, until: edge?.signatures[0] ?? null },
      signal,
    );
    for (const entry of entries) {
      if (!isTaken(edge, entry) && !listed.has(entry.signature)) {
        listed.set(entry.signature, entry);
      }
    }
    /*- An endpoint that does not know the edge's transaction lists
        on. A transaction below the edge ends the list too. */
    whole =
      entries.length < SIGNATURES_PER_READ ||
      entries.some((entry) => isBelow(edge, entry));
    before = entries.at(-1)?.signature ?? null;
  }
  return { entries: [...listed.values()], whole };
}

/** The newest final slot, when a read is told of none: below every slot. */
const NOTHING_FINAL = -1n;

/** One stake number's step of a read. */
interface NumberStep {
  /** The stakes the number has held, as far as this read tells. */
  readonly stakes: ReadonlyArray<PastStake>;
  /** Whether the step was whole. */
  readonly whole: boolean;
  /** Whether the number was ever used. */
  readonly used: boolean;
  /** What can be kept of the number's past after the step. */
  readonly kept: NumberPast | null;
  /** How many transactions the read has taken, this step's with them. */
  readonly taken: number;
}

/**
 * Reads the landed transactions of a list, as many as the read still
 * takes.
 *
 * @param deps - Reads a past transaction, and the most a read takes.
 * @param ask - Told how far the read has got; may end it early.
 * @param nonce - The stake number the list is of.
 * @param entries - The listed transactions, newest first.
 * @param taken - How many transactions the read has taken so far.
 * @returns The transactions, oldest first; whether each landed one
 *   was read; and how many the read has now taken.
 */
async function readLanded(
  deps: Pick<WalletPastDeps, "transactions" | "maxTransactions">,
  ask: PastAsk,
  nonce: number,
  entries: ReadonlyArray<SignatureInfo>,
  taken: number,
): Promise<{
  readonly found: ReadonlyArray<PastTransaction>;
  readonly whole: boolean;
  readonly taken: number;
}> {
  /*- Oldest first, and no more than the read still takes. */
  const landed = entries.filter((entry) => !entry.failed).reverse();
  const wanted = landed.slice(0, Math.max(0, deps.maxTransactions - taken));
  const found: Array<PastTransaction> = [];
  let count = taken;
  for (const { signature } of wanted) {
    const transaction = await deps.transactions.get(signature, ask.signal);
    count += 1;
    ask.tell?.({ numbers: nonce, transactions: count });
    if (transaction !== null) {
      found.push(transaction);
    }
  }
  return {
    found,
    whole: wanted.length === landed.length && found.length === wanted.length,
    taken: count,
  };
}

/**
 * Reads one stake number's past, on from what was kept of it.
 *
 * @param deps - The chain client, the pool's accounts and the limits.
 * @param ask - The wallet, what was kept, and the newest final slot.
 * @param nonce - The number.
 * @param taken - How many transactions the read has taken so far.
 * @returns The number's stakes, and what can be kept of them.
 */
async function readNumber(
  deps: WalletPastDeps,
  ask: PastAsk,
  nonce: number,
  taken: number,
): Promise<NumberStep> {
  const receipt = await receiptAddress(
    deps.program,
    ask.wallet,
    deps.stakePool,
    nonce,
  );
  const about: StakeNumber = {
    program: deps.program,
    stakePool: deps.stakePool,
    rewardVaults: deps.rewardVaults,
    nonce,
    receipt,
  };
  const kept = ask.kept?.[nonce] ?? null;
  const before = kept === null ? null : kept.edge;
  const finalSlot = ask.finalSlot ?? NOTHING_FINAL;
  const list = await listNewer(deps, receipt, before, ask.signal);
  const read = await readLanded(deps, ask, nonce, list.entries, taken);
  /*- The final transactions first: what they tell can be kept. The
      newer ones are followed on from there, for this answer only. */
  const settled = followStakeNumber(
    read.found.filter((transaction) => transaction.slot <= finalSlot),
    about,
    kept === null ? [] : kept.stakes,
  );
  const now = followStakeNumber(
    read.found.filter((transaction) => transaction.slot > finalSlot),
    about,
    settled.stakes,
  );
  const edge = edgeAfter(before, list.entries, finalSlot);
  const keeps = list.whole && read.whole && settled.whole && edge !== null;
  return {
    stakes: now.stakes,
    whole: list.whole && read.whole && settled.whole && now.whole,
    used: kept !== null || list.entries.length > 0,
    kept: keeps ? { edge, stakes: settled.stakes } : kept,
    taken: read.taken,
  };
}

/**
 * Orders stakes by when each was made, and by number among those of
 * one moment.
 *
 * @param stakes - The stakes, in any order.
 * @returns The same stakes, oldest first.
 */
export function oldestFirst(
  stakes: ReadonlyArray<PastStake>,
): ReadonlyArray<PastStake> {
  return stakes.toSorted((one, other) =>
    one.depositedAt === other.depositedAt
      ? one.nonce - other.nonce
      : one.depositedAt < other.depositedAt
        ? -1
        : 1,
  );
}

/**
 * Reads a wallet's stakes, past and present, from its transactions.
 *
 * @param deps - The chain client, the pool's accounts and the limits.
 * @param ask - The wallet, and its open stakes' numbers.
 * @returns The stakes, oldest first.
 */
export async function readWalletPast(
  deps: WalletPastDeps,
  ask: PastAsk,
): Promise<WalletPast> {
  const through = Math.max(-1, ...ask.openNumbers);
  const known = ask.kept?.length ?? 0;
  const stakes: Array<PastStake> = [];
  const kept: Array<NumberPast | null> = [];
  let complete = true;
  let unused = 0;
  let taken = 0;
  let nonce = 0;
  while (
    nonce < deps.slots &&
    (nonce <= through || nonce < known || unused < deps.emptyRun)
  ) {
    const step = await readNumber(deps, ask, nonce, taken);
    stakes.push(...step.stakes);
    kept.push(step.kept);
    complete = complete && step.whole;
    unused = step.used ? 0 : unused + 1;
    taken = step.taken;
    nonce += 1;
    ask.tell?.({ numbers: nonce, transactions: taken });
  }
  return {
    stakes: oldestFirst(stakes),
    complete,
    numbersRead: nonce,
    kept: kept.slice(0, kept.findLastIndex((number) => number !== null) + 1),
  };
}
