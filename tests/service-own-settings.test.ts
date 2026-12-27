/**
 * Tests of what a person set in the app, on its way through the staking
 * service (`lib/staking/service.ts`). Each request brings it along, and
 * is answered by it:
 *
 * - **The order of the rpc endpoints.** Each request reads the chain in
 *   the order it brought. A settled transaction binds the reads of every
 *   order. A read that several people share is made in the order of the
 *   one whose request began it (`lib/staking/pool-reads.ts`).
 * - **The list of history providers.** Each request whose answer tells
 *   of the chain's past goes to the past through the list it brought.
 * - **How often the prices are asked for.** It decides how old a price
 *   in the answer can be.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { ChainClient } from "../lib/chain/chain-client.ts";
import type { OwnList } from "../lib/chain/past-lists.ts";
import type { OwnSettings } from "../lib/config/own-settings.ts";
import { createPoolReads, type PoolReads } from "../lib/staking/pool-reads.ts";
import type { StakingService } from "../lib/staking/service.ts";
import { noLog } from "./helpers/base-log.ts";
import { fakeClock } from "./helpers/fake-clock.ts";
import {
  fakeCreatures,
  oneList,
  pastReadsOf,
  serviceHarness,
  serviceSettings,
  type HarnessOptions,
} from "./helpers/service-fakes.ts";
import {
  openUnlockedStake,
  walletWorld,
  type WalletWorld,
} from "./helpers/service-wallet.ts";
import { DAY, GOFURS } from "./helpers/service-world.ts";

/** The order a person set. */
const ORDER = ["Three", "One", "Two"];

/** The history providers a person set. */
const LIST = [{ name: "added.example", url: "https://added.example/key" }];

/** What a person set, as their requests bring it. */
const OWN: OwnSettings = { rpcOrder: ORDER, historyProviders: LIST };

/**
 * A request, given the service and what the person set; nothing for a
 * person who set nothing.
 */
type Ask = (service: StakingService, own?: OwnSettings) => Promise<unknown>;

/**
 * A signal of a request that is still waiting for its answer.
 *
 * @returns The signal, which never aborts.
 */
function stillWaiting(): AbortSignal {
  return new AbortController().signal;
}

/**
 * The hand-worked wallet's world, with a second stake that can be
 * unstaked: the wallet holds the 5 sGOFURS that burns.
 *
 * @returns The world.
 */
async function unstakableWorld(): Promise<WalletWorld> {
  const made = await walletWorld();
  await openUnlockedStake(made);
  made.world.setAmount(made.stakeTokens, 500_000n);
  return made;
}

/** The requests that read the chain as it is now, by their names. */
type Requests = Readonly<
  Record<
    | "overview"
    | "preview"
    | "prepareStake"
    | "prepareClaim"
    | "prepareUnstake"
    | "stats"
    | "history"
    | "calendar",
    Ask
  >
>;

/**
 * Each request that reads the chain as it is now.
 *
 * @param made - The hand-worked wallet's world.
 * @returns Each request by its name.
 */
function requests(made: WalletWorld): Requests {
  const { wallet } = made;
  return {
    overview: (service, own) => service.overview(wallet, false, own),
    preview: (service, own) => service.preview(wallet, GOFURS, 60n * DAY, own),
    prepareStake: (service, own) =>
      service.prepareStake(
        { wallet, amount: GOFURS, lockupSeconds: 60n * DAY, nonce: 2 },
        stillWaiting(),
        own,
      ),
    prepareClaim: (service, own) =>
      service.prepareClaim(
        { wallet, nonce: 0, unwrap: false },
        stillWaiting(),
        own,
      ),
    prepareUnstake: (service, own) =>
      service.prepareUnstake(
        { wallet, nonce: 1, unwrap: false },
        stillWaiting(),
        own,
      ),
    stats: (service, own) => service.stats("", false, own),
    history: (service, own) => service.history(wallet, false, own),
    calendar: (service, own) => service.calendar(wallet, "ics", "UTC", own),
  };
}

/**
 * Each request whose answer tells of the chain's past, or that takes or
 * gives what a browser keeps of it.
 *
 * @param made - The hand-worked wallet's world.
 * @returns Each request by its name.
 */
function pastRequests(made: WalletWorld): Readonly<Record<string, Ask>> {
  const { overview, stats, history, calendar } = requests(made);
  return {
    overview,
    stats,
    history,
    calendar,
    historyProgress: (service, own) =>
      service.historyProgress(made.wallet, own),
    handKept: (service, own) =>
      service.handKept(own === undefined ? {} : { own }),
    takeKept: (service, own) => service.takeKept(null, own),
  };
}

/**
 * The lists of history providers, where each reaches the world's own
 * past.
 *
 * @param made - The hand-worked wallet's world.
 * @returns The lists, and the one that each piece of work was for.
 */
function notedLists(made: WalletWorld): {
  readonly lists: NonNullable<HarnessOptions["lists"]>;
  readonly used: ReadonlyArray<OwnList>;
} {
  const { use } = oneList(pastReadsOf(made.world.chain.client));
  const used: Array<OwnList> = [];
  return {
    used,
    lists: {
      use: async (own, work) => {
        used.push(own);
        return use(own, work);
      },
    },
  };
}

describe("the order of the rpc endpoints that a person set", () => {
  test("is the one that each of their requests reads the chain in", async () => {
    const made = await unstakableWorld();
    for (const [name, ask] of Object.entries(requests(made))) {
      const { service, orders } = serviceHarness(made.world);
      await ask(service, OWN);
      assert.deepEqual(orders.used, [ORDER], name);
      assert.equal(orders.underWay(), 0, name);
    }
  });

  test("is that of rpc.json for a person who set none", async () => {
    const made = await unstakableWorld();
    for (const [name, ask] of Object.entries(requests(made))) {
      const { service, orders } = serviceHarness(made.world);
      await ask(service);
      assert.deepEqual(orders.used, [[]], name);
    }
  });

  test("a settled transaction holds the reads of every order to the slot the app has seen, before a newer read begins", async () => {
    const { world, wallet } = await walletWorld();
    const { service, orders, tracker } = serviceHarness(world);
    await service.overview(wallet, false, OWN);
    assert.deepEqual(orders.raised, []);
    tracker.settle(wallet);
    assert.deepEqual(orders.raised, [0]);
    await service.overview(wallet, false);
    assert.deepEqual(orders.used, [ORDER, []]);
    assert.deepEqual(orders.raised, [0]);
  });
});

describe("the list of history providers that a person set", () => {
  test("is the one that each of their requests goes to the chain's past through", async () => {
    const made = await unstakableWorld();
    for (const [name, ask] of Object.entries(pastRequests(made))) {
      const { lists, used } = notedLists(made);
      const { service } = serviceHarness(made.world, { lists });
      await ask(service, OWN);
      assert.deepEqual(used, [LIST], name);
    }
  });

  test("is that of rpc.json for a person who set none", async () => {
    const made = await unstakableWorld();
    for (const [name, ask] of Object.entries(pastRequests(made))) {
      const { lists, used } = notedLists(made);
      const { service } = serviceHarness(made.world, { lists });
      await ask(service);
      assert.deepEqual(used, [[]], name);
    }
  });
});

describe("how often the prices are asked for, as a person set it", () => {
  test("decides how old a price in the answer can be, and the app's own setting does for a person who set nothing", async () => {
    const { world, wallet } = await walletWorld();
    const { service, priceAges } = serviceHarness(world);
    await service.overview(wallet, false, { usdPriceMinutes: 40 });
    await service.overview(wallet, false);
    assert.deepEqual(priceAges, [40 * 60_000, 20 * 60_000]);
  });
});

/** The pool's reads, and what a test does with them. */
interface ReadsBench {
  readonly reads: PoolReads;
  /** The chain as one person's order of the endpoints reaches it. */
  readonly through: (person: string) => ChainClient;
  /** Whose order each read of accounts was made in, in turn. */
  readonly readBy: Array<string>;
}

/**
 * Builds the pool's reads over the hand-worked wallet's world.
 *
 * @param made - The world.
 * @returns The reads.
 */
function readsBench(made: WalletWorld): ReadsBench {
  const { client } = made.world.chain;
  const settings = serviceSettings(made.world);
  const readBy: Array<string> = [];
  return {
    readBy,
    through: (person) => ({
      ...client,
      accounts: async (addresses) => {
        readBy.push(person);
        return client.accounts(addresses);
      },
    }),
    reads: createPoolReads({
      pool: made.world.pool,
      statsOptions: {
        ...settings.stats.heatmap,
        topStakers: settings.stats.topStakers,
        listedStakers: settings.stats.stakerList,
        lockupBucketDays: settings.stats.lockupBucketDays,
        labels: settings.staking.holderLabels,
      },
      statsCacheMs: settings.stats.cacheMs,
      overviewCacheMs: settings.overviewCacheMs,
      walletsKept: settings.walletsKept,
      creatures: fakeCreatures().creatures,
      log: noLog(),
      now: fakeClock().clock.now,
    }),
  };
}

describe("a read of the pool that several people share", () => {
  test("is made once, in the order of the one whose request began it", async () => {
    const made = await walletWorld();
    const { reads, through, readBy } = readsBench(made);
    const [one, two] = await Promise.all([
      reads.snapshot(through("one"), made.wallet, false),
      reads.snapshot(through("two"), made.wallet, false),
    ]);
    assert.equal(one, two);
    assert.deepEqual([...new Set(readBy)], ["one"]);
    readBy.length = 0;
    assert.equal(await reads.snapshot(through("two"), made.wallet, false), one);
    assert.deepEqual(readBy, []);
  });

  test("is made anew in the order of whoever asks for a fresh one", async () => {
    const made = await walletWorld();
    const { reads, through, readBy } = readsBench(made);
    await reads.snapshot(through("one"), made.wallet, false);
    readBy.length = 0;
    await reads.snapshot(through("two"), made.wallet, true);
    assert.deepEqual(readBy, ["two"]);
  });

  test("is so for the figures of the Stats section too, and each read of them is counted", async () => {
    const made = await walletWorld();
    const { reads, through, readBy } = readsBench(made);
    assert.equal(reads.figuresRead(), 0);
    const [one, two] = await Promise.all([
      reads.figures(through("one"), false),
      reads.figures(through("two"), false),
    ]);
    assert.equal(one, two);
    assert.equal(reads.figuresRead(), 1);
    assert.deepEqual([...new Set(readBy)], ["one"]);
    readBy.length = 0;
    await reads.figures(through("two"), true);
    assert.equal(reads.figuresRead(), 2);
    assert.deepEqual([...new Set(readBy)], ["two"]);
  });

  test("is forgotten once a transaction of the wallet has settled, and another wallet's is kept", async () => {
    const made = await walletWorld();
    const { reads, through, readBy } = readsBench(made);
    const other = made.burn;
    for (const wallet of [made.wallet, null, other]) {
      await reads.snapshot(through("one"), wallet, false);
    }
    readBy.length = 0;
    reads.forget(made.wallet);
    await reads.snapshot(through("three"), other, false);
    assert.deepEqual(readBy, []);
    await reads.snapshot(through("one"), made.wallet, false);
    await reads.snapshot(through("two"), null, false);
    assert.deepEqual(readBy, ["one", "two"]);
  });
});
