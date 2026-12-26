/**
 * What the chain's past says of the pool: when its first transaction
 * was, and how many transactions named it on each day.
 *
 * Most figures the app shows are read from what the chain holds now.
 * These cannot be: an account does not say when it was made, or how
 * often it was used. So the app lists the transactions that named the
 * pool, newest first, a page at a time (`ChainClient.signatures`).
 * A wallet's own past stakes are read in `wallet-history.ts`.
 *
 * - **The pool's past is listed once**, back to the pool's first
 *   transaction, and kept. The oldest transaction's time is when the
 *   pool opened. Each successful transaction is counted under its day,
 *   in UTC: the Stats section's activity map is drawn from the counts.
 * - **Afterward only what is new is listed**: the transactions newer
 *   than the newest one kept. A transaction is counted once, whatever
 *   the pages hold, since the keeper remembers every signature it has
 *   counted.
 * - **A list says when, and not what.** It gives a transaction's time
 *   and whether it failed, and not what it did. So a day's count is of
 *   stakes, claims and unstakes together, with the few transactions
 *   the pool's authority made.
 * - **What is final can be kept elsewhere.** A transaction in a slot
 *   the network has made final can no longer change. Once the list
 *   reaches back to the pool's first transaction, the keeper gives out
 *   the counts of the final transactions, with its place in the list
 *   (`lib/chain/edge.ts`). A keeper that has read nothing takes such
 *   counts back, and lists only what is newer. So the page's browser
 *   can hold them between one run of the app and the next
 *   (`kept-past.ts`).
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
import { messageOf } from "../error-message.ts";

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
  /** When the count was last brought up to date, in ms since 1970. */
  readonly readAt: number;
}

/** The part of the pool's past that can no longer change. */
export interface PoolPast {
  /** How far the list of the pool's transactions was taken, for good. */
  readonly edge: Edge;
  /**
   * When the pool's first transaction was: seconds since 1970; `null`
   * when the chain does not say.
   */
  readonly openedAt: bigint | null;
  /** Each day that had a final transaction, oldest first. */
  readonly days: ReadonlyArray<ActivityDay>;
  /** When the pool's past was last brought up to date, in ms since 1970. */
  readonly readAt: number;
}

/** What the keeper of the pool's past uses. */
export interface PoolHistoryDeps {
  /** The chain client. */
  readonly chain: HistoryReader;
  /** The stake pool. */
  readonly stakePool: Address;
  /** The most pages of an account's past that are read. */
  readonly maxPages: number;
  /** How long after a failed read it is tried again, in ms. */
  readonly retryMs: number;
  /** Writes one line to the log. */
  readonly log: (line: string) => void;
  /** The time, in milliseconds; tests pass their own. */
  readonly now?: () => number;
}

/** What the app has learned from the chain's past, and keeps. */
export interface PoolHistory {
  /**
   * When the pool's first transaction was: seconds since 1970; `null`
   * while it is not known. This never waits, and it never starts the
   * first reading: `catchUp` does. Once that has been started, a call
   * goes on in the background with a reading that failed or stopped
   * short, and a later call has its answer.
   */
  readonly openedAt: () => bigint | null;
  /**
   * The pool's transactions by day, as last brought up to date; `null`
   * until the pool's past has been read once.
   */
  readonly activity: () => PoolActivity | null;
  /**
   * Brings the pool's past up to date: lists what is new, and goes on
   * with the first reading if it has not reached the pool's first
   * transaction. Calls made while one is under way share it. It never
   * rejects: a failure is logged, and the next call tries again.
   */
  readonly catchUp: () => Promise<void>;
  /** Settles once the reading under way, if any, has ended. */
  readonly settled: () => Promise<void>;
  /**
   * Takes the final part of the pool's past as it was kept elsewhere.
   * It is taken only by a keeper that has read nothing and is reading
   * nothing: what the keeper read itself is never replaced.
   *
   * @param past - The final part, as {@link PoolHistory.kept} gave it.
   * @returns Whether it was taken.
   */
  readonly seed: (past: PoolPast) => boolean;
  /**
   * The final part of the pool's past, to keep elsewhere; `null` until
   * the list reaches back to the pool's first transaction.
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
  /** When the pool opened; `null` while the reading has not got there. */
  readonly opened: () => bigint | null;
  /** Whether the first reading can still go further back. */
  readonly unfinished: () => boolean;
  /** The counts by day, as of a moment. */
  readonly activity: (readAt: number) => PoolActivity;
  /** Lists what is new, then goes further back; rejects on a failure. */
  readonly read: () => Promise<void>;
  /** The final part, as of a moment; `null` while it is not whole. */
  readonly kept: (readAt: number) => PoolPast | null;
  /** Takes a final part kept elsewhere; `false` once anything was read. */
  readonly seed: (past: PoolPast) => boolean;
}

/**
 * Adds a transaction to the counts by day, or takes it out again.
 *
 * @param days - The counts.
 * @param entry - The transaction. A failed one, and one the chain
 *   gives no time for, changes nothing.
 * @param by - 1 to add it, -1 to take it out.
 */
function tally(
  days: Map<string, number>,
  entry: SignatureInfo,
  by: 1 | -1,
): void {
  if (entry.failed || entry.blockTime === null) {
    return;
  }
  const day = dayOf(entry.blockTime);
  const sum = (days.get(day) ?? 0) + by;
  if (sum > 0) {
    days.set(day, sum);
  } else {
    days.delete(day);
  }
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
  deps: Pick<PoolHistoryDeps, "chain" | "stakePool" | "maxPages" | "log">,
): PoolLog {
  /*- Every signature counted since the app started, so that none is
      counted twice, whatever a page holds. */
  const counted = new Set<string>();
  const perDay = new Map<string, number>();
  /*- Counted, and not final when last looked at. */
  let waiting: Array<SignatureInfo> = [];
  /*- How far the list is taken for good: what the edge covers is
      counted, whether this run of the app counted it or an earlier
      one did. */
  let edge: Edge | null = null;
  let newest: string | null = null;
  /*- Where the first reading goes on from, and that transaction's
      time: once the reading is over, when the pool opened. */
  let oldest: string | null = null;
  let first: bigint | null = null;
  let reachedStart = false;
  let pagesBack = 0;

  const count = (entry: SignatureInfo): void => {
    if (counted.has(entry.signature)) {
      return;
    }
    counted.add(entry.signature);
    tally(perDay, entry, 1);
    waiting.push(entry);
  };

  /** Moves the edge over what has become final. */
  const settle = (finalSlot: bigint): void => {
    const newestFirst = waiting.toSorted((one, other) =>
      one.slot === other.slot ? 0 : one.slot < other.slot ? 1 : -1,
    );
    edge = edgeAfter(edge, newestFirst, finalSlot);
    waiting = waiting.filter((entry) => entry.slot > finalSlot);
  };

  /** Lists the transactions newer than the newest one kept. */
  const readNewer = async (): Promise<void> => {
    /*- Before the first reading there is none to be newer than, and
        that reading lists from the top itself. A first reading that
        found the pool with no transaction at all kept none either:
        every transaction listed since is new, down to the pool's
        first. */
    if (newest === null && !reachedStart) {
      return;
    }
    const wasEmpty = newest === null;
    const fresh: Array<SignatureInfo> = [];
    let before: string | null = null;
    let reached = false;
    for (let page = 0; page < deps.maxPages && !reached; page += 1) {
      const listed = await deps.chain.signatures(deps.stakePool, {
        before,
        until: newest,
      });
      fresh.push(...listed);
      /*- The list ends at the newest transaction kept. An endpoint
          that does not know that one lists on, so a transaction below
          the edge ends it too. */
      reached =
        listed.length < SIGNATURES_PER_READ ||
        listed.some((entry) => isBelow(edge, entry));
      before = listed.at(-1)?.signature ?? null;
    }
    if (!reached) {
      throw new Error(
        `the pool has more than ${deps.maxPages} pages of transactions ` +
          "newer than the ones counted (`pages` in history.json)",
      );
    }
    /*- Counted only now, with every page in hand. A read that fails
        part of the way counts nothing, and is made again whole. */
    fresh.filter((entry) => !isTaken(edge, entry)).forEach(count);
    if (wasEmpty) {
      first = fresh.at(-1)?.blockTime ?? first;
    }
    newest = fresh[0]?.signature ?? newest;
  };

  /** Goes on with the first reading, toward the pool's first transaction. */
  const readBack = async (): Promise<void> => {
    while (!reachedStart && pagesBack < deps.maxPages) {
      const listed = await deps.chain.signatures(deps.stakePool, {
        before: oldest,
        until: null,
      });
      /*- One step with no wait in it: the page is counted and the
          place is moved together. A later failure goes on from here,
          and counts no page twice. */
      pagesBack += 1;
      listed.forEach(count);
      newest ??= listed[0]?.signature ?? null;
      const last = listed.at(-1);
      if (last !== undefined) {
        oldest = last.signature;
        first = last.blockTime;
      }
      reachedStart = listed.length < SIGNATURES_PER_READ;
      if (!reachedStart && pagesBack === deps.maxPages) {
        deps.log(
          `[history] the pool's past is longer than ${deps.maxPages} ` +
            "pages: when the pool opened is not known, and the " +
            "activity map starts where the reading stopped",
        );
      }
    }
  };

  return {
    opened: () => (reachedStart ? first : null),
    unfinished: () => !reachedStart && pagesBack < deps.maxPages,
    activity: (readAt) => {
      const today = dayOf(BigInt(Math.floor(readAt / 1_000)));
      return {
        days: daysOf(perDay),
        from: first === null ? today : dayOf(first),
        to: today,
        complete: reachedStart,
        readAt,
      };
    },
    read: async () => {
      /*- Asked before the lists are. So a listed transaction at or
          below this slot was final when it was listed. */
      const { slot } = await deps.chain.tip("finalized");
      await readNewer();
      await readBack();
      settle(slot);
    },
    kept: (readAt) => {
      if (!reachedStart || edge === null) {
        return null;
      }
      const final = new Map(perDay);
      for (const entry of waiting) {
        tally(final, entry, -1);
      }
      return { edge, openedAt: first, days: daysOf(final), readAt };
    },
    seed: (past) => {
      const [latest] = past.edge.signatures;
      if (newest !== null || pagesBack > 0 || latest === undefined) {
        return false;
      }
      for (const { day, transactions } of past.days) {
        perDay.set(day, transactions);
      }
      edge = past.edge;
      newest = latest;
      first = past.openedAt;
      reachedStart = true;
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
  let reading: Promise<void> | null = null;
  let failedAt = Number.NEGATIVE_INFINITY;
  /*- The failure last logged. A failure that repeats is logged once,
      until a read succeeds. */
  let said = "";
  /*- Whether a reading was ever started. The first is started by
      `catchUp` alone, which the read of the Stats figures calls. A
      page hands over what its browser kept before it asks for those
      figures, and a past handed over is taken only while nothing has
      been read. So the app never starts the long first reading on its
      own, ahead of the page that may spare it. */
  let started = false;

  const read = async (): Promise<void> => {
    try {
      await log.read();
      readAt = now();
      failedAt = Number.NEGATIVE_INFINITY;
      said = "";
    } catch (error) {
      failedAt = now();
      const line = `[history] could not read the pool's past: ${messageOf(error)}`;
      if (line !== said) {
        said = line;
        deps.log(line);
      }
    }
  };

  const catchUp = async (): Promise<void> => {
    started = true;
    reading ??= read().finally(() => {
      reading = null;
    });
    return reading;
  };

  return {
    openedAt: () => {
      if (
        started &&
        log.unfinished() &&
        reading === null &&
        now() - failedAt >= deps.retryMs
      ) {
        void catchUp();
      }
      return log.opened();
    },
    activity: () => (readAt === null ? null : log.activity(readAt)),
    catchUp,
    settled: async () => {
      await reading;
    },
    /*- One step with no wait in it. A reading under way has asked for
        its first page already, and would count it on top of what was
        taken here. So nothing is taken while one runs. */
    seed: (past) => {
      if (reading !== null || !log.seed(past)) {
        return false;
      }
      readAt = past.readAt;
      return true;
    },
    kept: () => (readAt === null ? null : log.kept(readAt)),
  };
}
