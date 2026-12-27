/**
 * Tests of the keeper of the wallets' pasts
 * (`lib/staking/wallet-pasts.ts`): each wallet's past kept for a
 * while, and read on from where its last read stopped.
 *
 * A read asks for the newest final slot, then lists each stake
 * number's transactions. What it found final is held, and the next
 * read of that wallet lists only what is newer. What is held can be
 * handed in from outside: how the two are joined is tested in
 * `wallet-pasts-join.test.ts`. It is counted by the pool's reward
 * vaults, so it is dropped when the pool names others.
 *
 * The pool is the model one, and the chain is held in memory, each
 * transaction in a slot the test states (`helpers/past-wallets.ts`).
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { WalletKept } from "../lib/staking/kept-past.ts";
import type { HistoryProgressView } from "../lib/staking/view-types.ts";
import { pastOfKept } from "../lib/staking/wallet-pasts.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import { CLOCK_START, settleAll } from "./helpers/fake-clock.ts";
import {
  claimIn,
  stakeIn,
  stakeMadeIn,
  timeOf,
  unstakeIn,
} from "./helpers/past-slots.ts";
import {
  AT,
  CACHE_MS,
  OWNER,
  VAULTS,
  keeper,
  oneStake,
  sol,
  staked,
} from "./helpers/past-wallets.ts";
import { transferFrom, type PastAbout } from "./helpers/service-past.ts";
import {
  modelShape,
  modelSnapshot,
  modelStake,
  walletSnapshot,
} from "./helpers/staking-model.ts";

/** A keeper that is reading nothing, as it tells its progress. */
const IDLE: HistoryProgressView = {
  reading: false,
  numbers: 0,
  transactions: 0,
};

describe("createWalletPasts: a read", () => {
  test("a read asks for the newest final slot before it lists anything, and holds what it found final", async () => {
    const { bench, pasts, read } = keeper();
    const zero = await staked(bench);
    assert.equal(pasts.kept(AT.wallet), null);
    const found = await read(AT.wallet, false);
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
    assert.deepEqual(found, {
      past: { stakes: [made], complete: true, numbersRead: 2, kept: numbers },
      readAt: CLOCK_START,
    });
    assert.deepEqual(pasts.kept(AT.wallet), {
      rewardVaults: VAULTS,
      numbers,
      readAt: CLOCK_START,
    });
  });

  test("a read waits until the provider of the past has got as far as the pool was read, and asks it nothing before", async () => {
    const { bench, pool, read } = keeper();
    await staked(bench);
    let caughtUp: () => void = () => undefined;
    bench.watch.reach = () =>
      new Promise((resolve) => {
        caughtUp = resolve;
      });
    const reading = read(AT.wallet, false);
    await settleAll();
    assert.deepEqual(bench.waits, [pool.snapshot.slot]);
    assert.deepEqual(bench.chain.asked, []);
    caughtUp();
    assert.equal((await reading).past.stakes.length, 1);
    /*- The wait is for the slot of the pool's read, so a stake that
        read saw open is in the past too. The next read waits for its
        own. */
    bench.watch.reach = null;
    pool.snapshot = { ...pool.snapshot, slot: pool.snapshot.slot + 40n };
    await read(AT.wallet, true);
    assert.deepEqual(bench.waits.at(-1), pool.snapshot.slot);
  });

  test("a read asked for again while it is young enough asks the chain nothing", async () => {
    const { bench, clock, read } = keeper();
    await staked(bench);
    const first = await read(AT.wallet, false);
    const asked = bench.chain.asked.length;
    await clock.advance(CACHE_MS - 1);
    assert.equal(await read(AT.wallet, false), first);
    assert.equal(bench.chain.asked.length, asked);
  });

  test("reads of one wallet asked for together share one read of the chain", async () => {
    const { bench, read } = keeper();
    await staked(bench);
    const [one, other] = await Promise.all([
      read(AT.wallet, false),
      read(AT.wallet, false),
    ]);
    assert.equal(one, other);
    assert.deepEqual(bench.tips, ["finalized"]);
    assert.deepEqual(bench.read, ["made"]);
  });

  test("once a read is too old, the next lists only what is newer than what is held, and reads only that", async () => {
    const { bench, clock, pasts, read } = keeper();
    const zero = await staked(bench);
    await read(AT.wallet, false);
    await bench.tell(0, (about) => [
      ...oneStake("made")(about),
      claimIn(600n, "claimed", about, sol(5n)),
    ]);
    bench.makeFinal(900n);
    bench.clearNotes();
    await clock.advance(CACHE_MS);
    const found = await read(AT.wallet, false);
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
    assert.deepEqual(found, {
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
    const { bench, read } = keeper();
    await staked(bench);
    const first = await read(AT.wallet, false);
    await bench.tell(0, (about) => [
      ...oneStake("made")(about),
      claimIn(600n, "claimed", about, sol(5n)),
    ]);
    bench.clearNotes();
    const second = await read(AT.wallet, true);
    assert.deepEqual(bench.tips, ["finalized"]);
    assert.equal(bench.lists[0]?.until, "made");
    assert.deepEqual(bench.read, ["claimed"]);
    assert.equal(first.past.stakes[0]?.claims, 0);
    assert.equal(second.past.stakes[0]?.claims, 1);
  });

  test("forgetting a wallet's read makes the next read ask the chain again, on from what is held", async () => {
    const { bench, pasts, read } = keeper();
    await staked(bench);
    await read(AT.wallet, false);
    bench.clearNotes();
    pasts.forget(AT.wallet);
    assert.notEqual(pasts.kept(AT.wallet), null);
    await read(AT.wallet, false);
    assert.deepEqual(bench.tips, ["finalized"]);
    assert.equal(bench.lists[0]?.until, "made");
    assert.deepEqual(bench.read, []);
    /*- A wallet that was never read has nothing to forget. */
    pasts.forget(dummyAddress(71));
  });

  test("the numbers of the wallet's open stakes are looked at, however far beyond the run of never-used numbers", async () => {
    const { bench, pool, read } = keeper();
    const three = await bench.tell(3, (about) => [
      stakeIn(100n, "made", about, 3),
    ]);
    bench.makeFinal(500n);
    pool.snapshot = walletSnapshot({ stakes: [modelStake(3)] });
    const found = await read(AT.wallet, false);
    assert.deepEqual(found.past.stakes, [stakeMadeIn(100n, "made", three, 3)]);
    /*- Numbers 0 to 3, then 4, which was never used. */
    assert.equal(found.past.numbersRead, 5);
  });

  test("how far a read under way has got is told, and nothing once it is over", async () => {
    const { bench, pasts, read } = keeper();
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
    await read(AT.wallet, false);
    /*- As each transaction is asked for: the numbers looked at and the
        transactions read before it. Another wallet has no read. */
    assert.deepEqual(seen, [
      ["made", { reading: true, numbers: 0, transactions: 0 }, IDLE],
      ["claimed", { reading: true, numbers: 0, transactions: 1 }, IDLE],
      ["other", { reading: true, numbers: 1, transactions: 2 }, IDLE],
    ]);
    assert.deepEqual(pasts.progress(AT.wallet), IDLE);
  });

  test("a read under way is not let go, however many wallets are asked about meanwhile: the wallet's next request shares it", async () => {
    const { bench, read } = keeper();
    await staked(bench);
    let caughtUp: () => void = () => undefined;
    bench.watch.reach = () =>
      new Promise((resolve) => {
        caughtUp = resolve;
      });
    const slow = read(AT.wallet, false);
    await settleAll();
    bench.watch.reach = null;
    /*- Two wallets' reads are kept here, and four are asked for. */
    for (const n of [71, 72, 73]) {
      await read(dummyAddress(n), false);
    }
    const again = read(AT.wallet, false);
    caughtUp();
    assert.equal(await again, await slow);
    assert.deepEqual(bench.read, ["made"]);
  });

  test("a read that fails holds nothing, is no longer under way, and the next one asks again", async () => {
    const { bench, pasts, read } = keeper();
    await staked(bench);
    bench.chain.state.failure = (method) =>
      method === "signatures" ? new Error("the endpoint is down") : null;
    await assert.rejects(read(AT.wallet, false), {
      message: "the endpoint is down",
    });
    assert.equal(pasts.kept(AT.wallet), null);
    assert.deepEqual(pasts.progress(AT.wallet), IDLE);
    bench.chain.state.failure = null;
    const found = await read(AT.wallet, false);
    assert.equal(found.past.complete, true);
    assert.equal(found.past.stakes.length, 1);
  });
});

describe("createWalletPasts: what is held", () => {
  test("when the pool names other reward vaults, what is held of a wallet is dropped, and its past is read from its start", async () => {
    const { bench, pasts, pool, read } = keeper();
    const other = dummyAddress(70);
    const zero = await bench.tell(0, (about) => [
      stakeIn(100n, "made", about, 0),
      claimIn(200n, "claimed", about, [
        transferFrom(AT.solRewards, 7n),
        transferFrom(other, 9n),
      ]),
    ]);
    bench.makeFinal(500n);
    const first = await read(AT.wallet, false);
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
    const second = await read(AT.wallet, true);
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
    const { bench, pasts, read } = keeper();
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
    const found = await read(AT.wallet, false);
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
    assert.deepEqual(found.past.stakes, [ended]);
    assert.deepEqual(pasts.kept(AT.wallet), {
      rewardVaults: VAULTS,
      numbers: [
        { edge: { slot: 600n, signatures: ["unstaked"] }, stakes: [ended] },
      ],
      readAt: CLOCK_START,
    });
  });

  test("no more wallets' pasts are held than the configured number: the one read longest ago is let go", async () => {
    const { bench, pasts, read } = keeper();
    const second = dummyAddress(71);
    const third = dummyAddress(72);
    const zero = await staked(bench);
    await staked(bench, "made by the second", second);
    await staked(bench, "made by the third", third);
    await read(AT.wallet, false);
    await read(second, false);
    assert.notEqual(pasts.kept(AT.wallet), null);
    await read(third, false);
    assert.equal(pasts.kept(AT.wallet), null);
    assert.notEqual(pasts.kept(second), null);
    assert.notEqual(pasts.kept(third), null);
    /*- The third wallet's read is kept still. */
    bench.clearNotes();
    await read(third, false);
    assert.deepEqual(bench.tips, []);
    /*- The first wallet's is not, and nothing is held of its past: it
        is read again from its start. */
    await read(AT.wallet, false);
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
