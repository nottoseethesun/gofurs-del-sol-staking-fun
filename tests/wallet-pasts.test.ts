/**
 * Tests of the keeper of the wallets' pasts
 * (`lib/staking/wallet-pasts.ts`): each wallet's past kept for a
 * while, and read on from where its last read stopped.
 *
 * A read asks for the newest final slot, then lists each stake
 * number's transactions. What it found final is held, and the next
 * read of that wallet lists only what is newer. What is held can be
 * handed in from outside, and is taken only for a wallet of which
 * nothing is held. It is counted by the pool's reward vaults, so it is
 * dropped when the pool names others.
 *
 * The pool is the model one (`helpers/staking-model.ts`), and the
 * chain is held in memory, each transaction in a slot the test states
 * (`helpers/past-bench.ts`, `helpers/past-slots.ts`).
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { Address } from "@solana/kit";
import type {
  PastTransaction,
  PastTransfer,
} from "../lib/chain/past-transaction.ts";
import type { WalletKept } from "../lib/staking/kept-past.ts";
import type { PoolSnapshot } from "../lib/staking/pool-reader.ts";
import type { HistoryProgressView } from "../lib/staking/view-types.ts";
import {
  createWalletPasts,
  pastOfKept,
  type WalletPasts,
} from "../lib/staking/wallet-pasts.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import {
  CLOCK_START,
  fakeClock,
  type FakeClock,
} from "./helpers/fake-clock.ts";
import { pastBench, type PastBench } from "./helpers/past-bench.ts";
import {
  claimIn,
  stakeIn,
  stakeMadeIn,
  timeOf,
  unstakeIn,
} from "./helpers/past-slots.ts";
import { transferFrom, type PastAbout } from "./helpers/service-past.ts";
import {
  model,
  modelShape,
  modelSnapshot,
  modelStake,
  walletSnapshot,
} from "./helpers/staking-model.ts";

/** The model pool's accounts, and its one wallet. */
const AT = model();

/** The program, the pool, and the wallet whose past is read. */
const OWNER = {
  program: AT.program,
  stakePool: AT.stakePool,
  wallet: AT.wallet,
};

/** The model pool's reward vaults, in the pool's order. */
const VAULTS = [AT.tokenRewards, AT.solRewards];

/** How long a wallet's past is kept, in ms: not the shipped time. */
const CACHE_MS = 60_000;

/** A keeper that is reading nothing, as it tells its progress. */
const IDLE: HistoryProgressView = {
  reading: false,
  numbers: 0,
  transactions: 0,
};

/** A keeper of the wallets' pasts over a chain held in memory. */
interface Keeper {
  /** The chain, and the noted reads of it. */
  readonly bench: PastBench;
  /** The clock the keeper reads. */
  readonly clock: FakeClock;
  /** The keeper. */
  readonly pasts: WalletPasts;
  /** The pool as a read finds it: a test may put another in its place. */
  readonly pool: { snapshot: PoolSnapshot };
}

/**
 * Makes a keeper of the wallets' pasts. It holds two wallets' pasts at
 * most, and its look for stakes ends after one number never used:
 * neither is the shipped value.
 *
 * @returns The keeper, and what a test reads and changes.
 */
function keeper(): Keeper {
  const bench = pastBench(OWNER);
  const clock = fakeClock();
  const pool = { snapshot: modelSnapshot() };
  const pasts = createWalletPasts({
    chain: bench.client,
    snapshotOf: () => Promise.resolve(pool.snapshot),
    slots: 6,
    walletsKept: 2,
    history: {
      maxPages: 3,
      emptyRun: 1,
      cacheMs: CACHE_MS,
      transactionsKept: 50,
    },
    now: clock.clock.now,
  });
  return { bench, clock, pasts, pool };
}

/**
 * What a call paid out of the model pool's second reward vault.
 *
 * @param amount - How much, in the token's smallest unit.
 * @returns The one transfer.
 */
function sol(amount: bigint): ReadonlyArray<PastTransfer> {
  return [transferFrom(AT.solRewards, amount)];
}

/**
 * The past of a stake number that holds one stake, made in slot 100.
 *
 * @param signature - The signature of the transaction that made it.
 * @returns The number's transactions, given its accounts.
 */
function oneStake(
  signature: string,
): (about: PastAbout) => Array<PastTransaction> {
  return (about) => [stakeIn(100n, signature, about, 0)];
}

/**
 * Puts on the chain a stake number 0 that holds one stake, made in
 * slot 100, with slot 500 the newest final one.
 *
 * @param bench - The chain.
 * @param signature - The signature of the transaction that made it.
 * @param wallet - The wallet, when it is not the model's.
 * @returns The number's accounts.
 */
async function staked(
  bench: PastBench,
  signature = "made",
  wallet?: Address,
): Promise<PastAbout> {
  bench.makeFinal(500n);
  return bench.tell(0, oneStake(signature), wallet);
}

describe("createWalletPasts: a read", () => {
  test("a read asks for the newest final slot before it lists anything, and holds what it found final", async () => {
    const { bench, pasts } = keeper();
    const zero = await staked(bench);
    assert.equal(pasts.kept(AT.wallet), null);
    const read = await pasts.read(AT.wallet, false);
    assert.deepEqual(bench.tips, ["finalized"]);
    /*- The tip first. Then number 0's list and its one transaction,
        and the list of number 1, which was never used. */
    assert.deepEqual(bench.chain.asked, [
      "tip",
      "signatures",
      "transaction",
      "signatures",
    ]);
    const made = stakeMadeIn(100n, "made", zero, 0);
    const numbers = [
      { edge: { slot: 100n, signatures: ["made"] }, stakes: [made] },
    ];
    assert.deepEqual(read, {
      past: { stakes: [made], complete: true, numbersRead: 2, kept: numbers },
      readAt: CLOCK_START,
    });
    assert.deepEqual(pasts.kept(AT.wallet), {
      rewardVaults: VAULTS,
      numbers,
      readAt: CLOCK_START,
    });
  });

  test("a read asked for again while it is young enough asks the chain nothing", async () => {
    const { bench, clock, pasts } = keeper();
    await staked(bench);
    const first = await pasts.read(AT.wallet, false);
    const asked = bench.chain.asked.length;
    await clock.advance(CACHE_MS - 1);
    assert.equal(await pasts.read(AT.wallet, false), first);
    assert.equal(bench.chain.asked.length, asked);
  });

  test("reads of one wallet asked for together share one read of the chain", async () => {
    const { bench, pasts } = keeper();
    await staked(bench);
    const [one, other] = await Promise.all([
      pasts.read(AT.wallet, false),
      pasts.read(AT.wallet, false),
    ]);
    assert.equal(one, other);
    assert.deepEqual(bench.tips, ["finalized"]);
    assert.deepEqual(bench.read, ["made"]);
  });

  test("once a read is too old, the next lists only what is newer than what is held, and reads only that", async () => {
    const { bench, clock, pasts } = keeper();
    const zero = await staked(bench);
    await pasts.read(AT.wallet, false);
    await bench.tell(0, (about) => [
      ...oneStake("made")(about),
      claimIn(600n, "claimed", about, sol(5n)),
    ]);
    bench.makeFinal(900n);
    bench.clearNotes();
    await clock.advance(CACHE_MS);
    const read = await pasts.read(AT.wallet, false);
    assert.deepEqual(bench.tips, ["finalized"]);
    assert.deepEqual(bench.lists, [
      { address: zero.receipt, before: null, until: "made" },
      { address: (await bench.about(1)).receipt, before: null, until: null },
    ]);
    assert.deepEqual(bench.read, ["claimed"]);
    const paid = {
      ...stakeMadeIn(100n, "made", zero, 0),
      paid: [0n, 5n],
      claims: 1,
    };
    const numbers = [
      { edge: { slot: 600n, signatures: ["claimed"] }, stakes: [paid] },
    ];
    assert.deepEqual(read, {
      past: { stakes: [paid], complete: true, numbersRead: 2, kept: numbers },
      readAt: CLOCK_START + CACHE_MS,
    });
    assert.deepEqual(pasts.kept(AT.wallet), {
      rewardVaults: VAULTS,
      numbers,
      readAt: CLOCK_START + CACHE_MS,
    });
  });

  test("a fresh read is made at once, on from what is held", async () => {
    const { bench, pasts } = keeper();
    await staked(bench);
    const first = await pasts.read(AT.wallet, false);
    await bench.tell(0, (about) => [
      ...oneStake("made")(about),
      claimIn(600n, "claimed", about, sol(5n)),
    ]);
    bench.clearNotes();
    const second = await pasts.read(AT.wallet, true);
    assert.deepEqual(bench.tips, ["finalized"]);
    assert.equal(bench.lists[0]?.until, "made");
    assert.deepEqual(bench.read, ["claimed"]);
    assert.equal(first.past.stakes[0]?.claims, 0);
    assert.equal(second.past.stakes[0]?.claims, 1);
  });

  test("forgetting a wallet's read makes the next read ask the chain again, on from what is held", async () => {
    const { bench, pasts } = keeper();
    await staked(bench);
    await pasts.read(AT.wallet, false);
    bench.clearNotes();
    pasts.forget(AT.wallet);
    assert.notEqual(pasts.kept(AT.wallet), null);
    await pasts.read(AT.wallet, false);
    assert.deepEqual(bench.tips, ["finalized"]);
    assert.equal(bench.lists[0]?.until, "made");
    assert.deepEqual(bench.read, []);
    /*- A wallet that was never read has nothing to forget. */
    pasts.forget(dummyAddress(71));
  });

  test("the numbers of the wallet's open stakes are looked at, however far beyond the run of never-used numbers", async () => {
    const { bench, pasts, pool } = keeper();
    const three = await bench.tell(3, (about) => [
      stakeIn(100n, "made", about, 3),
    ]);
    bench.makeFinal(500n);
    pool.snapshot = walletSnapshot({ stakes: [modelStake(3)] });
    const read = await pasts.read(AT.wallet, false);
    assert.deepEqual(read.past.stakes, [stakeMadeIn(100n, "made", three, 3)]);
    /*- Numbers 0 to 3, then 4, which was never used. */
    assert.equal(read.past.numbersRead, 5);
  });

  test("how far a read under way has got is told, and nothing once it is over", async () => {
    const { bench, pasts } = keeper();
    await bench.tell(0, (about) => [
      stakeIn(100n, "made", about, 0),
      claimIn(200n, "claimed", about, sol(7n)),
    ]);
    await bench.tell(1, (about) => [stakeIn(150n, "other", about, 1)]);
    assert.deepEqual(pasts.progress(AT.wallet), IDLE);
    const seen: Array<[string, HistoryProgressView, HistoryProgressView]> = [];
    bench.watch.transaction = (signature) => {
      seen.push([
        signature,
        pasts.progress(AT.wallet),
        pasts.progress(dummyAddress(71)),
      ]);
    };
    await pasts.read(AT.wallet, false);
    /*- As each transaction is asked for: the numbers looked at and the
        transactions read before it. Another wallet has no read. */
    assert.deepEqual(seen, [
      ["made", { reading: true, numbers: 0, transactions: 0 }, IDLE],
      ["claimed", { reading: true, numbers: 0, transactions: 1 }, IDLE],
      ["other", { reading: true, numbers: 1, transactions: 2 }, IDLE],
    ]);
    assert.deepEqual(pasts.progress(AT.wallet), IDLE);
  });

  test("a read that fails holds nothing, is no longer under way, and the next one asks again", async () => {
    const { bench, pasts } = keeper();
    await staked(bench);
    bench.chain.state.failure = (method) =>
      method === "signatures" ? new Error("the endpoint is down") : null;
    await assert.rejects(pasts.read(AT.wallet, false), {
      message: "the endpoint is down",
    });
    assert.equal(pasts.kept(AT.wallet), null);
    assert.deepEqual(pasts.progress(AT.wallet), IDLE);
    bench.chain.state.failure = null;
    const read = await pasts.read(AT.wallet, false);
    assert.equal(read.past.complete, true);
    assert.equal(read.past.stakes.length, 1);
  });
});

describe("createWalletPasts: what is held", () => {
  test("when the pool names other reward vaults, what is held of a wallet is dropped, and its past is read from its start", async () => {
    const { bench, pasts, pool } = keeper();
    const other = dummyAddress(70);
    const zero = await bench.tell(0, (about) => [
      stakeIn(100n, "made", about, 0),
      claimIn(200n, "claimed", about, [
        transferFrom(AT.solRewards, 7n),
        transferFrom(other, 9n),
      ]),
    ]);
    bench.makeFinal(500n);
    const first = await pasts.read(AT.wallet, false);
    assert.deepEqual(first.past.stakes[0]?.paid, [0n, 7n]);
    /*- The pool pays its second reward from another vault now. */
    pool.snapshot = modelSnapshot({
      shape: modelShape({
        rewards: [
          { index: 0, vault: AT.tokenRewards, token: AT.token },
          { index: 1, vault: other, token: AT.wrappedSol },
        ],
      }),
    });
    bench.clearNotes();
    const second = await pasts.read(AT.wallet, true);
    assert.deepEqual(bench.lists[0], {
      address: zero.receipt,
      before: null,
      until: null,
    });
    /*- What the stake was paid is counted by the vaults the pool names
        now. */
    const paid = {
      ...stakeMadeIn(100n, "made", zero, 0),
      paid: [0n, 9n],
      claims: 1,
    };
    assert.deepEqual(second.past.stakes, [paid]);
    assert.deepEqual(pasts.kept(AT.wallet), {
      rewardVaults: [AT.tokenRewards, other],
      numbers: [
        { edge: { slot: 200n, signatures: ["claimed"] }, stakes: [paid] },
      ],
      readAt: CLOCK_START,
    });
  });

  test("what was kept elsewhere is taken for a wallet of which nothing is held, and the next read goes on from it", async () => {
    const { bench, pasts } = keeper();
    const zero = await bench.tell(0, (about) => [
      stakeIn(100n, "made", about, 0),
      claimIn(200n, "claimed", about, sol(7n)),
      unstakeIn(600n, "unstaked", about, sol(2n)),
    ]);
    bench.makeFinal(900n);
    const open = {
      ...stakeMadeIn(100n, "made", zero, 0),
      paid: [0n, 7n],
      claims: 1,
    };
    const kept: WalletKept = {
      rewardVaults: VAULTS,
      numbers: [
        { edge: { slot: 200n, signatures: ["claimed"] }, stakes: [open] },
      ],
      readAt: CLOCK_START - 1_000,
    };
    assert.equal(pasts.seed(AT.wallet, kept), true);
    assert.deepEqual(pasts.kept(AT.wallet), kept);
    assert.deepEqual(bench.chain.asked, []);
    const read = await pasts.read(AT.wallet, false);
    assert.deepEqual(bench.lists[0], {
      address: zero.receipt,
      before: null,
      until: "claimed",
    });
    assert.deepEqual(bench.read, ["unstaked"]);
    /*- The unstake lands on the stake that was handed in open. */
    const ended = {
      ...open,
      endedAt: timeOf(600n),
      withdrawSignature: "unstaked",
      paid: [0n, 9n],
    };
    assert.deepEqual(read.past.stakes, [ended]);
    assert.deepEqual(pasts.kept(AT.wallet), {
      rewardVaults: VAULTS,
      numbers: [
        { edge: { slot: 600n, signatures: ["unstaked"] }, stakes: [ended] },
      ],
      readAt: CLOCK_START,
    });
  });

  test("what was kept elsewhere is not taken for a wallet whose past the app has read itself", async () => {
    const { bench, pasts } = keeper();
    await staked(bench);
    await pasts.read(AT.wallet, false);
    const held = pasts.kept(AT.wallet);
    const older: WalletKept = { rewardVaults: VAULTS, numbers: [], readAt: 0 };
    assert.equal(pasts.seed(AT.wallet, older), false);
    assert.equal(pasts.kept(AT.wallet), held);
    assert.equal(held?.numbers.length, 1);
  });

  test("what was kept elsewhere is taken once for a wallet, and for each wallet by itself", () => {
    const { pasts } = keeper();
    const other = dummyAddress(71);
    const first: WalletKept = { rewardVaults: VAULTS, numbers: [], readAt: 1 };
    const second: WalletKept = { rewardVaults: VAULTS, numbers: [], readAt: 2 };
    assert.equal(pasts.seed(AT.wallet, first), true);
    assert.equal(pasts.seed(AT.wallet, second), false);
    assert.equal(pasts.kept(AT.wallet), first);
    assert.equal(pasts.kept(other), null);
    assert.equal(pasts.seed(other, second), true);
    assert.equal(pasts.kept(other), second);
  });

  test("what was kept elsewhere is still taken after a read that failed", async () => {
    const { bench, pasts } = keeper();
    await staked(bench);
    bench.chain.state.failure = (method) =>
      method === "tip" ? new Error("no answer") : null;
    await assert.rejects(pasts.read(AT.wallet, false), {
      message: "no answer",
    });
    const kept: WalletKept = { rewardVaults: VAULTS, numbers: [], readAt: 1 };
    assert.equal(pasts.seed(AT.wallet, kept), true);
  });

  test("no more wallets' pasts are held than the configured number: the one read longest ago is let go", async () => {
    const { bench, pasts } = keeper();
    const second = dummyAddress(71);
    const third = dummyAddress(72);
    const zero = await staked(bench);
    await staked(bench, "made by the second", second);
    await staked(bench, "made by the third", third);
    await pasts.read(AT.wallet, false);
    await pasts.read(second, false);
    assert.notEqual(pasts.kept(AT.wallet), null);
    await pasts.read(third, false);
    assert.equal(pasts.kept(AT.wallet), null);
    assert.notEqual(pasts.kept(second), null);
    assert.notEqual(pasts.kept(third), null);
    /*- The third wallet's read is kept still. */
    bench.clearNotes();
    await pasts.read(third, false);
    assert.deepEqual(bench.tips, []);
    /*- The first wallet's is not, and nothing is held of its past: it
        is read again from its start. */
    await pasts.read(AT.wallet, false);
    assert.deepEqual(bench.tips, ["finalized"]);
    assert.deepEqual(bench.lists[0], {
      address: zero.receipt,
      before: null,
      until: null,
    });
  });
});

describe("pastOfKept", () => {
  /**
   * The accounts a call on one of the model wallet's stake numbers
   * names, its receipt at a made-up address.
   *
   * @param nonce - The stake number.
   * @returns The accounts.
   */
  const about = (nonce: number): PastAbout => ({
    ...OWNER,
    receipt: dummyAddress(100 + nonce),
  });

  test("what is held tells the stakes of every number, oldest first, as a whole past", () => {
    const ended = {
      ...stakeMadeIn(100n, "made", about(0), 0),
      endedAt: timeOf(200n),
      withdrawSignature: "unstaked",
    };
    const again = stakeMadeIn(600n, "made again", about(0), 0);
    const middle = stakeMadeIn(300n, "other", about(2), 2);
    const twin = stakeMadeIn(100n, "twin", about(3), 3);
    const kept: WalletKept = {
      rewardVaults: VAULTS,
      numbers: [
        {
          edge: { slot: 600n, signatures: ["made again"] },
          stakes: [ended, again],
        },
        null,
        { edge: { slot: 300n, signatures: ["other"] }, stakes: [middle] },
        { edge: { slot: 100n, signatures: ["twin"] }, stakes: [twin] },
      ],
      readAt: CLOCK_START,
    };
    assert.deepEqual(pastOfKept(kept), {
      /*- By when each was made, and the two of one moment by number. */
      stakes: [ended, twin, middle, again],
      complete: true,
      numbersRead: 4,
      kept: kept.numbers,
    });
  });

  test("nothing held tells of no stake", () => {
    const kept: WalletKept = { rewardVaults: VAULTS, numbers: [], readAt: 0 };
    assert.deepEqual(pastOfKept(kept), {
      stakes: [],
      complete: true,
      numbersRead: 0,
      kept: [],
    });
  });
});
