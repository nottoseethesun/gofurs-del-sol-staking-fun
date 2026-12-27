/**
 * Tests of the kept past through the staking service itself
 * (`lib/staking/service.ts`): what one run of the app gives a page's
 * browser to keep, and what the next run does with it.
 *
 * - **Given to keep.** Once a read of the past is over, the service
 *   gives the final part of it in its stored shape: the pool's
 *   transactions counted by day, and each of the wallet's stake
 *   numbers with its stakes. A transaction the network has not made
 *   final is shown, and is not given to keep until it is.
 * - **Taken back.** A run that holds nothing takes what a browser
 *   kept. It tells the wallet's stakes over time from it with no read
 *   of the chain's past, and afterward lists only what is newer and
 *   reads no transaction it was handed.
 * - **Never a source.** A kept past that does not fit the network, the
 *   pool or the wallet is passed over with a line in the log, and the
 *   past is read from the network as it is with nothing kept.
 * - **The host's to allow.** A run whose settings have the browsers keep
 *   nothing takes nothing from one either.
 *
 * Each run is the service as the app's entry point builds it, with the
 * app's own keeper of the pool's past, over the chain held in memory
 * of `helpers/kept-world.ts`. That module's table is the chain's past
 * every figure below is worked out from.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { KeptPool, KeptWallet } from "../lib/staking/kept-past.ts";
import type { HistoryView, KeptView } from "../lib/staking/view-types.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import { CLOCK_START, fakeClock } from "./helpers/fake-clock.ts";
import { handedOver } from "./helpers/kept-samples.ts";
import {
  keptService,
  keptWorld,
  type KeptService,
  type KeptServiceOptions,
  type KeptWorld,
} from "./helpers/kept-world.ts";
import { DAY, WORLD_TIME } from "./helpers/service-world.ts";

/** A day, in milliseconds. */
const DAY_MS = 86_400_000;

/** The fake clock's first reading, when the first run reads the past. */
const FIRST_READ = "2026-10-07T12:00:00.000Z";

/** What the log says of a pool's past that is passed over. */
const UNFIT_POOL =
  "[history] what a browser kept of the pool's past does not fit this pool: it is read from the network instead";

/** What the log says of a wallet's past that is passed over. */
const UNFIT_WALLET =
  "[history] what a browser kept of a wallet's past does not fit this pool: it is read from the network instead";

/**
 * Text as long as an address, which the check of a request's body
 * lets through, and which is no address: base58 has no hyphen.
 */
const NO_ADDRESS = "not-a-wallet-but-as-long-as-one-is";

/**
 * The pool's transactions by day as a browser keeps them: from
 * 2026-03-21, which is day 20,533 since 1970, one transaction on each
 * of the days named.
 *
 * @param days - Each day that had a transaction, counted from the
 *   first; the last one named is the last day kept.
 * @returns The count of each day, with a zero for a day that had none.
 */
function oneEach(days: ReadonlyArray<number>): Array<number> {
  const counts = Array.from({ length: (days.at(-1) ?? 0) + 1 }, () => 0);
  for (const day of days) {
    counts[day] = 1;
  }
  return counts;
}

/**
 * The pool's past as a browser keeps it once the four transactions of
 * the world's table are final: made on 2026-03-21, and 100, 200 and
 * 230 days later.
 *
 * @param at - The world.
 * @param readAt - When the past was read, in ms since 1970.
 * @returns The stored shape.
 */
function poolOfFour(at: KeptWorld, readAt: number): KeptPool {
  const { world } = at.made;
  return {
    genesis: world.chain.state.genesisHash,
    stakePool: world.pool.stakePool,
    at: readAt,
    edge: { slot: 400, signatures: [at.signed.claimed] },
    opened: Number(WORLD_TIME - 300n * DAY),
    from: 20_533,
    counts: oneEach([0, 100, 200, 230]),
  };
}

/**
 * The wallet's past as a browser keeps it once the four transactions
 * of the world's table are final: the open stake of number 0 with its
 * one claim, and the ended stake of number 1. Number 2 was never used,
 * so nothing is kept of it.
 *
 * @param at - The world.
 * @param readAt - When the past was read, in ms since 1970.
 * @returns The stored shape.
 */
function walletOfFour(at: KeptWorld, readAt: number): KeptWallet {
  const { world, wallet, stakedAt } = at.made;
  return {
    genesis: world.chain.state.genesisHash,
    stakePool: world.pool.stakePool,
    rewardVaults: [world.tokenRewards.vault, world.solRewards.vault],
    wallet,
    at: readAt,
    numbers: [
      {
        number: 0,
        edge: { slot: 400, signatures: [at.signed.claimed] },
        stakes: [
          {
            amount: "10000000",
            lockup: "94608000",
            from: Number(stakedAt),
            by: at.signed.madeOpen,
            paid: ["500000", "250000000"],
            claims: 1,
          },
        ],
      },
      {
        number: 1,
        edge: { slot: 200, signatures: [at.signed.endedEarlier] },
        stakes: [
          {
            amount: "4000000",
            lockup: "5184000",
            from: Number(WORLD_TIME - 300n * DAY),
            by: at.signed.madeEarlier,
            to: Number(WORLD_TIME - 200n * DAY),
            end: at.signed.endedEarlier,
            paid: ["0", "100000000"],
            claims: 0,
          },
        ],
      },
    ],
  };
}

/** A run that read the past of the wallet and of the pool. */
interface Earlier {
  /** The run. */
  readonly run: KeptService;
  /** The wallet's stakes over time, as it told them. */
  readonly view: HistoryView;
  /** What it gave a browser to keep. */
  readonly kept: KeptView;
}

/**
 * Starts a run of the app, and has it read the wallet's stakes over
 * time and the Stats figures, as a page does.
 *
 * @param at - The world.
 * @returns The run, and what it told and gave to keep.
 */
async function earlierRun(at: KeptWorld): Promise<Earlier> {
  const run = keptService(at.made.world);
  const view = await run.service.history(at.made.wallet, false);
  await run.service.stats("", false);
  return { run, view, kept: await run.service.takeKept(at.made.wallet) };
}

/**
 * Starts a run of the app a day later, which holds nothing, and hands
 * it what an earlier run gave a browser to keep, as a page does.
 *
 * @param at - The world.
 * @param kept - What the earlier run gave.
 * @param options - What else the later run is made with.
 * @returns The run, and the wallet's stakes over time it answered.
 */
async function laterRun(
  at: KeptWorld,
  kept: KeptView,
  options: KeptServiceOptions = {},
): Promise<{ run: KeptService; taken: HistoryView | null }> {
  const run = keptService(at.made.world, {
    clock: fakeClock(CLOCK_START + DAY_MS),
    ...options,
  });
  const { history } = await run.service.handKept(
    handedOver({
      pool: kept.pool,
      wallet: at.made.wallet,
      walletPast: kept.wallet,
    }),
  );
  return { run, taken: history };
}

describe("what a run of the app gives a browser to keep", () => {
  test("is nothing while it has read nothing of the past", async () => {
    const at = await keptWorld();
    const { world, wallet } = at.made;
    const run = keptService(world);
    assert.deepEqual(await run.service.takeKept(wallet), {
      pool: null,
      wallet: null,
    });
    assert.deepEqual(await run.service.takeKept(null), {
      pool: null,
      wallet: null,
    });
    assert.deepEqual(world.chain.asked, [], "the question reads nothing");
  });

  test("is the wallet's past, in its stored shape, once the wallet's stakes over time are read", async () => {
    const at = await keptWorld();
    const { world, wallet } = at.made;
    const run = keptService(world);
    await run.service.history(wallet, false);
    assert.deepEqual(await run.service.takeKept(wallet), {
      pool: null,
      wallet: walletOfFour(at, CLOCK_START),
    });
  });

  test("is the pool's past too, in its stored shape, once the Stats figures are read", async () => {
    const at = await keptWorld();
    const { kept, run } = await earlierRun(at);
    assert.deepEqual(kept, {
      pool: poolOfFour(at, CLOCK_START),
      wallet: walletOfFour(at, CLOCK_START),
    });
    assert.deepEqual(
      await run.service.takeKept(null),
      { pool: poolOfFour(at, CLOCK_START), wallet: null },
      "with no wallet named, the pool's past alone",
    );
    assert.deepEqual(
      await run.service.takeKept(dummyAddress(51)),
      { pool: poolOfFour(at, CLOCK_START), wallet: null },
      "nothing is held of a wallet that was not read",
    );
  });

  test("leaves out a transaction the network has not made final, which the page is still shown", async () => {
    const at = await keptWorld();
    /*- The network's newest final slot is 1,000. */
    at.claimAgain(1_500n);
    const run = keptService(at.made.world);
    const view = await run.service.history(at.made.wallet, false);
    const stats = await run.service.stats("", false);
    const open = view.stakes.find((stake) => stake.open);
    assert.deepEqual(open?.paid, ["600000", "250000000"]);
    assert.equal(open?.claims, 2);
    assert.deepEqual(stats.activity?.days.at(-1), {
      day: "2027-01-05",
      transactions: 1,
    });
    assert.deepEqual(await run.service.takeKept(at.made.wallet), {
      pool: poolOfFour(at, CLOCK_START),
      wallet: walletOfFour(at, CLOCK_START),
    });
  });

  test("takes such a transaction in at the next read after the network made it final", async () => {
    const at = await keptWorld();
    const { world, wallet } = at.made;
    at.claimAgain(1_500n);
    const run = keptService(world);
    await run.service.history(wallet, false);
    await run.service.stats("", false);
    world.chain.state.slot = 2_000n;
    run.clock.advance(600_000);
    await run.service.history(wallet, true);
    await run.service.stats("", true);
    const readAt = CLOCK_START + 600_000;
    const edge = { slot: 1_500, signatures: [at.signed.claimedAgain] };
    const [zero, one] = walletOfFour(at, readAt).numbers;
    const [open] = zero?.stakes ?? [];
    assert.deepEqual(await run.service.takeKept(wallet), {
      /*- The claim was on 2027-01-05, 290 days after the first day. */
      pool: {
        ...poolOfFour(at, readAt),
        edge,
        counts: oneEach([0, 100, 200, 230, 290]),
      },
      wallet: {
        ...walletOfFour(at, readAt),
        numbers: [
          {
            number: 0,
            edge,
            stakes: [{ ...open, paid: ["600000", "250000000"], claims: 2 }],
          },
          one,
        ],
      },
    });
  });
});

describe("a run that holds a wallet's past", () => {
  test("reads it again once a transaction of the wallet settles, and then lists only what is newer than what it holds", async () => {
    const at = await keptWorld();
    const { wallet } = at.made;
    const { run } = await earlierRun(at);
    const lists = run.heard.lists.length;
    const transactions = run.heard.transactions.length;
    /*- The claim lands in a slot the network has made final already. */
    at.claimAgain(900n);
    await run.service.history(wallet, false);
    assert.equal(run.heard.lists.length, lists, "the read is kept for a time");
    run.settle(wallet);
    const view = await run.service.history(wallet, false);
    const [zero, one, two] = at.receipts;
    assert.deepEqual(run.heard.lists.slice(lists), [
      { address: zero, until: at.signed.claimed },
      { address: one, until: at.signed.endedEarlier },
      { address: two, until: null },
    ]);
    assert.deepEqual(run.heard.transactions.slice(transactions), [
      at.signed.claimedAgain,
    ]);
    assert.equal(view.stakes.find((stake) => stake.open)?.claims, 2);
    const { wallet: kept } = await run.service.takeKept(wallet);
    assert.deepEqual(kept?.numbers[0]?.edge, {
      slot: 900,
      signatures: [at.signed.claimedAgain],
    });
  });
});

describe("a kept past handed to a run that holds nothing", () => {
  test("is answered with the wallet's stakes over time as the earlier run told them, as of its read, with nothing read of the chain's past", async () => {
    const at = await keptWorld();
    const earlier = await earlierRun(at);
    const mark = at.made.world.chain.asked.length;
    const { run, taken } = await laterRun(at, earlier.kept);
    assert.equal(earlier.view.readAt, CLOCK_START);
    assert.equal(earlier.view.stakes.length, 2);
    /*- The browser's copy tells of the stake numbers 0 and 1. The
        earlier run had looked at number 2 as well, and found it
        unused. */
    assert.deepEqual(taken, { ...earlier.view, numbersRead: 2 });
    assert.deepEqual(run.heard.lists, []);
    assert.deepEqual(run.heard.transactions, []);
    assert.deepEqual(
      [...new Set(at.made.world.chain.asked.slice(mark))],
      ["accounts"],
      "only the pool and the wallet's open stakes are read, as they are now",
    );
  });

  test("the log says of each past that it is taken, and as of when it was read", async () => {
    const at = await keptWorld();
    const earlier = await earlierRun(at);
    const { run } = await laterRun(at, earlier.kept);
    const said = run.logs.filter((line) => line.startsWith("[history]"));
    assert.deepEqual(said, [
      `[history] the pool's past is taken as a browser kept it, read ${FIRST_READ}: only what is newer is read`,
      `[history] the past of ${at.made.wallet} is taken as a browser kept it, read ${FIRST_READ}: only what is newer is read`,
    ]);
    assert.deepEqual(run.poolLogs, []);
  });

  test("the next read of the wallet's past lists only what is newer than each stake number's edge, and reads no transaction it was handed", async () => {
    const at = await keptWorld();
    const earlier = await earlierRun(at);
    const { run } = await laterRun(at, earlier.kept);
    const view = await run.service.history(at.made.wallet, false);
    const [zero, one, two] = at.receipts;
    assert.deepEqual(run.heard.lists, [
      { address: zero, until: at.signed.claimed },
      { address: one, until: at.signed.endedEarlier },
      { address: two, until: null },
    ]);
    assert.deepEqual(run.heard.transactions, []);
    assert.deepEqual(view, {
      ...earlier.view,
      readAt: CLOCK_START + DAY_MS,
    });
  });

  test("a transaction that landed since is the one transaction read, and is added to what was handed", async () => {
    const at = await keptWorld();
    const earlier = await earlierRun(at);
    at.claimAgain(1_500n);
    at.made.world.chain.state.slot = 2_000n;
    const { run } = await laterRun(at, earlier.kept);
    const view = await run.service.history(at.made.wallet, false);
    assert.deepEqual(run.heard.transactions, [at.signed.claimedAgain]);
    const [ended, open] = view.stakes;
    assert.deepEqual(ended, earlier.view.stakes[0]);
    assert.equal(open?.open, true);
    assert.deepEqual(open?.paid, ["600000", "250000000"]);
    assert.equal(open?.claims, 2);
    assert.equal(view.complete, true);
  });

  test("the next read of the Stats figures lists the pool's transactions only down to the kept edge, and counts the same days", async () => {
    const at = await keptWorld();
    const earlier = await earlierRun(at);
    const before = await earlier.run.service.stats("", false);
    at.claimAgain(1_500n);
    at.made.world.chain.state.slot = 2_000n;
    const { run } = await laterRun(at, earlier.kept);
    const stats = await run.service.stats("", false);
    assert.deepEqual(run.heard.lists, [
      { address: at.made.world.pool.stakePool, until: at.signed.claimed },
    ]);
    assert.equal(before.activity?.days.length, 4);
    assert.deepEqual(stats.activity?.days, [
      ...(before.activity?.days ?? []),
      { day: "2027-01-05", transactions: 1 },
    ]);
    assert.equal(stats.activity?.complete, true);
    assert.equal(stats.activity?.from, "2026-03-21");
  });

  test("the overview says when the pool opened from the kept past alone, and lists nothing for it", async () => {
    const at = await keptWorld();
    const { world } = at.made;
    const nothingKept = keptService(world);
    const without = await nothingKept.service.overview(null, false);
    assert.equal(without.pool.openedAt, null);
    const earlier = await earlierRun(at);
    const { run } = await laterRun(at, earlier.kept);
    const view = await run.service.overview(null, false);
    assert.equal(view.pool.openedAt, Number(WORLD_TIME - 300n * DAY) * 1_000);
    assert.deepEqual(run.heard.lists, []);
  });

  test("is given back as it was handed, while nothing newer is read", async () => {
    const at = await keptWorld();
    const earlier = await earlierRun(at);
    const { run } = await laterRun(at, earlier.kept);
    assert.deepEqual(await run.service.takeKept(at.made.wallet), earlier.kept);
  });

  test("the pool's past alone is taken when no wallet is named", async () => {
    const at = await keptWorld();
    const earlier = await earlierRun(at);
    const run = keptService(at.made.world);
    assert.deepEqual(
      await run.service.handKept(handedOver({ pool: earlier.kept.pool })),
      { history: null },
    );
    assert.deepEqual(await run.service.takeKept(at.made.wallet), {
      pool: earlier.kept.pool,
      wallet: null,
    });
    assert.deepEqual(run.logs, [
      `[history] the pool's past is taken as a browser kept it, read ${FIRST_READ}: only what is newer is read`,
    ]);
  });
});

describe("a kept past handed to a run that read the past itself", () => {
  test("is not taken where it reaches no further: the answer is told from the run's own read, the log says nothing of it, and what the run gives to keep is its own", async () => {
    const at = await keptWorld();
    const earlier = await earlierRun(at);
    const { world, wallet } = at.made;
    const run = keptService(world, { clock: fakeClock(CLOCK_START + DAY_MS) });
    const own = await run.service.history(wallet, false);
    await run.service.stats("", false);
    const { history } = await run.service.handKept(
      handedOver({
        pool: earlier.kept.pool,
        wallet,
        walletPast: earlier.kept.wallet,
      }),
    );
    /*- What the run holds tells of the stake numbers 0 and 1. Its read
        had looked at number 2 as well, and found it unused. */
    assert.equal(own.readAt, CLOCK_START + DAY_MS);
    assert.deepEqual(history, { ...own, numbersRead: 2 });
    assert.deepEqual(
      run.logs.filter((line) => line.includes("a browser kept")),
      [],
    );
    assert.deepEqual(await run.service.takeKept(wallet), {
      pool: poolOfFour(at, CLOCK_START + DAY_MS),
      wallet: walletOfFour(at, CLOCK_START + DAY_MS),
    });
  });
});

describe("a kept past handed to a run whose settings have the browsers keep nothing", () => {
  test("is taken from no one, though it fits: the wallet is answered with nothing of it, and so is whoever comes next", async () => {
    const at = await keptWorld();
    const earlier = await earlierRun(at);
    const { run, taken } = await laterRun(at, earlier.kept, { characters: 0 });
    assert.equal(taken, null);
    assert.deepEqual(await run.service.takeKept(at.made.wallet), {
      pool: null,
      wallet: null,
    });
    const next = await run.service.overview(null, false);
    assert.equal(next.pool.openedAt, null);
    assert.deepEqual(
      run.logs.filter((line) => line.startsWith("[history]")),
      [],
    );
  });
});

describe("a kept past that does not fit", () => {
  test("of another network is passed over, with a line in the log for each past, and the past is then read from the network", async () => {
    const at = await keptWorld();
    const earlier = await earlierRun(at);
    const { world, wallet } = at.made;
    const run = keptService(world, { genesisHash: dummyAddress(8) });
    const taken = await run.service.handKept(
      handedOver({
        pool: earlier.kept.pool,
        wallet,
        walletPast: earlier.kept.wallet,
      }),
    );
    assert.deepEqual(taken, { history: null });
    assert.deepEqual(run.trouble, [UNFIT_POOL, UNFIT_WALLET]);
    const view = await run.service.history(wallet, false);
    assert.deepEqual(view, earlier.view);
    assert.deepEqual(
      run.heard.lists.map((list) => list.until),
      [null, null, null],
      "each stake number's list is read whole",
    );
    assert.deepEqual(
      [...run.heard.transactions].sort(),
      [
        at.signed.madeEarlier,
        at.signed.endedEarlier,
        at.signed.madeOpen,
        at.signed.claimed,
      ].sort(),
    );
    await run.service.stats("", false);
    assert.deepEqual(run.heard.lists.at(-1), {
      address: world.pool.stakePool,
      until: null,
    });
  });

  test("of another wallet is passed over, and nothing is held of the wallet named", async () => {
    const at = await keptWorld();
    const earlier = await earlierRun(at);
    const other = dummyAddress(51);
    const run = keptService(at.made.world);
    const taken = await run.service.handKept(
      handedOver({ wallet: other, walletPast: earlier.kept.wallet }),
    );
    assert.deepEqual(taken, { history: null });
    assert.deepEqual(run.trouble, [UNFIT_WALLET]);
    assert.deepEqual(await run.service.takeKept(other), {
      pool: null,
      wallet: null,
    });
    assert.deepEqual(await run.service.takeKept(at.made.wallet), {
      pool: null,
      wallet: null,
    });
  });

  test("that is not in the stored shape is passed over, never refused, and the read still succeeds", async () => {
    const at = await keptWorld();
    const earlier = await earlierRun(at);
    const { world, wallet } = at.made;
    const run = keptService(world);
    const taken = await run.service.handKept(
      handedOver({
        pool: { ...earlier.kept.pool, counts: [1, -1] },
        wallet,
        walletPast: { ...earlier.kept.wallet, numbers: "none" },
      }),
    );
    assert.deepEqual(taken, { history: null });
    assert.deepEqual(run.trouble, [UNFIT_POOL, UNFIT_WALLET]);
    assert.deepEqual(await run.service.history(wallet, false), earlier.view);
    assert.equal(run.heard.transactions.length, 4);
  });

  test("with a wallet that is no address is refused with the usual sentence, and nothing is read for it", async () => {
    const at = await keptWorld();
    const earlier = await earlierRun(at);
    const run = keptService(at.made.world);
    const mark = at.made.world.chain.asked.length;
    const refusal = {
      name: "UserError",
      status: 400,
      message: "That is not a Solana wallet address.",
    };
    await assert.rejects(
      run.service.handKept(
        handedOver({ wallet: NO_ADDRESS, walletPast: earlier.kept.wallet }),
      ),
      refusal,
    );
    await assert.rejects(run.service.takeKept(NO_ADDRESS), refusal);
    assert.equal(at.made.world.chain.asked.length, mark);
    assert.deepEqual(run.logs, []);
  });
});
