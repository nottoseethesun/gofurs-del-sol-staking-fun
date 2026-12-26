/**
 * Tests of the read of a wallet's stakes, past and present, from the
 * chain's past (`lib/staking/wallet-history.ts`: `readWalletPast`).
 *
 * The chain is held in memory. Each stake number's receipt address has
 * a list of the transactions that named it, and a record of each. The
 * read looks at the numbers from 0, stops after a run of numbers never
 * used, and says so whenever it could not read everything.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { Address } from "@solana/kit";
import {
  SIGNATURES_PER_READ,
  type SignatureInfo,
} from "../lib/chain/chain-client.ts";
import type { PastTransaction } from "../lib/chain/past-transaction.ts";
import { receiptAddress } from "../lib/staking/addresses.ts";
import {
  createTransactionKeeper,
  readWalletPast,
  type PastProgress,
  type WalletPastDeps,
} from "../lib/staking/wallet-history.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import { fakeChain, type FakeChain } from "./helpers/fake-chain.ts";
import {
  claimCall,
  depositCall,
  listedAs,
  pastOf,
  putPast,
  transferFrom,
  withdrawCall,
  type PastAbout,
} from "./helpers/service-past.ts";
import { listedRun } from "./helpers/past-slots.ts";

/** Seconds in a day. */
const DAY = 86_400n;

/** When the first stake of these tests was made: seconds since 1970. */
const MADE = 1_750_000_000n;

/** The staking program of these tests. */
const PROGRAM = dummyAddress(1);

/** The stake pool. */
const POOL = dummyAddress(2);

/** The wallet whose past is read. */
const WALLET = dummyAddress(3);

/** The pool's first reward vault. */
const TOKEN_VAULT = dummyAddress(20);

/** The pool's second reward vault. */
const SOL_VAULT = dummyAddress(21);

/** The limits of a read; none is the shipped value. */
type Limits = Pick<
  WalletPastDeps,
  "slots" | "maxPages" | "emptyRun" | "maxTransactions"
>;

/** A wallet's past on a chain held in memory, and what reads it. */
interface Reading {
  /** The chain. */
  readonly chain: FakeChain;
  /** What the read uses. */
  readonly deps: WalletPastDeps;
  /** Each list asked for: the address, and the signature it began after. */
  readonly listed: Array<readonly [Address, string | null]>;
  /** The accounts a call on one stake number names. */
  readonly about: (nonce: number) => Promise<PastAbout>;
  /** Puts one number's past on the chain; returns its accounts. */
  readonly tell: (
    nonce: number,
    oldestFirst: (about: PastAbout) => ReadonlyArray<PastTransaction>,
  ) => Promise<PastAbout>;
}

/**
 * Makes a chain with no past, and a read of it.
 *
 * @param limits - The limits to use in place of this helper's own.
 * @returns The chain, the read's dependencies, and what was listed.
 */
function reading(limits: Partial<Limits> = {}): Reading {
  const chain = fakeChain();
  const listed: Array<readonly [Address, string | null]> = [];
  const about = async (nonce: number): Promise<PastAbout> => ({
    program: PROGRAM,
    stakePool: POOL,
    wallet: WALLET,
    receipt: await receiptAddress(PROGRAM, WALLET, POOL, nonce),
  });
  return {
    chain,
    listed,
    about,
    deps: {
      chain: {
        signatures: (address, range, signal) => {
          listed.push([address, range.before]);
          return chain.client.signatures(address, range, signal);
        },
      },
      transactions: createTransactionKeeper(chain.client, 100),
      program: PROGRAM,
      stakePool: POOL,
      rewardVaults: [TOKEN_VAULT, SOL_VAULT],
      slots: 6,
      maxPages: 3,
      emptyRun: 3,
      maxTransactions: 100,
      ...limits,
    },
    tell: async (nonce, oldestFirst) => {
      const accounts = await about(nonce);
      putPast(chain, accounts.receipt, [...oldestFirst(accounts)].reverse());
      return accounts;
    },
  };
}

/**
 * A deposit of 25 tokens of six decimals, locked for 90 days.
 *
 * @param about - The accounts the call names.
 * @param nonce - The stake's number.
 * @returns The call.
 */
function deposit(about: PastAbout, nonce: number): PastTransaction["calls"] {
  return [
    depositCall(about, {
      nonce,
      amount: 25_000_000n,
      lockupSeconds: 90n * DAY,
    }),
  ];
}

/**
 * How many past transactions the chain was asked for.
 *
 * @param chain - The chain.
 * @returns The count.
 */
function transactionReads(chain: FakeChain): number {
  return chain.asked.filter((method) => method === "transaction").length;
}

describe("readWalletPast: the stakes it tells", () => {
  test("a stake made and later unstaked appears as a past stake with what it was paid", async () => {
    const past = reading();
    const { receipt } = await past.tell(0, (about) => [
      pastOf("made", MADE, deposit(about, 0)),
      pastOf("claimed", MADE + 30n * DAY, [
        claimCall(about, [
          transferFrom(TOKEN_VAULT, 1_500n),
          transferFrom(SOL_VAULT, 2_000_000_000n),
        ]),
      ]),
      pastOf("unstaked", MADE + 100n * DAY, [
        withdrawCall(about, [transferFrom(SOL_VAULT, 1_000_000_000n)]),
      ]),
    ]);
    assert.deepEqual(
      await readWalletPast(past.deps, { wallet: WALLET, openNumbers: [] }),
      {
        stakes: [
          {
            nonce: 0,
            receipt,
            amount: 25_000_000n,
            lockupDuration: 90n * DAY,
            depositedAt: MADE,
            depositSignature: "made",
            endedAt: MADE + 100n * DAY,
            withdrawSignature: "unstaked",
            paid: [1_500n, 3_000_000_000n],
            claims: 1,
          },
        ],
        complete: true,
        /*- Number 0, then three numbers never used. */
        numbersRead: 4,
        /*- The read was told of no final slot, so it keeps nothing. */
        kept: [],
      },
    );
  });

  test("a stake number used again after an unstake is followed to its second stake", async () => {
    const past = reading();
    await past.tell(0, (about) => [
      pastOf("made", MADE, deposit(about, 0)),
      pastOf("unstaked", MADE + 95n * DAY, [withdrawCall(about, [])]),
      pastOf("made again", MADE + 200n * DAY, deposit(about, 0)),
    ]);
    await past.tell(1, (about) => [
      pastOf("other", MADE + 100n * DAY, deposit(about, 1)),
    ]);
    const read = await readWalletPast(past.deps, {
      wallet: WALLET,
      openNumbers: [0, 1],
    });
    assert.deepEqual(
      read.stakes.map((stake) => [
        stake.nonce,
        stake.depositSignature,
        stake.endedAt,
      ]),
      [
        [0, "made", MADE + 95n * DAY],
        [1, "other", null],
        [0, "made again", null],
      ],
    );
    assert.equal(read.complete, true);
  });

  test("stakes made at the same moment stand in the order of their numbers", async () => {
    const past = reading();
    await past.tell(1, (about) => [pastOf("second", MADE, deposit(about, 1))]);
    await past.tell(0, (about) => [pastOf("first", MADE, deposit(about, 0))]);
    const read = await readWalletPast(past.deps, {
      wallet: WALLET,
      openNumbers: [],
    });
    assert.deepEqual(
      read.stakes.map((stake) => stake.depositSignature),
      ["first", "second"],
    );
  });

  test("a wallet that never staked has no past, and the read is whole", async () => {
    const past = reading();
    assert.deepEqual(
      await readWalletPast(past.deps, { wallet: WALLET, openNumbers: [] }),
      { stakes: [], complete: true, numbersRead: 3, kept: [] },
    );
  });
});

describe("readWalletPast: how far it looks", () => {
  test("the look stops after the configured run of never-used numbers", async () => {
    const past = reading({ emptyRun: 1, slots: 10 });
    await past.tell(0, (about) => [pastOf("made", MADE, deposit(about, 0))]);
    const hidden = await past.tell(2, (about) => [
      pastOf("beyond", MADE + DAY, deposit(about, 2)),
    ]);
    const read = await readWalletPast(past.deps, {
      wallet: WALLET,
      openNumbers: [],
    });
    assert.equal(read.numbersRead, 2);
    assert.deepEqual(
      read.stakes.map((stake) => stake.nonce),
      [0],
    );
    assert.equal(
      past.listed.some(([address]) => address === hidden.receipt),
      false,
    );
  });

  test("a longer configured run looks past a gap, and a used number starts the run again", async () => {
    const past = reading({ emptyRun: 3, slots: 10 });
    await past.tell(0, (about) => [pastOf("made", MADE, deposit(about, 0))]);
    await past.tell(2, (about) => [
      pastOf("beyond", MADE + DAY, deposit(about, 2)),
    ]);
    const read = await readWalletPast(past.deps, {
      wallet: WALLET,
      openNumbers: [],
    });
    assert.deepEqual(
      read.stakes.map((stake) => stake.nonce),
      [0, 2],
    );
    /*- Numbers 0 to 2, then 3, 4 and 5, which were never used. */
    assert.equal(read.numbersRead, 6);
  });

  test("every number through the highest open stake is looked at, whatever the run", async () => {
    const past = reading({ emptyRun: 1, slots: 10 });
    await past.tell(3, (about) => [pastOf("made", MADE, deposit(about, 3))]);
    const read = await readWalletPast(past.deps, {
      wallet: WALLET,
      openNumbers: [3],
    });
    assert.deepEqual(
      read.stakes.map((stake) => stake.nonce),
      [3],
    );
    /*- Numbers 0 to 3, then 4, which was never used. */
    assert.equal(read.numbersRead, 5);
  });

  test("no number beyond those a wallet has is looked at", async () => {
    const past = reading({ slots: 2 });
    await past.tell(0, (about) => [pastOf("a", MADE, deposit(about, 0))]);
    await past.tell(1, (about) => [pastOf("b", MADE, deposit(about, 1))]);
    const read = await readWalletPast(past.deps, {
      wallet: WALLET,
      openNumbers: [0, 1],
    });
    assert.equal(read.numbersRead, 2);
    assert.equal(past.listed.length, 2);
  });

  test("progress is told after each transaction read and after each number", async () => {
    const past = reading({ emptyRun: 1 });
    await past.tell(0, (about) => [
      pastOf("made", MADE, deposit(about, 0)),
      pastOf("claimed", MADE + DAY, [claimCall(about, [])]),
    ]);
    await past.tell(1, (about) => [
      pastOf("other", MADE + 2n * DAY, deposit(about, 1)),
    ]);
    const told: Array<PastProgress> = [];
    await readWalletPast(past.deps, {
      wallet: WALLET,
      openNumbers: [],
      tell: (progress) => told.push(progress),
    });
    assert.deepEqual(told, [
      { numbers: 0, transactions: 1 },
      { numbers: 0, transactions: 2 },
      { numbers: 1, transactions: 2 },
      { numbers: 1, transactions: 3 },
      { numbers: 2, transactions: 3 },
      { numbers: 3, transactions: 3 },
    ]);
  });

  test("the signal that ends the read early reaches every read of the chain", async () => {
    const past = reading({ emptyRun: 1 });
    await past.tell(0, (about) => [pastOf("made", MADE, deposit(about, 0))]);
    const seen: Array<AbortSignal | undefined> = [];
    const stop = new AbortController();
    await readWalletPast(
      {
        ...past.deps,
        chain: {
          signatures: (address, range, signal) => {
            seen.push(signal);
            return past.chain.client.signatures(address, range, signal);
          },
        },
        transactions: {
          get: (signature, signal) => {
            seen.push(signal);
            return past.chain.client.transaction(signature, signal);
          },
        },
      },
      { wallet: WALLET, openNumbers: [], signal: stop.signal },
    );
    assert.deepEqual(seen, [stop.signal, stop.signal, stop.signal]);
  });
});

describe("readWalletPast: a read that is not whole says so", () => {
  test("a failed transaction is listed and never read", async () => {
    const past = reading();
    await past.tell(0, (about) => [
      pastOf("made", MADE, deposit(about, 0)),
      pastOf("refused", MADE + DAY, [withdrawCall(about, [])], true),
    ]);
    const read = await readWalletPast(past.deps, {
      wallet: WALLET,
      openNumbers: [0],
    });
    assert.equal(transactionReads(past.chain), 1);
    assert.equal(read.stakes[0]?.endedAt, null);
    assert.equal(read.complete, true);
  });

  test("a listed transaction the endpoint has no record of leaves the read incomplete, and what was read is kept", async () => {
    const past = reading();
    await past.tell(0, (about) => [
      pastOf("made", MADE, deposit(about, 0)),
      pastOf("claimed", MADE + DAY, [
        claimCall(about, [transferFrom(SOL_VAULT, 5n)]),
      ]),
    ]);
    past.chain.transactions.delete("claimed");
    const read = await readWalletPast(past.deps, {
      wallet: WALLET,
      openNumbers: [0],
    });
    assert.equal(read.complete, false);
    assert.deepEqual(
      read.stakes.map((stake) => [
        stake.depositSignature,
        stake.paid,
        stake.claims,
      ]),
      [["made", [0n, 0n], 0]],
    );
  });

  test("a read takes no more transactions than it is allowed, and says it is incomplete", async () => {
    const past = reading({ maxTransactions: 2 });
    await past.tell(0, (about) => [
      pastOf("made", MADE, deposit(about, 0)),
      pastOf("claimed", MADE + DAY, [claimCall(about, [])]),
      pastOf("unstaked", MADE + 2n * DAY, [withdrawCall(about, [])]),
    ]);
    await past.tell(1, (about) => [
      pastOf("other", MADE + 3n * DAY, deposit(about, 1)),
    ]);
    const read = await readWalletPast(past.deps, {
      wallet: WALLET,
      openNumbers: [],
    });
    assert.equal(transactionReads(past.chain), 2);
    assert.equal(read.complete, false);
    /*- The two oldest were taken: the deposit and the claim. */
    assert.deepEqual(
      read.stakes.map((stake) => [stake.nonce, stake.claims, stake.endedAt]),
      [[0, 1, null]],
    );
  });

  test("a claim with no deposit before it leaves the read incomplete", async () => {
    const past = reading();
    await past.tell(0, (about) => [
      pastOf("orphan", MADE, [claimCall(about, [])]),
    ]);
    assert.deepEqual(
      await readWalletPast(past.deps, { wallet: WALLET, openNumbers: [] }),
      { stakes: [], complete: false, numbersRead: 4, kept: [] },
    );
  });
});

describe("readWalletPast: a past longer than one list", () => {
  /**
   * Puts on the chain a number-0 past that one list cannot hold: an
   * unstake, then failed transactions, then the deposit, newest first.
   *
   * @param past - The chain and its read.
   * @param failed - How many failed transactions lie between the two.
   * @returns The number's receipt address.
   */
  const longPast = async (past: Reading, failed: number): Promise<Address> => {
    const about = await past.about(0);
    const made = pastOf("made", MADE, deposit(about, 0));
    const unstaked = pastOf("unstaked", MADE + 100n * DAY, [
      withdrawCall(about, [transferFrom(SOL_VAULT, 9n)]),
    ]);
    past.chain.transactions.set("made", made);
    past.chain.transactions.set("unstaked", unstaked);
    past.chain.signatures.set(about.receipt, [
      listedAs(unstaked),
      ...listedRun(failed, "failed", MADE + 50n * DAY, MADE + 50n * DAY, true),
      listedAs(made),
    ]);
    return about.receipt;
  };

  test("a list of more than 1,000 transactions is read page after page, to its start", async () => {
    const past = reading();
    const receipt = await longPast(past, SIGNATURES_PER_READ);
    const read = await readWalletPast(past.deps, {
      wallet: WALLET,
      openNumbers: [],
    });
    assert.equal(read.complete, true);
    assert.deepEqual(
      read.stakes.map((stake) => [
        stake.depositSignature,
        stake.withdrawSignature,
        stake.paid,
      ]),
      [["made", "unstaked", [0n, 9n]]],
    );
    /*- The first page holds the unstake and 999 failed transactions.
        The second begins above the slot of the last of them. */
    assert.deepEqual(
      past.listed.filter(([address]) => address === receipt),
      [
        [receipt, null],
        [receipt, "failed-997"],
      ],
    );
  });

  test("a list of exactly 1,000 is asked once more, to learn that it has ended", async () => {
    const past = reading();
    const receipt = await longPast(past, SIGNATURES_PER_READ - 2);
    const read = await readWalletPast(past.deps, {
      wallet: WALLET,
      openNumbers: [],
    });
    assert.equal(read.complete, true);
    assert.equal(read.stakes[0]?.withdrawSignature, "unstaked");
    assert.deepEqual(
      past.listed.filter(([address]) => address === receipt),
      [
        [receipt, null],
        [receipt, "failed-997"],
      ],
    );
  });

  test("a page that ends inside a slot passes nothing over, and what two pages both list is followed once", async () => {
    const past = reading();
    const about = await past.about(0);
    const made = pastOf("made", MADE, deposit(about, 0));
    /*- Two claims of one slot, which two endpoints list in two orders. */
    const one = pastOf("claimed a", MADE + 30n * DAY, [
      claimCall(about, [transferFrom(SOL_VAULT, 4n)]),
    ]);
    const other = pastOf("claimed b", MADE + 30n * DAY, [
      claimCall(about, [transferFrom(SOL_VAULT, 6n)]),
    ]);
    for (const transaction of [made, one, other]) {
      past.chain.transactions.set(transaction.signature, transaction);
    }
    /*- The first page ends with `claimed b`, and lacks `claimed a`.
        The second page comes from the other endpoint, which lists
        `claimed a` above `claimed b`. It is asked for what lies below
        the last slot that was listed whole. */
    const late = MADE + 50n * DAY;
    const pages: ReadonlyMap<
      string | null,
      ReadonlyArray<SignatureInfo>
    > = new Map([
      [
        null,
        [
          ...listedRun(SIGNATURES_PER_READ - 1, "failed", late, late, true),
          listedAs(other),
        ],
      ],
      ["failed-998", [listedAs(one), listedAs(other), listedAs(made)]],
      ["claimed b", [listedAs(made)]],
    ]);
    const read = await readWalletPast(
      {
        ...past.deps,
        chain: {
          signatures: (address, range) =>
            Promise.resolve(
              (address === about.receipt
                ? pages.get(range.before)
                : undefined) ?? [],
            ),
        },
      },
      { wallet: WALLET, openNumbers: [] },
    );
    assert.equal(read.complete, true);
    assert.deepEqual(
      read.stakes.map((stake) => [stake.claims, stake.paid]),
      [[2, [0n, 10n]]],
    );
  });

  test("a list longer than the pages allowed is cut off, and the read says it is incomplete", async () => {
    const past = reading({ maxPages: 1 });
    const receipt = await longPast(past, SIGNATURES_PER_READ);
    const read = await readWalletPast(past.deps, {
      wallet: WALLET,
      openNumbers: [],
    });
    assert.equal(read.complete, false);
    /*- Only the unstake was within the page, and it tells of no stake
        without its deposit. */
    assert.deepEqual(read.stakes, []);
    assert.equal(
      past.listed.filter(([address]) => address === receipt).length,
      1,
    );
  });
});
