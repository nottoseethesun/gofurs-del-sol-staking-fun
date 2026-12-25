/**
 * Tests of the read of a wallet's past that goes on from what an
 * earlier read gave back to keep (`lib/staking/wallet-history.ts`:
 * `readWalletPast`, told the newest final slot and handed what was
 * kept).
 *
 * A transaction in a slot the network has made final can no longer
 * change. A read told the newest final slot gives back, for each stake
 * number, the stakes its final transactions tell, with an edge: the
 * newest final slot it took of the number's list, and the transactions
 * it took in that slot (`lib/chain/edge.ts`). The next read is handed
 * them. It lists only what is newer, reads only those transactions,
 * and goes on from the stake that was open. A number's kept part moves
 * only by a whole step.
 *
 * The chain is held in memory, each transaction in a slot the test
 * states, with the time of that slot (`helpers/past-slots.ts`).
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { SIGNATURES_PER_READ } from "../lib/chain/chain-client.ts";
import type {
  PastTransaction,
  PastTransfer,
} from "../lib/chain/past-transaction.ts";
import {
  readWalletPast,
  type WalletPast,
  type WalletPastDeps,
} from "../lib/staking/wallet-history.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import { pastBench, type PastBench } from "./helpers/past-bench.ts";
import {
  claimIn,
  inSlot,
  listedRun,
  stakeIn,
  stakeMadeIn,
  timeOf,
  unstakeIn,
} from "./helpers/past-slots.ts";
import {
  claimCall,
  listedAs,
  pastOf,
  transferFrom,
  type PastAbout,
} from "./helpers/service-past.ts";

/** The program, the pool, and the wallet whose past is read. */
const OWNER = {
  program: dummyAddress(1),
  stakePool: dummyAddress(2),
  wallet: dummyAddress(3),
};

/** The pool's first reward vault. */
const TOKEN_VAULT = dummyAddress(20);

/** The pool's second reward vault. */
const SOL_VAULT = dummyAddress(21);

/** The limits of a read; none is the shipped value. */
type Limits = Pick<
  WalletPastDeps,
  "slots" | "maxPages" | "emptyRun" | "maxTransactions"
>;

/**
 * What a read of the bench's chain uses. Nothing stands between the
 * read and the chain's transactions, so each one the read asks for is
 * noted.
 *
 * @param bench - The chain, and the noted reads of it.
 * @param limits - The limits to use in place of this helper's own.
 * @returns The read's dependencies: the look for stakes ends after one
 *   number never used.
 */
function depsOf(
  bench: PastBench,
  limits: Partial<Limits> = {},
): WalletPastDeps {
  return {
    chain: bench.client,
    transactions: {
      get: (signature, signal) => bench.client.transaction(signature, signal),
    },
    program: OWNER.program,
    stakePool: OWNER.stakePool,
    rewardVaults: [TOKEN_VAULT, SOL_VAULT],
    slots: 6,
    maxPages: 3,
    emptyRun: 1,
    maxTransactions: 100,
    ...limits,
  };
}

/**
 * Reads the wallet's past.
 *
 * @param deps - What the read uses.
 * @param finalSlot - The newest slot the network has made final.
 * @param kept - What an earlier read gave back to keep.
 * @param openNumbers - The numbers of the wallet's open stakes.
 * @returns The wallet's past.
 */
function readPast(
  deps: WalletPastDeps,
  finalSlot: bigint,
  kept: WalletPast["kept"] = [],
  openNumbers: ReadonlyArray<number> = [],
): Promise<WalletPast> {
  return readWalletPast(deps, {
    wallet: OWNER.wallet,
    openNumbers,
    kept,
    finalSlot,
  });
}

/**
 * What a call paid out of the pool's second reward vault.
 *
 * @param amount - How much, in the token's smallest unit.
 * @returns The one transfer.
 */
function sol(amount: bigint): ReadonlyArray<PastTransfer> {
  return [transferFrom(SOL_VAULT, amount)];
}

describe("readWalletPast: what a read gives back to keep", () => {
  test("a first read gives back each used number's stakes, with its edge at the number's newest final slot", async () => {
    const bench = pastBench(OWNER);
    const zero = await bench.tell(0, (about) => [
      stakeIn(100n, "made", about, 0),
      claimIn(200n, "claimed", about, sol(7n)),
    ]);
    const one = await bench.tell(1, (about) => [
      stakeIn(150n, "other", about, 1),
    ]);
    const first = {
      ...stakeMadeIn(100n, "made", zero, 0),
      paid: [0n, 7n],
      claims: 1,
    };
    const second = stakeMadeIn(150n, "other", one, 1);
    assert.deepEqual(await readPast(depsOf(bench), 500n), {
      stakes: [first, second],
      complete: true,
      /*- Numbers 0 and 1, then one number never used. */
      numbersRead: 3,
      kept: [
        { edge: { slot: 200n, signatures: ["claimed"] }, stakes: [first] },
        { edge: { slot: 150n, signatures: ["other"] }, stakes: [second] },
      ],
    });
  });

  test("transactions that share the newest final slot are all named by the edge, the newest listed first", async () => {
    const bench = pastBench(OWNER);
    await bench.tell(0, (about) => [
      stakeIn(100n, "made", about, 0),
      claimIn(100n, "claimed", about, sol(7n)),
    ]);
    const read = await readPast(depsOf(bench), 500n);
    assert.deepEqual(read.kept[0]?.edge, {
      slot: 100n,
      signatures: ["claimed", "made"],
    });
    assert.equal(read.kept[0]?.stakes[0]?.claims, 1);
  });

  test("a stake made by a transaction that is not final yet is told, and is not in what is kept", async () => {
    const bench = pastBench(OWNER);
    const zero = await bench.tell(0, (about) => [
      stakeIn(500n, "made", about, 0),
    ]);
    const one = await bench.tell(1, (about) => [
      stakeIn(501n, "made later", about, 1),
    ]);
    const final = stakeMadeIn(500n, "made", zero, 0);
    /*- Slot 500 is final, and slot 501 is not. Number 1 has nothing
        final, and nothing kept is left off the end. */
    assert.deepEqual(await readPast(depsOf(bench), 500n), {
      stakes: [final, stakeMadeIn(501n, "made later", one, 1)],
      complete: true,
      numbersRead: 3,
      kept: [{ edge: { slot: 500n, signatures: ["made"] }, stakes: [final] }],
    });
  });

  test("a number with nothing final leaves a gap before a higher number that has", async () => {
    const bench = pastBench(OWNER);
    await bench.tell(0, (about) => [stakeIn(700n, "made later", about, 0)]);
    const one = await bench.tell(1, (about) => [
      stakeIn(100n, "made", about, 1),
    ]);
    const read = await readPast(depsOf(bench), 500n);
    assert.deepEqual(read.kept, [
      null,
      {
        edge: { slot: 100n, signatures: ["made"] },
        stakes: [stakeMadeIn(100n, "made", one, 1)],
      },
    ]);
  });
});

describe("readWalletPast: a read that goes on from what was kept", () => {
  test("a later read lists only what is newer than each number's edge, and reads only those transactions", async () => {
    const bench = pastBench(OWNER);
    const deps = depsOf(bench);
    const told = (about: PastAbout): Array<PastTransaction> => [
      stakeIn(100n, "made", about, 0),
      claimIn(200n, "claimed", about, sol(7n)),
    ];
    const zero = await bench.tell(0, told);
    const one = await bench.tell(1, (about) => [
      stakeIn(150n, "other", about, 1),
    ]);
    const first = await readPast(deps, 500n);
    assert.deepEqual(bench.read, ["made", "claimed", "other"]);
    await bench.tell(0, (about) => [
      ...told(about),
      claimIn(600n, "claimed again", about, sol(3n)),
      unstakeIn(650n, "unstaked", about, sol(1n)),
    ]);
    bench.clearNotes();
    const second = await readPast(deps, 900n, first.kept);
    assert.deepEqual(bench.lists, [
      { address: zero.receipt, before: null, until: "claimed" },
      { address: one.receipt, before: null, until: "other" },
      { address: (await bench.about(2)).receipt, before: null, until: null },
    ]);
    assert.deepEqual(bench.read, ["claimed again", "unstaked"]);
    /*- The new claim and the unstake land on the stake that was kept
        open: 7, 3 and 1 were paid, by two claims and the unstake. */
    const ended = {
      ...stakeMadeIn(100n, "made", zero, 0),
      endedAt: timeOf(650n),
      withdrawSignature: "unstaked",
      paid: [0n, 11n],
      claims: 2,
    };
    const open = stakeMadeIn(150n, "other", one, 1);
    assert.deepEqual(second, {
      stakes: [ended, open],
      complete: true,
      numbersRead: 3,
      kept: [
        { edge: { slot: 650n, signatures: ["unstaked"] }, stakes: [ended] },
        { edge: { slot: 150n, signatures: ["other"] }, stakes: [open] },
      ],
    });
  });

  test("a claim that is not final yet is told at each read, and is kept once its slot is final, counted once", async () => {
    const bench = pastBench(OWNER);
    const deps = depsOf(bench);
    const zero = await bench.tell(0, (about) => [
      stakeIn(100n, "made", about, 0),
      claimIn(700n, "claimed", about, sol(5n)),
    ]);
    const made = stakeMadeIn(100n, "made", zero, 0);
    const paid = { ...made, paid: [0n, 5n], claims: 1 };
    const first = await readPast(deps, 500n);
    assert.deepEqual(first.stakes, [paid]);
    assert.deepEqual(first.kept, [
      { edge: { slot: 100n, signatures: ["made"] }, stakes: [made] },
    ]);
    bench.clearNotes();
    const second = await readPast(deps, 800n, first.kept);
    assert.deepEqual(bench.read, ["claimed"]);
    assert.deepEqual(second.stakes, [paid]);
    assert.deepEqual(second.kept, [
      { edge: { slot: 700n, signatures: ["claimed"] }, stakes: [paid] },
    ]);
  });

  test("a stake number used again after an unstake holds a second stake, after the one that was kept", async () => {
    const bench = pastBench(OWNER);
    const deps = depsOf(bench);
    const told = (about: PastAbout): Array<PastTransaction> => [
      stakeIn(100n, "made", about, 0),
      unstakeIn(200n, "unstaked", about, sol(2n)),
    ];
    const zero = await bench.tell(0, told);
    const first = await readPast(deps, 500n);
    const ended = {
      ...stakeMadeIn(100n, "made", zero, 0),
      endedAt: timeOf(200n),
      withdrawSignature: "unstaked",
      paid: [0n, 2n],
    };
    assert.deepEqual(first.kept, [
      { edge: { slot: 200n, signatures: ["unstaked"] }, stakes: [ended] },
    ]);
    await bench.tell(0, (about) => [
      ...told(about),
      stakeIn(600n, "made again", about, 0),
    ]);
    const second = await readPast(deps, 900n, first.kept);
    const again = stakeMadeIn(600n, "made again", zero, 0);
    assert.deepEqual(second, {
      stakes: [ended, again],
      complete: true,
      numbersRead: 2,
      kept: [
        {
          edge: { slot: 600n, signatures: ["made again"] },
          stakes: [ended, again],
        },
      ],
    });
  });

  test("a transaction the edge names is not read again, where an endpoint lists it above the place to stop", async () => {
    const bench = pastBench(OWNER);
    const deps = depsOf(bench);
    await bench.tell(0, (about) => [
      stakeIn(100n, "made", about, 0),
      claimIn(200n, "claimed a", about, sol(1n)),
      claimIn(200n, "claimed b", about, sol(2n)),
    ]);
    const first = await readPast(deps, 500n);
    assert.deepEqual(first.kept[0]?.edge, {
      slot: 200n,
      signatures: ["claimed b", "claimed a"],
    });
    /*- Two transactions of one slot have no order that every endpoint
        agrees on. This endpoint lists the two in the other order,
        below a newer claim. */
    await bench.tell(0, (about) => [
      stakeIn(100n, "made", about, 0),
      claimIn(200n, "claimed b", about, sol(2n)),
      claimIn(200n, "claimed a", about, sol(1n)),
      claimIn(600n, "claimed c", about, sol(4n)),
    ]);
    bench.clearNotes();
    const second = await readPast(deps, 900n, first.kept);
    assert.equal(bench.lists[0]?.until, "claimed b");
    assert.deepEqual(bench.read, ["claimed c"]);
    assert.deepEqual(
      second.stakes.map((stake) => [stake.claims, stake.paid]),
      [[3, [0n, 7n]]],
    );
    assert.deepEqual(second.kept[0]?.edge, {
      slot: 600n,
      signatures: ["claimed c"],
    });
  });

  test("an endpoint that does not know the edge's transaction lists on, and the list ends at the first transaction below the edge", async () => {
    const bench = pastBench(OWNER);
    const about = await bench.about(0);
    const open = stakeMadeIn(100n, "made", about, 0);
    const claim = claimIn(6_000n, "claimed", about, sol(5n));
    bench.chain.transactions.set("claimed", claim);
    bench.chain.signatures.set(about.receipt, [
      listedAs(claim),
      ...listedRun(1_200, "older", 4_999n, timeOf(100n)),
    ]);
    const edge = { slot: 5_000n, signatures: ["not on this endpoint"] };
    const read = await readPast(depsOf(bench), 9_000n, [
      { edge, stakes: [open] },
    ]);
    /*- One page: the claim, and 999 transactions below the edge. None
        of those is taken, and no page further back is asked for. */
    assert.deepEqual(
      bench.lists.filter(({ address }) => address === about.receipt),
      [{ address: about.receipt, before: null, until: "not on this endpoint" }],
    );
    assert.deepEqual(bench.read, ["claimed"]);
    const paid = { ...open, paid: [0n, 5n], claims: 1 };
    assert.deepEqual(read, {
      stakes: [paid],
      complete: true,
      numbersRead: 2,
      kept: [
        { edge: { slot: 6_000n, signatures: ["claimed"] }, stakes: [paid] },
      ],
    });
  });

  test("every number with something kept is looked at, past the run of never-used numbers that ends the look", async () => {
    const bench = pastBench(OWNER);
    const deps = depsOf(bench, { slots: 10 });
    const three = await bench.tell(3, (about) => [
      stakeIn(100n, "made", about, 3),
    ]);
    /*- The stake is open, so the chain's present names its number. */
    const first = await readPast(deps, 500n, [], [3]);
    const made = stakeMadeIn(100n, "made", three, 3);
    assert.deepEqual(first.kept, [
      null,
      null,
      null,
      { edge: { slot: 100n, signatures: ["made"] }, stakes: [made] },
    ]);
    /*- Unstaked, it is no longer among the open stakes. Only what was
        kept says that number 3 was ever used. */
    await bench.tell(3, (about) => [
      stakeIn(100n, "made", about, 3),
      unstakeIn(600n, "unstaked", about, sol(2n)),
    ]);
    const second = await readPast(deps, 900n, first.kept);
    assert.deepEqual(second.stakes, [
      {
        ...made,
        endedAt: timeOf(600n),
        withdrawSignature: "unstaked",
        paid: [0n, 2n],
      },
    ]);
    /*- Numbers 0 to 3, then 4, which was never used. */
    assert.equal(second.numbersRead, 5);
    assert.equal(second.complete, true);
  });
});

describe("readWalletPast: a number's kept part moves only by a whole step", () => {
  test("a number with a transaction that could not be read keeps what it had, and the next read takes the step again", async () => {
    const bench = pastBench(OWNER);
    const deps = depsOf(bench);
    const zero = await bench.tell(0, (about) => [
      stakeIn(100n, "made", about, 0),
    ]);
    const first = await readPast(deps, 500n);
    const told = (about: PastAbout): Array<PastTransaction> => [
      stakeIn(100n, "made", about, 0),
      claimIn(600n, "claimed", about, sol(5n)),
    ];
    await bench.tell(0, told);
    /*- The endpoint lists the claim, and has no record of it. */
    bench.chain.transactions.delete("claimed");
    const second = await readPast(deps, 900n, first.kept);
    const made = stakeMadeIn(100n, "made", zero, 0);
    assert.deepEqual(second, {
      stakes: [made],
      complete: false,
      numbersRead: 2,
      kept: [{ edge: { slot: 100n, signatures: ["made"] }, stakes: [made] }],
    });
    /*- Now it has. */
    await bench.tell(0, told);
    const paid = { ...made, paid: [0n, 5n], claims: 1 };
    assert.deepEqual(await readPast(deps, 900n, second.kept), {
      stakes: [paid],
      complete: true,
      numbersRead: 2,
      kept: [{ edge: { slot: 600n, signatures: ["claimed"] }, stakes: [paid] }],
    });
  });

  test("a number whose list was cut short keeps what it had, and the next read counts no claim twice", async () => {
    const bench = pastBench(OWNER);
    const zero = await bench.tell(0, (about) => [
      stakeIn(100n, "made", about, 0),
    ]);
    const first = await readPast(depsOf(bench, { maxPages: 1 }), 500n);
    /*- Newer than the stake: a claim, above 1,000 transactions that
        failed. One page does not reach back to the edge. */
    const claim = claimIn(3_000n, "claimed", zero, sol(5n));
    bench.chain.transactions.set("claimed", claim);
    bench.chain.signatures.set(zero.receipt, [
      listedAs(claim),
      ...listedRun(SIGNATURES_PER_READ, "refused", 2_000n, timeOf(0n), true),
      listedAs(stakeIn(100n, "made", zero, 0)),
    ]);
    const second = await readPast(
      depsOf(bench, { maxPages: 1 }),
      9_000n,
      first.kept,
    );
    const made = stakeMadeIn(100n, "made", zero, 0);
    const paid = { ...made, paid: [0n, 5n], claims: 1 };
    /*- The claim was read, and is told. The kept part stays below it. */
    assert.deepEqual(second, {
      stakes: [paid],
      complete: false,
      numbersRead: 2,
      kept: [{ edge: { slot: 100n, signatures: ["made"] }, stakes: [made] }],
    });
    /*- With the pages to reach the edge, the step is taken. */
    assert.deepEqual(await readPast(depsOf(bench), 9_000n, second.kept), {
      stakes: [paid],
      complete: true,
      numbersRead: 2,
      kept: [
        { edge: { slot: 3_000n, signatures: ["claimed"] }, stakes: [paid] },
      ],
    });
  });

  test("a final claim with no deposit before it leaves its number with nothing kept", async () => {
    const bench = pastBench(OWNER);
    await bench.tell(0, (about) => [claimIn(100n, "orphan", about, sol(5n))]);
    assert.deepEqual(await readPast(depsOf(bench), 500n), {
      stakes: [],
      complete: false,
      numbersRead: 2,
      kept: [],
    });
  });

  test("a final call on a stake that has ended leaves its number's kept part where it was", async () => {
    const bench = pastBench(OWNER);
    const deps = depsOf(bench);
    const told = (about: PastAbout): Array<PastTransaction> => [
      stakeIn(100n, "made", about, 0),
      unstakeIn(200n, "unstaked", about, sol(2n)),
    ];
    const zero = await bench.tell(0, told);
    const first = await readPast(deps, 500n);
    /*- A claim on a stake that has ended: the deposit between the two
        is missing from the list. */
    await bench.tell(0, (about) => [
      ...told(about),
      claimIn(600n, "stray", about, sol(5n)),
    ]);
    const ended = {
      ...stakeMadeIn(100n, "made", zero, 0),
      endedAt: timeOf(200n),
      withdrawSignature: "unstaked",
      paid: [0n, 2n],
    };
    assert.deepEqual(await readPast(deps, 900n, first.kept), {
      stakes: [ended],
      complete: false,
      numbersRead: 2,
      kept: [
        { edge: { slot: 200n, signatures: ["unstaked"] }, stakes: [ended] },
      ],
    });
  });

  test("a read that may take no more transactions keeps nothing of the numbers it did not read whole", async () => {
    const bench = pastBench(OWNER);
    await bench.tell(0, (about) => [
      stakeIn(100n, "made", about, 0),
      claimIn(200n, "claimed", about, sol(7n)),
      unstakeIn(300n, "unstaked", about, sol(1n)),
    ]);
    await bench.tell(1, (about) => [stakeIn(150n, "other", about, 1)]);
    const read = await readPast(depsOf(bench, { maxTransactions: 2 }), 500n);
    assert.deepEqual(bench.read, ["made", "claimed"]);
    assert.equal(read.complete, false);
    assert.deepEqual(read.kept, []);
  });

  test("a transaction that is not final and has no time leaves the read incomplete, and what is final is kept all the same", async () => {
    const bench = pastBench(OWNER);
    const zero = await bench.tell(0, (about) => [
      stakeIn(100n, "made", about, 0),
      inSlot(700n, pastOf("timeless", null, [claimCall(about, sol(5n))])),
    ]);
    const made = stakeMadeIn(100n, "made", zero, 0);
    assert.deepEqual(await readPast(depsOf(bench), 500n), {
      stakes: [made],
      complete: false,
      numbersRead: 2,
      kept: [{ edge: { slot: 100n, signatures: ["made"] }, stakes: [made] }],
    });
  });
});
