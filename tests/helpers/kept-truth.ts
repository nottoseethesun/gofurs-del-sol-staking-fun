/**
 * Test helper: what is true of a made-up chain (`kept-chain.ts`) at a
 * visit, worked out from the chain itself in the plainest way, for the
 * visits of `kept-visits.ts`.
 *
 * What the app tells of the pool and of the wallet, and what a browser
 * keeps of them, is compared with it here.
 *
 * @module
 */
import assert from "node:assert/strict";
import { dayOf, type PoolHistory } from "../../lib/staking/history.ts";
import type {
  KeptEdge,
  KeptPool,
  KeptStake,
  KeptWallet,
} from "../../lib/staking/kept-past.ts";
import type { PastStake } from "../../lib/staking/wallet-history.ts";
import type { PastRead } from "../../lib/staking/wallet-pasts.ts";
import { dummyAddress } from "./addresses.ts";
import {
  LOCKED_FOR,
  madeAt,
  type Landed,
  type MadeUpChain,
} from "./kept-chain.ts";
import { model } from "./staking-model.ts";

/** The past a browser keeps: the pool's and the wallet's. */
export interface Kept {
  /** The pool's; `null` when none is kept. */
  readonly pool: KeptPool | null;
  /** The wallet's; `null` when none is kept. */
  readonly wallet: KeptWallet | null;
}

/** Which of the two pasts a visit read to its end. */
export interface Ended {
  /** Whether the pool's was. */
  readonly pool: boolean;
  /** Whether the wallet's was. */
  readonly wallet: boolean;
}

/** The model pool's accounts, and its one wallet. */
export const AT = model();

/** The model pool's reward vaults, in the pool's order. */
export const VAULTS = [AT.tokenRewards, AT.solRewards];

/** Seconds in a day. */
const DAY_SECONDS = 86_400;

/**
 * The network's genesis hash.
 *
 * @returns A made-up address.
 */
export function genesis(): string {
  return dummyAddress(60);
}

/**
 * The place in a list some transactions reach.
 *
 * @param landed - The transactions, oldest first.
 * @returns The slot of the last, and each one in it; `null` for none.
 */
function edgeOf(landed: ReadonlyArray<Landed>): KeptEdge | null {
  const last = landed.at(-1);
  return last === undefined
    ? null
    : {
        slot: Number(last.slot),
        signatures: landed
          .filter(({ slot }) => slot === last.slot)
          .map(({ signature }) => signature)
          .sort(),
      };
}

/**
 * The stakes a stake number's transactions tell.
 *
 * @param landed - The number's transactions, oldest first.
 * @returns The stakes, oldest first, in their stored shape.
 */
function stakesOf(landed: ReadonlyArray<Landed>): ReadonlyArray<KeptStake> {
  const stakes: Array<KeptStake> = [];
  for (const { did, slot, signature } of landed) {
    const at = Number(madeAt(slot));
    if (did?.kind === "deposit") {
      stakes.push({
        amount: did.amount.toString(),
        lockup: LOCKED_FOR.toString(),
        from: at,
        by: signature,
        paid: VAULTS.map(() => "0"),
        claims: 0,
      });
      continue;
    }
    const open = did === null ? undefined : stakes.pop();
    if (did === null || open === undefined) {
      continue;
    }
    const paid = open.paid.map((sum, vault) =>
      (BigInt(sum) + (did.paid[vault] ?? 0n)).toString(),
    );
    stakes.push(
      did.kind === "claim"
        ? { ...open, paid, claims: open.claims + 1 }
        : { ...open, paid, to: at, end: signature },
    );
  }
  return stakes;
}

/**
 * The transactions of a stake number.
 *
 * @param landed - The transactions.
 * @param number - The stake number.
 * @returns Those that named it.
 */
export function ofNumber(
  landed: ReadonlyArray<Landed>,
  number: number,
): ReadonlyArray<Landed> {
  return landed.filter((each) => each.number === number);
}

/**
 * What a browser should keep of the pool's past.
 *
 * @param landed - The final transactions, oldest first.
 * @param at - When they were read.
 * @returns The stored shape; `null` for no transaction.
 */
function poolToKeep(
  landed: ReadonlyArray<Landed>,
  at: number,
): KeptPool | null {
  const edge = edgeOf(landed);
  const days = landed
    .filter(({ failed }) => !failed)
    .map(({ slot }) => Math.floor(Number(madeAt(slot)) / DAY_SECONDS));
  const from = days[0] ?? 0;
  const length = (days.at(-1) ?? from - 1) - from + 1;
  const counts = Array.from({ length }, () => 0);
  for (const day of days) {
    counts[day - from] = (counts[day - from] ?? 0) + 1;
  }
  return edge === null
    ? null
    : {
        genesis: genesis(),
        stakePool: AT.stakePool,
        at,
        edge,
        opened: Number(madeAt(landed[0]?.slot ?? 0n)),
        from,
        counts,
      };
}

/**
 * Sorts what an edge names. The order is the endpoint's own.
 *
 * @param kept - What holds the edge.
 * @returns It, with the edge's names sorted.
 */
function sorted<T extends { readonly edge: KeptEdge }>(kept: T): T {
  const { slot, signatures } = kept.edge;
  return { ...kept, edge: { slot, signatures: signatures.toSorted() } };
}

/**
 * The place a stake number's kept part reaches.
 *
 * @param kept - What is kept of the wallet; `null` for nothing.
 * @param number - The stake number.
 * @returns The place; `null` when the number has no part.
 */
export function edgeOfNumber(
  kept: KeptWallet | null,
  number: number,
): KeptEdge | null {
  return kept?.numbers.find((each) => each.number === number)?.edge ?? null;
}

/**
 * Compares a kept past with the truth: the pool's part, and each stake
 * number's, must tell of the chain just what is so up to the place the
 * part should reach.
 *
 * @param kept - The kept past.
 * @param chain - The chain.
 * @param ends - The slot each part should reach, by stake number, and
 *   the pool's under `null`. A part with none is not to be there.
 * @param whose - Whose kept past it is, for the message.
 */
export function compareKept(
  kept: Kept,
  chain: MadeUpChain,
  ends: ReadonlyMap<number | null, bigint | number | null>,
  whose: string,
): void {
  const upTo = (number: number | null): ReadonlyArray<Landed> => {
    const end = ends.get(number) ?? null;
    return end === null
      ? []
      : chain.past.filter((landed) => landed.slot <= end);
  };
  const { pool, wallet } = kept;
  assert.deepEqual(
    pool === null ? null : sorted(pool),
    poolToKeep(upTo(null), pool?.at ?? 0),
    `the pool's past, as ${whose} has it`,
  );
  for (const number of chain.receipts.keys()) {
    const part = wallet?.numbers.find((each) => each.number === number) ?? null;
    const landed = ofNumber(upTo(number), number);
    const edge = edgeOf(landed);
    assert.deepEqual(
      part === null ? null : sorted(part),
      edge === null ? null : { number, edge, stakes: stakesOf(landed) },
      `the past of stake number ${number}, as ${whose} has it`,
    );
  }
}

/**
 * The slot each part of a kept past reaches.
 *
 * @param kept - The kept past.
 * @param chain - The chain.
 * @returns The slot by stake number, and the pool's under `null`.
 */
export function endsOf(
  kept: Kept,
  chain: MadeUpChain,
): Map<number | null, number | null> {
  return new Map<number | null, number | null>([
    [null, kept.pool?.edge.slot ?? null],
    ...[...chain.receipts.keys()].map(
      (number) =>
        [number, edgeOfNumber(kept.wallet, number)?.slot ?? null] as const,
    ),
  ]);
}

/**
 * The slot each part should reach after a visit.
 *
 * @param before - What the app had before it read.
 * @param chain - The chain, with what the visit asked of it.
 * @param ended - Which pasts the visit read to their end. A past that
 *   was not stays as it was.
 * @returns The slot by stake number, and the pool's under `null`. The
 *   pool's part ends below the first transaction with no time. A stake
 *   number's moves over all that is final, or not at all: not when one
 *   of its transactions had no time, or no record.
 */
export function endsAfter(
  before: Kept,
  chain: MadeUpChain,
  ended: Ended,
): Map<number | null, bigint | number | null> {
  const ends = new Map<number | null, bigint | number | null>(
    endsOf(before, chain),
  );
  const final = chain.finalSlot();
  if (ended.pool) {
    const untimed = chain.past.find(({ slot }) => !chain.isTimed(slot));
    ends.set(
      null,
      untimed !== undefined && untimed.slot <= final
        ? untimed.slot - 1n
        : final,
    );
  }
  for (const number of ended.wallet ? chain.receipts.keys() : []) {
    const landed = ofNumber(chain.past, number);
    const isTold = lackedBy(landed, edgeOfNumber(before.wallet, number)).every(
      (each) =>
        each.did === null ||
        (!isUnrecorded(each, chain) &&
          (each.slot > final || chain.isTimed(each.slot))),
    );
    if (isTold) {
      ends.set(number, final);
    }
  }
  return ends;
}

/**
 * Tells whether a transaction was asked for at this visit in vain.
 *
 * @param landed - The transaction.
 * @param chain - The chain, with what the visit asked of it.
 * @returns Whether no endpoint had its record.
 */
export function isUnrecorded(landed: Landed, chain: MadeUpChain): boolean {
  return chain.isLacking(landed) && chain.read.includes(landed.signature);
}

/**
 * Writes a stake the app tells of in its stored shape, to compare it.
 *
 * @param stake - The stake.
 * @returns It, without its number and its receipt.
 */
function asKept(stake: PastStake): KeptStake {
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
 * Compares what the app tells of the pool with the truth: each
 * transaction whose time is known, counted under its day.
 *
 * @param history - The app's keeper of the pool's past.
 * @param chain - The chain.
 */
export function comparePool(
  history: Pick<PoolHistory, "activity">,
  chain: MadeUpChain,
): void {
  const days = new Map<string, number>();
  for (const { slot, failed } of chain.past) {
    if (!failed && chain.isTimed(slot)) {
      const day = dayOf(madeAt(slot));
      days.set(day, (days.get(day) ?? 0) + 1);
    }
  }
  assert.deepEqual(
    history.activity()?.days,
    [...days].map(([day, transactions]) => ({ day, transactions })),
    "the pool's transactions by day",
  );
}

/**
 * Compares what the app tells of the wallet with the truth.
 *
 * @param read - What the app tells.
 * @param chain - The chain, with what the visit asked of it.
 * @returns Whether it told all there is: each transaction of the
 *   wallet's stakes had its record and its time. When one had not, the
 *   app must say that its telling is not complete.
 */
export function compareWallet({ past }: PastRead, chain: MadeUpChain): boolean {
  const told = chain.past.every(
    (each) =>
      each.did === null ||
      (chain.isTimed(each.slot) && !isUnrecorded(each, chain)),
  );
  assert.equal(past.complete, told, "whether the wallet's past is complete");
  if (told) {
    for (const number of chain.receipts.keys()) {
      assert.deepEqual(
        past.stakes.filter(({ nonce }) => nonce === number).map(asKept),
        stakesOf(ofNumber(chain.past, number)),
        `the stakes of number ${number}`,
      );
    }
  }
  return told;
}

/**
 * The transactions of a list that a kept place in it does not cover.
 *
 * @param landed - The list's transactions, oldest first.
 * @param edge - The place; `null` for none.
 * @returns Those that are new, oldest first.
 */
export function lackedBy(
  landed: ReadonlyArray<Landed>,
  edge: KeptEdge | null,
): ReadonlyArray<Landed> {
  return landed.filter(
    ({ slot, signature }) =>
      edge === null ||
      slot > edge.slot ||
      (Number(slot) === edge.slot && !edge.signatures.includes(signature)),
  );
}
