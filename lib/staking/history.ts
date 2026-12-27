/**
 * What the chain's past says of the pool: when its first transaction
 * was, and how many transactions named it on each day.
 *
 * Most figures the app shows are read from what the chain holds now.
 * These cannot be: an account does not say when it was made, or how
 * often it was used. So the app lists the transactions that named the
 * pool, newest first (`lib/chain/past-list.ts`). A wallet's own past
 * stakes are read in `wallet-history.ts`.
 *
 * - **The pool's past is listed once**, back to the pool's first
 *   transaction, which the settings name, and kept. That transaction's
 *   time is when the pool opened. Each successful transaction is
 *   counted under its day, in UTC: the Stats section's activity map is
 *   drawn from the counts.
 * - **Afterward only what is new is listed**: the transactions above
 *   the edge, which is the newest final place the count has taken
 *   (`lib/chain/edge.ts`). Those above the edge are listed again at
 *   each reading, since an endpoint may tell of a new slot before it
 *   has the whole of it. The latest reading alone says which they are.
 * - **A reading counts whole, or not at all.** One that fails part of
 *   the way changes nothing, and the next is made from the edge again.
 * - **A list says when, and not what.** It gives a transaction's time
 *   and whether it failed, and not what it did. So a day's count is of
 *   stakes, claims and unstakes together, with the few transactions
 *   the pool's authority made.
 * - **A transaction can be listed before its time is known.** An
 *   endpoint may list one some seconds before it knows when the block
 *   was made. With no time it has no day. So it is not counted yet, and
 *   the edge stays below it: each reading lists it again, until an
 *   endpoint tells its time.
 * - **What is final can be kept elsewhere.** A transaction in a slot
 *   the network has made final can no longer change. So the keeper
 *   gives out the counts of what the edge covers, with the edge. It
 *   takes such counts back where they reach further than its own, and
 *   lists only what is newer. So the page's browser can hold them
 *   between one run of the app and the next (`kept-past.ts`).
 *
 * @module
 */
import type { Address } from "@solana/kit";
import type { ChainClient, SignatureInfo } from "../chain/chain-client.ts";
import { cached } from "../cached.ts";
import { edgeAfter, type Edge } from "../chain/edge.ts";
import { listNewer } from "../chain/past-list.ts";
import { messageOf } from "../error-message.ts";
import type { Log } from "../log/log.ts";
import { PastListEndedError, RpcStoppedError } from "../rpc/rpc-errors.ts";
import { further, type Reaching } from "./kept-join.ts";

/** The part of the chain client the reads of the pool's past use. */
export type HistoryReader = Pick<ChainClient, "signatures" | "tip">;

/** A day, and how many transactions named the pool on it. */
export interface ActivityDay {
  /** The day, in UTC, as `YYYY-MM-DD`. */
  readonly day: string;
  /** The successful transactions that named the pool on it. */
  readonly transactions: number;
}

/** The pool's transactions, counted by day. */
export interface PoolActivity {
  /** Each day that had a transaction, oldest first. */
  readonly days: ReadonlyArray<ActivityDay>;
  /** The first day the count covers, in UTC, as `YYYY-MM-DD`. */
  readonly from: string;
  /** The last day the count covers. */
  readonly to: string;
  /** Whether the count reaches back to the pool's first transaction. */
  readonly complete: boolean;
  /**
   * When the reading that last brought the count up to date began, in
   * ms since 1970. A transaction that landed after it can be missing.
   */
  readonly readAt: number;
}

/** The part of the pool's past that can no longer change. */
export interface PoolPast {
  /** How far the list of the pool's transactions was taken, for good. */
  readonly edge: Edge;
  /** When the pool's first transaction was: seconds since 1970. */
  readonly openedAt: bigint;
  /** Each day that had a final transaction, oldest first. */
  readonly days: ReadonlyArray<ActivityDay>;
  /** When the reading that last brought it up to date began, as above. */
  readonly readAt: number;
}

/** What the keeper of the pool's past uses. */
export interface PoolHistoryDeps {
  /** The chain client. */
  readonly chain: HistoryReader;
  /** The stake pool. */
  readonly stakePool: Address;
  /** The pool's first transaction. */
  readonly firstTransaction: string;
  /** The most pages of an account's past that are read. */
  readonly maxPages: number;
  /** How long after a failed read it is tried again, in ms. */
  readonly retryMs: number;
  /** The log. */
  readonly log: Log;
  /** The time, in milliseconds; tests pass their own. */
  readonly now?: () => number;
}

/** What the app has learned from the chain's past, and keeps. */
export interface PoolHistory {
  /**
   * When the pool's first transaction was: seconds since 1970; `null`
   * while it is not known. This never waits, and it never starts the
   * first reading: `catchUp` does. After a reading that failed, a call
   * makes it again in the background, and a later call has its answer.
   */
  readonly openedAt: () => bigint | null;
  /**
   * The pool's transactions by day, as last brought up to date; `null`
   * until the pool's past has been read once.
   */
  readonly activity: () => PoolActivity | null;
  /**
   * Brings the pool's past up to date with this ask: lists what is new,
   * or all of it when nothing has been read. A reading under way may
   * have made its list before what the ask is to show. So the calls
   * made meanwhile wait for it, and share the one that follows
   * (`lib/cached.ts`). It never rejects: a failure is logged, and the
   * next call tries again.
   */
  readonly catchUp: () => Promise<void>;
  /** Settles once the readings asked for so far have ended. */
  readonly settled: () => Promise<void>;
  /**
   * Takes the final part of the pool's past as it was kept elsewhere,
   * when it reaches further than what the keeper holds. A keeper that
   * is reading takes nothing.
   *
   * @param past - The final part, as {@link PoolHistory.kept} gave it.
   * @returns Whether it was taken.
   */
  readonly seed: (past: PoolPast) => boolean;
  /**
   * The final part of the pool's past, to keep elsewhere; `null` when
   * the count does not reach back to the pool's first transaction.
   */
  readonly kept: () => PoolPast | null;
}

/**
 * Names the UTC day of a moment.
 *
 * @param seconds - The moment, in seconds since 1970.
 * @returns The day, as `YYYY-MM-DD`.
 */
export function dayOf(seconds: bigint): string {
  return new Date(Number(seconds) * 1_000).toISOString().slice(0, 10);
}

/** The pool's past, as far as it has been read. */
interface PoolLog {
  /** When the pool opened; `null` while that is not known. */
  readonly opened: () => bigint | null;
  /** The counts by day, as of a moment. */
  readonly activity: (readAt: number) => PoolActivity;
  /** Lists what is new, and counts it; rejects on a failure. */
  readonly read: () => Promise<Reading>;
  /** The final part, as of a moment; `null` while it is not whole. */
  readonly kept: (readAt: number) => PoolPast | null;
  /** Takes a final part kept elsewhere, if it reaches further. */
  readonly seed: (past: PoolPast) => boolean;
}

/** What one reading of the pool's past found, for the log. */
interface Reading {
  /** How many transactions it listed that the one before it did not. */
  readonly added: number;
  /** How many of those listed have no time yet. */
  readonly untimed: number;
  /** The newest slot the network had made final. */
  readonly finalSlot: bigint;
}

/**
 * Adds transactions to counts by day.
 *
 * @param days - The counts so far.
 * @param entries - The transactions. A failed one, and one with no time
 *   yet, adds nothing.
 * @returns The counts with them.
 */
function withCounted(
  days: ReadonlyMap<string, number>,
  entries: ReadonlyArray<SignatureInfo>,
): ReadonlyMap<string, number> {
  const sum = new Map(days);
  for (const { failed, blockTime } of entries) {
    if (!failed && blockTime !== null) {
      const day = dayOf(blockTime);
      sum.set(day, (sum.get(day) ?? 0) + 1);
    }
  }
  return sum;
}

/**
 * Finds the slot up to which a list can be counted for good.
 *
 * @param entries - The listed transactions.
 * @param finalSlot - The newest slot the network has made final.
 * @returns That slot, or a lower one: the last below every transaction
 *   that has no time yet.
 */
function goodUpTo(
  entries: ReadonlyArray<SignatureInfo>,
  finalSlot: bigint,
): bigint {
  return entries
    .filter(({ blockTime }) => blockTime === null)
    .reduce((up, { slot }) => (slot <= up ? slot - 1n : up), finalSlot);
}

/**
 * Writes counts by day as a list.
 *
 * @param days - The counts.
 * @returns Each day, oldest first.
 */
function daysOf(days: ReadonlyMap<string, number>): ReadonlyArray<ActivityDay> {
  return [...days]
    .sort(([one], [other]) => (one < other ? -1 : 1))
    .map(([day, transactions]) => ({ day, transactions }));
}

/**
 * Reads the pool's past and counts it by day.
 *
 * @param deps - The chain client, the pool, and the most pages.
 * @returns The log, with nothing read yet.
 */
function poolLog(
  deps: Pick<
    PoolHistoryDeps,
    "chain" | "stakePool" | "firstTransaction" | "maxPages" | "log"
  >,
): PoolLog {
  /*- How far the list is taken for good, and the counts of what that
      covers: this run of the app counted it, or an earlier one did. */
  let edge: Edge | null = null;
  let settled: ReadonlyMap<string, number> = new Map();
  /*- What the latest reading listed above the edge. */
  let above: ReadonlyArray<SignatureInfo> = [];
  let opened: bigint | null = null;
  /*- Whether the counts reach back to the pool's first transaction. */
  let complete = false;

  /** Takes a whole reading, in one step with no wait in it. */
  const take = (
    entries: ReadonlyArray<SignatureInfo>,
    finalSlot: bigint,
  ): Reading => {
    const known = new Set(above.map(({ signature }) => signature));
    const upTo = goodUpTo(entries, finalSlot);
    settled = withCounted(
      settled,
      entries.filter(({ slot }) => slot <= upTo),
    );
    edge = edgeAfter(edge, entries, upTo);
    above = entries.filter(({ slot }) => slot > upTo);
    return {
      added: entries.filter(({ signature }) => !known.has(signature)).length,
      untimed: above.filter(({ blockTime }) => blockTime === null).length,
      finalSlot,
    };
  };

  return {
    opened: () => opened,
    activity: (readAt) => {
      const days = daysOf(withCounted(settled, above));
      const today = dayOf(BigInt(Math.floor(readAt / 1_000)));
      return {
        days,
        from: opened === null ? (days[0]?.day ?? today) : dayOf(opened),
        to: today,
        complete,
        readAt,
      };
    },
    read: async () => {
      /*- Asked before the list is. So a listed transaction at or below
          this slot was final when it was listed. */
      const { slot } = await deps.chain.tip("finalized");
      const { entries, whole } = await listNewer(deps.chain, {
        address: deps.stakePool,
        edge,
        first: deps.firstTransaction,
        maxPages: deps.maxPages,
      });
      if (edge !== null && !whole) {
        throw new Error(
          `the pool has more than ${deps.maxPages} pages of transactions ` +
            "newer than the ones counted (`pages` in history.json)",
        );
      }
      if (edge === null) {
        complete = whole;
        opened =
          entries.find(({ signature }) => signature === deps.firstTransaction)
            ?.blockTime ?? null;
        if (!whole) {
          deps.log.warn(
            `[history] the pool's past is longer than ${deps.maxPages} ` +
              "pages: when the pool opened is not known, and the " +
              "activity map starts where the reading stopped",
          );
        }
      }
      return take(entries, slot);
    },
    kept: (readAt) =>
      !complete || edge === null || opened === null
        ? null
        : { edge, openedAt: opened, days: daysOf(settled), readAt },
    seed: (past) => {
      const isFurther =
        !complete ||
        edge === null ||
        further<Reaching>({ edge }, past) === past;
      if (!isFurther || past.edge.signatures.length === 0) {
        return false;
      }
      edge = past.edge;
      settled = new Map(
        past.days.map(({ day, transactions }) => [day, transactions]),
      );
      above = [];
      opened = past.openedAt;
      complete = true;
      return true;
    },
  };
}

/**
 * Keeps what the chain's past says, so that each fact is read once.
 * What it keeps cannot change: a transaction that is part of the chain
 * stays part of it. Only newer transactions are added.
 *
 * @param deps - The chain client, the pool, and the limits of a read.
 * @returns The keeper. It reads nothing until it is first asked.
 */
export function createPoolHistory(deps: PoolHistoryDeps): PoolHistory {
  const now = deps.now ?? Date.now;
  const log = poolLog(deps);
  let readAt: number | null = null;
  let isReading = false;
  /*- When the latest reading failed; `null` when it did not. */
  let failedAt: number | null = null;
  /*- The failure last logged. A failure that repeats is logged once,
      until a read succeeds. */
  let said = "";

  const read = async (): Promise<void> => {
    const began = now();
    isReading = true;
    try {
      const { added, untimed, finalSlot } = await log.read();
      readAt = began;
      const line =
        `[history] the past of pool= ${deps.stakePool}: ${added} ` +
        `transactions more, final up to slot ${finalSlot}, without their ` +
        `time yet= ${untimed}, read in ${now() - began} ms`;
      if (added > 0) {
        deps.log.info(line);
      } else {
        deps.log.verbose(line);
      }
      failedAt = null;
      said = "";
    } catch (error) {
      failedAt = now();
      const line = `[history] could not read the pool's past: ${messageOf(error)}`;
      if (
        error instanceof RpcStoppedError ||
        error instanceof PastListEndedError
      ) {
        /*- The app is stopping, or the person has set another list of
            providers. Neither is trouble. */
        deps.log.verbose(line);
      } else if (line !== said) {
        said = line;
        deps.log.warn(line);
      }
    } finally {
      isReading = false;
    }
  };

  /*- One reading at a time, and none is kept: what it found is above. */
  const readings = cached(read, 0, now);
  let asked: Promise<void> = Promise.resolve();
  const catchUp = async (): Promise<void> => {
    asked = readings.get(true);
    return asked;
  };

  return {
    /*- The first reading is started by `catchUp` alone, which the read
        of the Stats figures calls. A page hands over what its browser
        kept before it asks for those figures. So the app never starts
        the long first reading on its own, ahead of the page that may
        spare it. */
    openedAt: () => {
      if (!isReading && failedAt !== null && now() - failedAt >= deps.retryMs) {
        void catchUp();
      }
      return log.opened();
    },
    activity: () => (readAt === null ? null : log.activity(readAt)),
    catchUp,
    settled: async () => asked,
    /*- One step with no wait in it. A reading under way lists what is
        newer than the edge it began with, and would be counted on top
        of what was taken here. So nothing is taken while one runs. */
    seed: (past) => {
      if (isReading || !log.seed(past)) {
        return false;
      }
      /*- A moment still to come was written by a clock that was wrong. */
      readAt = Math.min(past.readAt, now());
      return true;
    },
    kept: () => (readAt === null ? null : log.kept(readAt)),
  };
}
