/**
 * Test helper: a made-up chain whose past goes on by chance, for the
 * test that reads it at one visit after another
 * (`tests/kept-past-visits.test.ts`).
 *
 * The chain holds the transactions of one pool, in slots. Some are
 * another wallet's, and are in the pool's list alone. The rest are the
 * test's own wallet's: each names one of its stake numbers, and is in
 * that number's list too. A number is staked, claimed from, unstaked
 * and staked again, as the staking program allows. Now and then a
 * transaction fails, a slot holds several, or more than a page of them
 * arrives at once.
 *
 * What is said of the chain differs from one visit to the next, and
 * within one, as it does among real endpoints: see {@link Endpoint}
 * and {@link Visit}. A slot's time may not be known at the visit that
 * first lists it, nor at the next few, though the slot be final. At
 * some visits no endpoint has the record of every transaction.
 *
 * Chance is a row of numbers worked out from a seed ({@link diceOf}).
 * So one seed always tells the same story, and a test that fails can
 * be run again.
 *
 * @module
 */
import { getBase58Decoder, type Address } from "@solana/kit";
import {
  FEWEST_PER_READ,
  SIGNATURES_PER_READ,
  type SignatureInfo,
} from "../../lib/chain/chain-client.ts";
import type { PastReads } from "../../lib/chain/past-chain.ts";
import type {
  PastCall,
  PastTransaction,
} from "../../lib/chain/past-transaction.ts";
import { receiptAddress } from "../../lib/staking/addresses.ts";
import {
  claimCall,
  depositCall,
  pastOf,
  transferFrom,
  withdrawCall,
  type PastAbout,
} from "./service-past.ts";

/** Gives a whole number from 0 up to the one named, that one left out. */
export type Dice = (below: number) => number;

/** Whose past the chain holds. */
export interface ChainOwner {
  /** The staking program. */
  readonly program: Address;
  /** The stake pool. */
  readonly stakePool: Address;
  /** The wallet whose stakes are followed. */
  readonly wallet: Address;
  /** The pool's reward vaults, in the pool's order. */
  readonly vaults: ReadonlyArray<Address>;
}

/** What a transaction did to a stake: made it, paid it, or ended it. */
export interface StakeStep {
  /** Which of the three. */
  readonly kind: "deposit" | "claim" | "withdraw";
  /** The tokens staked, by a deposit; 0 for the others. */
  readonly amount: bigint;
  /** What left each reward vault, in the pool's order. */
  readonly paid: ReadonlyArray<bigint>;
}

/** One transaction of the chain. */
export interface Landed {
  /** Its signature. */
  readonly signature: string;
  /** The slot it landed in. */
  readonly slot: bigint;
  /** Whether it failed. */
  readonly failed: boolean;
  /** The stake number it named; `null` for another wallet's. */
  readonly number: number | null;
  /** What it did to that number's stake; `null` for nothing. */
  readonly did: StakeStep | null;
}

/** How an endpoint answers. */
export interface Endpoint {
  /** It has no record of the place a list is to stop at, and lists on. */
  readonly knowsNoStop: boolean;
  /** It lists the pool's transactions of one slot the other way around. */
  readonly turnsSlots: boolean;
  /** How many transactions it lists at a time, at most. */
  readonly pageSize: number;
}

/** How a visit goes. */
export interface Visit {
  /** Who answers its first requests, and who answers after those. */
  readonly endpoints: readonly [Endpoint, Endpoint];
  /** The request at which the second of them takes over. */
  readonly changesAt: number;
  /** The one request that is not answered; `null` when all are. */
  readonly failsAt: number | null;
  /** Whether the record of some transactions is not to be had. */
  readonly lacksRecords: boolean;
}

/** One list that was asked for, and answered. */
export interface ListRead {
  /** The address. */
  readonly address: Address;
  /** The transaction it was to stop at; `null` for none. */
  readonly until: string | null;
  /** How many entries came back. */
  readonly got: number;
  /** Whether they were fewer than asked for, with more to come. */
  readonly wasShort: boolean;
}

/** A made-up chain, and what was asked of it at the visit under way. */
export interface MadeUpChain {
  /** The chain's reads, for the code under test. */
  readonly client: PastReads;
  /** The receipt address of each stake number the wallet uses. */
  readonly receipts: ReadonlyArray<Address>;
  /** The signature of the pool's first transaction. */
  readonly first: string;
  /** Every transaction so far, oldest first. */
  readonly past: ReadonlyArray<Landed>;
  /** Begins the next visit: more lands, and more of it is final. */
  readonly goOn: () => Visit;
  /** The newest slot the network has made final. */
  readonly finalSlot: () => bigint;
  /** Whether the endpoints of this visit know a slot's time. */
  readonly isTimed: (slot: bigint) => boolean;
  /** Each list answered at this visit, in order. */
  readonly lists: ReadonlyArray<ListRead>;
  /** Each transaction read at this visit, in order. */
  readonly read: ReadonlyArray<string>;
  /** Whether the record of a transaction is not to be had at this visit. */
  readonly isLacking: (landed: Landed) => boolean;
}

/** The lock-up of every stake made here, in seconds: 90 days. */
export const LOCKED_FOR = 7_776_000n;

/** How many stake numbers the wallet uses. */
const NUMBERS = 4;

/** When the block of slot 0 was made: seconds since 1970. */
const SLOT_ZERO_AT = 1_750_000_000n;

/** How far apart two slots are, in seconds, so that days go by. */
const SLOT_SECONDS = 7_200n;

/** The largest number the row of numbers goes through: a prime. */
const ROW = 2_147_483_647;

/** Of how many transactions one lacks its record, at a visit that lacks some. */
const LACKING = 4;

/** What takes one number of the row to the next. */
const STEP = 48_271;

/**
 * Makes a row of numbers that looks like chance, and is the same for
 * the same seed.
 *
 * @param seed - A whole number from 1.
 * @returns What gives the next number of the row.
 */
export function diceOf(seed: number): Dice {
  let state = seed;
  return (below) => {
    state = (state * STEP) % ROW;
    return state % below;
  };
}

/**
 * When the block of a slot was made.
 *
 * @param slot - The slot.
 * @returns The moment, in seconds since 1970.
 */
export function madeAt(slot: bigint): bigint {
  return SLOT_ZERO_AT + slot * SLOT_SECONDS;
}

/**
 * Makes a signature that fits the check of a kept past: 64 bytes, of
 * which the first is 1 and the last four are its number.
 *
 * @param at - Which one.
 * @returns The signature, in base58.
 */
function signatureOf(at: number): string {
  const bytes = new Uint8Array(64);
  bytes[0] = 1;
  new DataView(bytes.buffer).setUint32(60, at);
  return getBase58Decoder().decode(bytes);
}

/**
 * Turns the entries of each slot around.
 *
 * @param newestFirst - The entries.
 * @returns The same slots, newest first, each one's entries reversed.
 */
function turned(newestFirst: ReadonlyArray<Landed>): ReadonlyArray<Landed> {
  const slots = new Map<bigint, Array<Landed>>();
  for (const landed of newestFirst) {
    slots.set(landed.slot, [landed, ...(slots.get(landed.slot) ?? [])]);
  }
  return [...slots.values()].flat();
}

/**
 * Writes what a transaction did as calls of the staking program.
 *
 * @param landed - The transaction.
 * @param about - The accounts it named.
 * @param vaults - The pool's reward vaults.
 * @returns The one call; none when it did nothing.
 */
function callsOf(
  { did, number }: Landed,
  about: PastAbout,
  vaults: ReadonlyArray<Address>,
): ReadonlyArray<PastCall> {
  if (did === null || number === null) {
    return [];
  }
  if (did.kind === "deposit") {
    const { amount } = did;
    return [
      depositCall(about, { nonce: number, amount, lockupSeconds: LOCKED_FOR }),
    ];
  }
  const paid = vaults.map((vault, at) =>
    transferFrom(vault, did.paid[at] ?? 0n),
  );
  return [
    did.kind === "claim" ? claimCall(about, paid) : withdrawCall(about, paid),
  ];
}

/**
 * Makes what lands the next transaction on a wallet's stake numbers. A
 * new stake takes the lowest number that is free, as in the app. So no
 * number is used before every lower one was.
 *
 * @param roll - Chance.
 * @param vaults - How many reward vaults the pool has.
 * @returns What gives the number and what is done to it; `null` when
 *   the number chance chose may not be used yet.
 */
function stakerOf(
  roll: Dice,
  vaults: number,
): () => Pick<Landed, "failed" | "number" | "did"> | null {
  const open = Array.from({ length: NUMBERS }, () => false);
  return () => {
    const number = roll(NUMBERS);
    const isOpen = open[number] === true;
    if (!isOpen && number !== open.indexOf(false)) {
      return null;
    }
    if (roll(6) === 0) {
      return { failed: true, number, did: null };
    }
    const unstakes = isOpen && roll(5) < 2;
    open[number] = !unstakes;
    const kind = unstakes ? "withdraw" : isOpen ? "claim" : "deposit";
    return {
      failed: false,
      number,
      did: {
        kind,
        amount: isOpen ? 0n : BigInt(1 + roll(9_000_000)),
        paid: Array.from({ length: vaults }, () =>
          isOpen ? BigInt(roll(5_000)) : 0n,
        ),
      },
    };
  };
}

/**
 * Makes a chain that holds the pool's first transaction alone.
 *
 * @param owner - The program, the pool, the wallet and the vaults.
 * @param roll - Chance.
 * @returns The chain.
 */
export async function madeUpChain(
  owner: ChainOwner,
  roll: Dice,
): Promise<MadeUpChain> {
  const { program, stakePool, wallet, vaults } = owner;
  const receipts = await Promise.all(
    Array.from({ length: NUMBERS }, async (_, nonce) =>
      receiptAddress(program, wallet, stakePool, nonce),
    ),
  );
  const nextStep = stakerOf(roll, vaults.length);
  const past: Array<Landed> = [];
  const lists: Array<ListRead> = [];
  const read: Array<string> = [];
  /*- The visit from which each slot's time is known. */
  const timedFrom = new Map<bigint, number>();
  let visits = 0;
  let requests = 0;
  let head = 10n;
  let final = 0n;
  let visit: Visit = visitBy(roll);

  const isTimed = (slot: bigint): boolean =>
    (timedFrom.get(slot) ?? 0) <= visits;
  const isLacking = ({ signature }: Landed): boolean =>
    visit.lacksRecords &&
    past.findIndex((each) => each.signature === signature) % LACKING === 0;

  /**
   * Lands a transaction, in the slot of the last one or a later one. An
   * endpoint may tell of a new slot before it has the whole of it. So a
   * slot that a visit listed can hold more at the next, until it is
   * final.
   */
  const land = (about: Pick<Landed, "failed" | "number" | "did">): void => {
    if (head <= final || roll(3) > 0) {
      head += BigInt(1 + roll(30));
    }
    if (!timedFrom.has(head)) {
      timedFrom.set(head, visits + (roll(4) === 0 ? 1 + roll(3) : 0));
    }
    past.push({ ...about, signature: signatureOf(past.length), slot: head });
  };
  const landOther = (): void => {
    land({ failed: roll(5) === 0, number: null, did: null });
  };

  /** What answers a request; the one that is to fail throws. */
  const answering = (): Endpoint => {
    requests += 1;
    if (requests === visit.failsAt) {
      throw new Error("the endpoint did not answer");
    }
    return visit.endpoints[requests < visit.changesAt ? 0 : 1];
  };

  /** The transactions that named an address, newest first. */
  const listOf = (address: Address, by: Endpoint): ReadonlyArray<Landed> => {
    if (address === stakePool) {
      return by.turnsSlots ? turned(past.toReversed()) : past.toReversed();
    }
    const number = receipts.indexOf(address);
    return past.filter((landed) => landed.number === number).toReversed();
  };
  const timeOf = (slot: bigint): bigint | null =>
    isTimed(slot) ? madeAt(slot) : null;
  const entryOf = ({ signature, slot, failed }: Landed): SignatureInfo => ({
    signature,
    slot,
    blockTime: timeOf(slot),
    failed,
  });
  const recordOf = (landed: Landed): PastTransaction => {
    const { signature, slot, failed } = landed;
    const receipt = receipts[landed.number ?? 0] ?? stakePool;
    const about = { program, stakePool, wallet, receipt };
    const calls = callsOf(landed, about, vaults);
    return { ...pastOf(signature, timeOf(slot), calls, failed), slot };
  };

  land({ failed: false, number: null, did: null });
  return {
    receipts,
    first: signatureOf(0),
    past,
    lists,
    read,
    isTimed,
    isLacking,
    finalSlot: () => final,
    goOn: () => {
      visits += 1;
      requests = 0;
      lists.length = 0;
      read.length = 0;
      for (let more = roll(8); more > 0; more -= 1) {
        const step = roll(5) < 3 ? nextStep() : null;
        if (step === null) {
          landOther();
        } else {
          land(step);
        }
      }
      if (roll(25) === 0) {
        /*- About a page of them: just under one, or just over. */
        for (
          let more = SIGNATURES_PER_READ - 8 + roll(16);
          more > 0;
          more -= 1
        ) {
          landOther();
        }
      }
      const upTo = head - BigInt(roll(2) * roll(60));
      final = upTo > final ? upTo : final;
      visit = visitBy(roll);
      return visit;
    },
    client: {
      signatures: async (address, { before, until }) => {
        const by = answering();
        const all = listOf(address, by);
        const placeOf = (name: string | null): number =>
          all.findIndex(({ signature }) => signature === name);
        const from = placeOf(before) + 1;
        const stop = by.knowsNoStop ? -1 : placeOf(until);
        const listed = all.slice(
          from,
          stop < 0 ? undefined : Math.max(from, stop),
        );
        const page = listed.slice(0, by.pageSize);
        lists.push({
          address,
          until,
          got: page.length,
          wasShort: page.length < Math.min(listed.length, SIGNATURES_PER_READ),
        });
        return page.map(entryOf);
      },
      transaction: async (signature) => {
        answering();
        read.push(signature);
        const landed = past.find((each) => each.signature === signature);
        return landed === undefined || isLacking(landed)
          ? null
          : recordOf(landed);
      },
      tip: async () => {
        answering();
        return { slot: final, blockHeight: final };
      },
      reach: async () => undefined,
    },
  };
}

/**
 * Chooses how a visit goes.
 *
 * @param roll - Chance.
 * @returns The visit: one in three changes over to another endpoint
 *   within its first ten requests, one in six has a request that is
 *   not answered, and one in eight lacks the record of some
 *   transactions. Every other endpoint lists fewer at a time than it
 *   is asked for, and never fewer than the app needs.
 */
function visitBy(roll: Dice): Visit {
  const endpoint = (): Endpoint => ({
    knowsNoStop: roll(5) === 0,
    turnsSlots: roll(2) === 0,
    pageSize:
      roll(2) === 0
        ? SIGNATURES_PER_READ
        : FEWEST_PER_READ + roll(SIGNATURES_PER_READ - FEWEST_PER_READ),
  });
  return {
    endpoints: [endpoint(), endpoint()],
    changesAt: roll(3) === 0 ? 2 + roll(8) : Number.POSITIVE_INFINITY,
    failsAt: roll(6) === 0 ? 1 + roll(10) : null,
    lacksRecords: roll(8) === 0,
  };
}
