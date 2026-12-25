/**
 * What the page's browser keeps of the chain's past, between one run
 * of the app and the next.
 *
 * The app writes no file, and holds what it reads only while it runs.
 * So the page keeps the final part of the past in its browser's local
 * storage, and hands it back when it opens. The app then reads only
 * what is newer. This module says what is kept, and turns it to and
 * from what the readers hold (`history.ts`, `wallet-history.ts`).
 *
 * - **Only what can no longer change is kept**: what the transactions
 *   of final slots tell. So a kept past stays true for as long as it
 *   is kept, and needs no date after which it is thrown away.
 * - **Only what was worked out is kept, never what it was worked out
 *   from.** A wallet's past is its stakes, with the place in each
 *   list where the reading stopped. The pool's past is a count for
 *   each day. No transaction is kept, and nothing that can be worked
 *   out again without the network, such as a receipt's address.
 * - **A kept past says what it is of**: the network, by its genesis
 *   hash, the stake pool, and for a wallet the pool's reward vaults,
 *   by which its payments are counted. One that is of anything else is
 *   not used.
 * - **A kept past is of one shape.** A value of any other shape is
 *   not read, mended or brought up to date: it counts as nothing kept,
 *   and the next reading replaces it (`kept-schema.ts`).
 * - **The browser's copy is a help, never an authority.** The app
 *   checks it like any request, and uses it only to draw the past. No
 *   transaction is built from it.
 *
 * @module
 */
import type { Address } from "@solana/kit";
import type { Edge } from "../chain/edge.ts";
import { receiptAddress } from "./addresses.ts";
import { dayOf, type ActivityDay, type PoolPast } from "./history.ts";
import type { NumberPast, PastStake } from "./wallet-history.ts";

/** Seconds in a day. */
const DAY_SECONDS = 86_400;

/** Milliseconds in a day. */
const DAY_MS = DAY_SECONDS * 1_000;

/** A place in an address's list of transactions, as it is kept. */
export interface KeptEdge {
  /** The newest final slot taken. */
  readonly slot: number;
  /** The transactions taken in that slot, the newest listed first. */
  readonly signatures: ReadonlyArray<string>;
}

/** The pool's past, as a browser keeps it. */
export interface KeptPool {
  /** The network's genesis hash. */
  readonly genesis: string;
  /** The stake pool. */
  readonly stakePool: string;
  /** When it was last brought up to date, in ms since 1970. */
  readonly at: number;
  /** How far the list of the pool's transactions was taken. */
  readonly edge: KeptEdge;
  /**
   * When the pool's first transaction was: seconds since 1970. It is
   * left out when the chain does not say.
   */
  readonly opened?: number;
  /** The first day counted, in days since 1970, in UTC. */
  readonly from: number;
  /** The final transactions of each day, from that day on. */
  readonly counts: ReadonlyArray<number>;
}

/** One stake, as a browser keeps it. */
export interface KeptStake {
  /** The tokens staked, in the token's smallest unit: digits only. */
  readonly amount: string;
  /** The lock-up asked for, in seconds: digits only. */
  readonly lockup: string;
  /** When it was made: seconds since 1970. */
  readonly from: number;
  /** The transaction that made it. */
  readonly by: string;
  /** When it was unstaked: seconds since 1970. Left out while it is open. */
  readonly to?: number;
  /** The transaction that unstaked it. Left out while it is open. */
  readonly end?: string;
  /** What it was paid from each reward vault: digits only. */
  readonly paid: ReadonlyArray<string>;
  /** How many transactions claimed its rewards, its unstake aside. */
  readonly claims: number;
}

/** One stake number's past, as a browser keeps it. */
export interface KeptNumber {
  /** The stake number. */
  readonly number: number;
  /** How far the list of the number's receipt was taken. */
  readonly edge: KeptEdge;
  /** The stakes the number has held, oldest first. */
  readonly stakes: ReadonlyArray<KeptStake>;
}

/** A wallet's past, as a browser keeps it. */
export interface KeptWallet {
  /** The network's genesis hash. */
  readonly genesis: string;
  /** The stake pool. */
  readonly stakePool: string;
  /** The pool's reward vaults, in the order `paid` is counted by. */
  readonly rewardVaults: ReadonlyArray<string>;
  /** The wallet. */
  readonly wallet: string;
  /** When it was last brought up to date, in ms since 1970. */
  readonly at: number;
  /**
   * The past of each stake number that has one to keep, in rising
   * order of the numbers.
   */
  readonly numbers: ReadonlyArray<KeptNumber>;
}

/** What the app holds of a wallet's past that can no longer change. */
export interface WalletKept {
  /** The pool's reward vaults when it was read, in the pool's order. */
  readonly rewardVaults: ReadonlyArray<string>;
  /** Each stake number's part, by number. */
  readonly numbers: ReadonlyArray<NumberPast | null>;
  /** When the wallet's past was last read, in ms since 1970. */
  readonly readAt: number;
}

/** Which pool, on which network, a kept past must be of. */
export interface KeptOf {
  /** The network's genesis hash. */
  readonly genesisHash: string;
  /** The stake pool. */
  readonly stakePool: string;
}

/** Which wallet's past, counted by which vaults, a kept past must be. */
export interface KeptWalletOf extends KeptOf {
  /** The stake pool. */
  readonly stakePool: Address;
  /** The staking program, which a receipt's address is worked out by. */
  readonly program: Address;
  /** The wallet. */
  readonly wallet: Address;
  /** The pool's reward vaults now, in the pool's order. */
  readonly rewardVaults: ReadonlyArray<string>;
}

/**
 * Tells whether two lists hold the same texts in the same order.
 *
 * @param one - A list.
 * @param other - Another.
 * @returns Whether they are alike.
 */
export function sameList(
  one: ReadonlyArray<string>,
  other: ReadonlyArray<string>,
): boolean {
  return (
    one.length === other.length && one.every((text, at) => text === other[at])
  );
}

/**
 * Numbers a day.
 *
 * @param day - The day, in UTC, as `YYYY-MM-DD`.
 * @returns The days from 1970 to it.
 */
function dayNumber(day: string): number {
  return Math.floor(Date.parse(`${day}T00:00:00Z`) / DAY_MS);
}

/**
 * Reads a kept moment that may be left out. The check of a kept past
 * lets `null` stand for a fact that is left out, so both are taken.
 *
 * @param seconds - The moment, in seconds since 1970, if it was kept.
 * @returns The moment; `null` when it was left out.
 */
function momentOf(seconds: number | null | undefined): bigint | null {
  return seconds === null || seconds === undefined ? null : BigInt(seconds);
}

/**
 * Writes an edge to keep.
 *
 * @param edge - The edge.
 * @returns It, with its slot as a plain number.
 */
function keptEdge(edge: Edge): KeptEdge {
  return { slot: Number(edge.slot), signatures: edge.signatures };
}

/**
 * Reads a kept edge.
 *
 * @param kept - The edge, as it was kept.
 * @returns The edge.
 */
function edgeOf(kept: KeptEdge): Edge {
  return { slot: BigInt(kept.slot), signatures: kept.signatures };
}

/**
 * Writes the final part of the pool's past to keep.
 *
 * @param past - The final part.
 * @param of - The network and the pool.
 * @returns What a browser keeps.
 */
export function keptPoolOf(past: PoolPast, of: KeptOf): KeptPool {
  const numbered = past.days.map(
    ({ day, transactions }) => [dayNumber(day), transactions] as const,
  );
  const from = numbered[0]?.[0] ?? 0;
  const through = numbered.at(-1)?.[0] ?? from - 1;
  const counts = Array.from({ length: through - from + 1 }, () => 0);
  for (const [day, transactions] of numbered) {
    counts[day - from] = transactions;
  }
  return {
    genesis: of.genesisHash,
    stakePool: of.stakePool,
    at: past.readAt,
    edge: keptEdge(past.edge),
    ...(past.openedAt === null ? {} : { opened: Number(past.openedAt) }),
    from,
    counts,
  };
}

/**
 * Reads the pool's past as a browser kept it.
 *
 * @param kept - What was kept, already checked for its shape.
 * @param of - The network and the pool it must be of.
 * @returns The final part; `null` when it is of another network or
 *   another pool.
 */
export function poolPastOf(kept: KeptPool, of: KeptOf): PoolPast | null {
  if (kept.genesis !== of.genesisHash || kept.stakePool !== of.stakePool) {
    return null;
  }
  const days: Array<ActivityDay> = [];
  kept.counts.forEach((transactions, at) => {
    if (transactions > 0) {
      days.push({
        day: dayOf(BigInt((kept.from + at) * DAY_SECONDS)),
        transactions,
      });
    }
  });
  return {
    edge: edgeOf(kept.edge),
    openedAt: momentOf(kept.opened),
    days,
    readAt: kept.at,
  };
}

/**
 * Writes a stake to keep.
 *
 * @param stake - The stake.
 * @returns It, without what its number and wallet say already.
 */
function keptStake(stake: PastStake): KeptStake {
  return {
    amount: stake.amount.toString(),
    lockup: stake.lockupDuration.toString(),
    from: Number(stake.depositedAt),
    by: stake.depositSignature,
    ...(stake.endedAt === null ? {} : { to: Number(stake.endedAt) }),
    ...(stake.withdrawSignature === null
      ? {}
      : { end: stake.withdrawSignature }),
    paid: stake.paid.map((amount) => amount.toString()),
    claims: stake.claims,
  };
}

/**
 * Writes what the app holds of a wallet's past to keep.
 *
 * @param wallet - The wallet.
 * @param held - What the app holds.
 * @param of - The network and the pool.
 * @returns What a browser keeps; `null` when no stake number has
 *   anything final, so that there is nothing worth keeping.
 */
export function keptWalletOf(
  wallet: string,
  held: WalletKept,
  of: KeptOf,
): KeptWallet | null {
  if (held.numbers.every((number) => number === null)) {
    return null;
  }
  return {
    genesis: of.genesisHash,
    stakePool: of.stakePool,
    rewardVaults: held.rewardVaults,
    wallet,
    at: held.readAt,
    numbers: held.numbers.flatMap((number, nonce) =>
      number === null
        ? []
        : [
            {
              number: nonce,
              edge: keptEdge(number.edge),
              stakes: number.stakes.map(keptStake),
            },
          ],
    ),
  };
}

/**
 * Tells whether a wallet's kept numbers hold together: the numbers
 * rise, each stake is paid by every vault, an ended stake names its
 * unstake, and only a number's last stake is open.
 *
 * @param numbers - The numbers, as they were kept.
 * @param vaults - How many reward vaults the pool has.
 * @returns Whether they do.
 */
function holdTogether(
  numbers: ReadonlyArray<KeptNumber>,
  vaults: number,
): boolean {
  return numbers.every(
    ({ number, stakes }, place) =>
      number > (numbers[place - 1]?.number ?? -1) &&
      stakes.every(
        (stake, at) =>
          stake.paid.length === vaults &&
          (momentOf(stake.to) === null) === ((stake.end ?? null) === null) &&
          (momentOf(stake.to) !== null || at === stakes.length - 1),
      ),
  );
}

/**
 * Reads one stake number's past as a browser kept it.
 *
 * @param kept - The number's past, as it was kept.
 * @param of - The pool and the wallet.
 * @returns The number's part.
 */
async function numberPastOf(
  kept: KeptNumber,
  of: KeptWalletOf,
): Promise<NumberPast> {
  const nonce = kept.number;
  const receipt = await receiptAddress(
    of.program,
    of.wallet,
    of.stakePool,
    nonce,
  );
  return {
    edge: edgeOf(kept.edge),
    stakes: kept.stakes.map((stake): PastStake => ({
      nonce,
      receipt,
      amount: BigInt(stake.amount),
      lockupDuration: BigInt(stake.lockup),
      depositedAt: BigInt(stake.from),
      depositSignature: stake.by,
      endedAt: momentOf(stake.to),
      withdrawSignature: stake.end ?? null,
      paid: stake.paid.map((amount) => BigInt(amount)),
      claims: stake.claims,
    })),
  };
}

/**
 * Reads a wallet's past as a browser kept it.
 *
 * @param kept - What was kept, already checked for its shape.
 * @param of - The network, the pool, the wallet and the pool's reward
 *   vaults it must be of.
 * @returns What the app holds of it; `null` when it is of anything
 *   else, or does not hold together.
 */
export async function walletKeptOf(
  kept: KeptWallet,
  of: KeptWalletOf,
): Promise<WalletKept | null> {
  const fits =
    kept.genesis === of.genesisHash &&
    kept.stakePool === of.stakePool &&
    kept.wallet === of.wallet &&
    sameList(kept.rewardVaults, of.rewardVaults) &&
    holdTogether(kept.numbers, of.rewardVaults.length);
  if (!fits) {
    return null;
  }
  const numbers: Array<NumberPast | null> = Array.from(
    { length: (kept.numbers.at(-1)?.number ?? -1) + 1 },
    () => null,
  );
  for (const number of kept.numbers) {
    numbers[number.number] = await numberPastOf(number, of);
  }
  return { rewardVaults: kept.rewardVaults, numbers, readAt: kept.at };
}
