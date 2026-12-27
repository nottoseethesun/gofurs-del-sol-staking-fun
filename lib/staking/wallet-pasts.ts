/**
 * The pasts of the wallets the app is asked about: each kept for a
 * while, and read on from where its last read stopped.
 *
 * A wallet's past is slow to read the first time: a list for each
 * stake number, and each transaction of each list
 * (`wallet-history.ts`). Two things keep that from being done twice.
 *
 * - **A read is kept for a while**, as the reads of the pool are
 *   (`lib/cached.ts`). Requests that arrive together share one read,
 *   and a transaction of the wallet that settles makes the next
 *   request read again.
 * - **What a read found final is held, and the next read goes on from
 *   it.** It lists only what is newer than each stake number's edge,
 *   and reads only those transactions. What is held can also be handed
 *   in from outside, as the page does with what its browser kept
 *   (`kept-past.ts`). The two are joined, stake number by stake number:
 *   the part that reaches further stays (`kept-join.ts`). So neither a
 *   read that a provider could not answer whole, nor an older copy,
 *   ever takes anything away.
 *
 * The past comes from providers of its own, which can be some moments
 * behind the endpoint that told of the wallet's open stakes. So each
 * read first waits until the provider has caught up with that endpoint
 * (`lib/chain/past-chain.ts`). Every stake that was open then is in the
 * past read after it.
 *
 * What is held is counted by the pool's reward vaults. When the pool
 * names other vaults than it did, what is held of a wallet no longer
 * says what its stakes were paid, and its next read starts over.
 *
 * @module
 */
import type { Address } from "@solana/kit";
import { cached, type Cached } from "../cached.ts";
import type { PastReads } from "../chain/past-chain.ts";
import type { Log } from "../log/log.ts";
import { recentOf } from "../recent.ts";
import { further, laterOf } from "./kept-join.ts";
import { sameList, type WalletKept } from "./kept-past.ts";
import type { PoolSnapshot } from "./pool-reader.ts";
import type { HistoryProgressView } from "./view-types.ts";
import {
  createTransactionKeeper,
  oldestFirst,
  readWalletPast,
  type PastProgress,
  type WalletPast,
} from "./wallet-history.ts";

/** A wallet's past, and when it was read. */
export interface PastRead {
  /** The wallet's stakes, as its transactions tell them. */
  readonly past: WalletPast;
  /** When they were read, in milliseconds. */
  readonly readAt: number;
}

/** Tells the pool with a wallet's open stakes, as last read. */
export type SnapshotOf = (wallet: Address) => Promise<PoolSnapshot>;

/** What the keeper of the wallets' pasts uses. */
export interface WalletPastsDeps {
  /** The reads of the chain's past. */
  readonly chain: PastReads;
  /** How many stake numbers a wallet has. */
  readonly slots: number;
  /** How many wallets' pasts are kept at once. */
  readonly walletsKept: number;
  /** How a wallet's past is read. */
  readonly history: {
    /** The most pages of one address's past that are read. */
    readonly maxPages: number;
    /** How many never-used stake numbers in a row end the look. */
    readonly emptyRun: number;
    /** How long a wallet's past is kept, in milliseconds. */
    readonly cacheMs: number;
    /** How many past transactions are kept in memory. */
    readonly transactionsKept: number;
  };
  /** The log. */
  readonly log: Log;
  /** The time, in milliseconds. */
  readonly now: () => number;
}

/** The pasts of the wallets the app is asked about. */
export interface WalletPasts {
  /**
   * A wallet's past: the kept read while it is young enough, otherwise
   * a read that goes on from what is held of the wallet.
   *
   * @param wallet - The wallet.
   * @param fresh - `true` for a read made after this ask.
   * @param snapshotOf - Tells the pool with the wallet's open stakes.
   */
  readonly read: (
    wallet: Address,
    fresh: boolean,
    snapshotOf: SnapshotOf,
  ) => Promise<PastRead>;
  /** How far the read of a wallet's past under way has got. */
  readonly progress: (wallet: Address) => HistoryProgressView;
  /** Forgets a wallet's kept read. What is held of its past stays. */
  readonly forget: (wallet: string) => void;
  /**
   * Takes what was kept elsewhere of a wallet's past, where it reaches
   * further than what is held here. A read kept from before is then
   * forgotten: the next one goes on from what was taken.
   *
   * @returns Whether any of it was taken.
   */
  readonly seed: (wallet: Address, kept: WalletKept) => boolean;
  /** What is held of a wallet's past; `null` when nothing is. */
  readonly kept: (wallet: Address) => WalletKept | null;
}

/**
 * Tells a wallet's past from what is held of it alone, with no read.
 *
 * @param kept - What is held.
 * @returns The stakes its final transactions tell, oldest first. The
 *   stake numbers counted are those the held past tells of. The read
 *   that made it looked at more: the unused numbers it stopped at. It is
 *   always told as complete: the read that follows says whether it is.
 */
export function pastOfKept(kept: WalletKept): WalletPast {
  return {
    stakes: oldestFirst(kept.numbers.flatMap((number) => number?.stakes ?? [])),
    complete: true,
    numbersRead: kept.numbers.length,
    kept: kept.numbers,
  };
}

/**
 * Joins two readings of one wallet's past, stake number by number.
 *
 * @param one - A reading, or what is left of several.
 * @param other - Another, counted by the same reward vaults.
 * @param now - The present moment, in milliseconds.
 * @returns For each number the part that reaches further, and the first
 *   reading's where both reach as far.
 */
function joined(one: WalletKept, other: WalletKept, now: number): WalletKept {
  const length = Math.max(one.numbers.length, other.numbers.length);
  return {
    rewardVaults: one.rewardVaults,
    numbers: Array.from({ length }, (_, at) =>
      further(one.numbers[at] ?? null, other.numbers[at] ?? null),
    ),
    readAt: laterOf(one.readAt, other.readAt, now),
  };
}

/**
 * Builds the keeper of the wallets' pasts.
 *
 * @param deps - The chain client, the pool's reads and the limits.
 * @returns The keeper, holding nothing.
 */
export function createWalletPasts(deps: WalletPastsDeps): WalletPasts {
  const reads = new Map<string, Cached<PastRead, [SnapshotOf]>>();
  /*- What is held of each wallet's past, the most recently read last. */
  const held = new Map<string, WalletKept>();
  /*- How far each read under way has got. A wallet is here only while
      its read runs. */
  const progress = new Map<string, PastProgress>();
  const transactions = createTransactionKeeper(
    deps.chain,
    deps.history.transactionsKept,
  );

  const hold = (wallet: string, kept: WalletKept): void => {
    held.delete(wallet);
    held.set(wallet, kept);
    const [oldest] = held.keys();
    if (held.size > deps.walletsKept && oldest !== undefined) {
      held.delete(oldest);
    }
  };

  /**
   * Joins a reading of a wallet's past with what is held of it. What is
   * held by other reward vaults than the reading's is left out.
   */
  const withHeld = (wallet: string, kept: WalletKept): WalletKept => {
    const before = held.get(wallet);
    return before !== undefined &&
      sameList(before.rewardVaults, kept.rewardVaults)
      ? joined(before, kept, deps.now())
      : { ...kept, readAt: Math.min(kept.readAt, deps.now()) };
  };

  /** Says in the log what a read found. */
  const tellRead = (
    wallet: Address,
    past: WalletPast,
    finalSlot: bigint,
    ms: number,
  ): void => {
    const transactions = progress.get(wallet)?.transactions ?? 0;
    const line =
      `[history] the past of wallet= ${wallet}: stakes= ` +
      `${past.stakes.length}, stake numbers read= ${past.numbersRead}, ` +
      `transactions read= ${transactions}, whole= ${past.complete}, final ` +
      `up to slot ${finalSlot}, read in ${ms} ms`;
    if (!past.complete) {
      deps.log.warn(line);
    } else if (transactions > 0) {
      deps.log.info(line);
    } else {
      deps.log.verbose(line);
    }
  };

  const load = async (
    wallet: Address,
    snapshotOf: SnapshotOf,
  ): Promise<PastRead> => {
    const began = deps.now();
    const snapshot = await snapshotOf(wallet);
    const rewardVaults = snapshot.shape.rewards.map(({ vault }) => vault);
    progress.set(wallet, { numbers: 0, transactions: 0 });
    try {
      await deps.chain.reach(snapshot.slot);
      /*- Asked before the lists are. So a listed transaction at or
          below this slot was final when it was listed. */
      const { slot } = await deps.chain.tip("finalized");
      const before = held.get(wallet);
      const past = await readWalletPast(
        {
          chain: deps.chain,
          transactions,
          program: snapshot.shape.program,
          stakePool: snapshot.shape.stakePool,
          rewardVaults,
          slots: deps.slots,
          maxPages: deps.history.maxPages,
          emptyRun: deps.history.emptyRun,
          maxTransactions: deps.history.transactionsKept,
        },
        {
          wallet,
          openNumbers: (snapshot.wallet?.receipts ?? []).map(
            ({ nonce }) => nonce,
          ),
          tell: (reached) => progress.set(wallet, reached),
          kept:
            before !== undefined && sameList(before.rewardVaults, rewardVaults)
              ? before.numbers
              : [],
          finalSlot: slot,
        },
      );
      const readAt = deps.now();
      /*- Held whatever becomes of the read: it is what final
          transactions tell, and it can only add to what is held. That
          can be more than the read began with, when a page handed over
          its copy meanwhile. */
      hold(
        wallet,
        withHeld(wallet, { rewardVaults, numbers: past.kept, readAt }),
      );
      tellRead(wallet, past, slot, readAt - began);
      return { past, readAt };
    } finally {
      progress.delete(wallet);
    }
  };

  const readsOf = (wallet: Address): Cached<PastRead, [SnapshotOf]> =>
    recentOf(
      reads,
      wallet,
      () =>
        cached(
          async (snapshotOf: SnapshotOf) => load(wallet, snapshotOf),
          deps.history.cacheMs,
          deps.now,
        ),
      deps.walletsKept,
      (read) => read.isReading(),
    );

  return {
    read: async (wallet, fresh, snapshotOf) =>
      readsOf(wallet).get(fresh, snapshotOf),
    progress: (wallet) => {
      const reached = progress.get(wallet);
      return {
        reading: reached !== undefined,
        numbers: reached?.numbers ?? 0,
        transactions: reached?.transactions ?? 0,
      };
    },
    forget: (wallet) => {
      reads.get(wallet)?.forget();
    },
    seed: (wallet, kept) => {
      const before = held.get(wallet)?.numbers ?? [];
      const next = withHeld(wallet, kept);
      const isMore = next.numbers.some(
        (number, at) => number !== (before[at] ?? null),
      );
      if (isMore) {
        hold(wallet, next);
        reads.get(wallet)?.forget();
      }
      return isMore;
    },
    kept: (wallet) => held.get(wallet) ?? null,
  };
}
