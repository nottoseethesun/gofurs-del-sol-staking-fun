/**
 * Test helper: stand-ins for what the staking service takes from
 * outside (`ServiceDeps` in `lib/staking/service.ts`), and a service
 * built on them over a world (`service-world.ts`).
 *
 * Each stand-in keeps what the service did with it, for a test to
 * read: the transactions it registered, the shares it asked to have
 * named, the lines it logged. The settings are not the shipped ones,
 * so a test shows that a figure comes from the settings.
 *
 * @module
 */
import type { Address } from "@solana/kit";
import { bytesOfBase64 } from "../../lib/base64.ts";
import type { Built } from "../../lib/chain/build.ts";
import type { ChainClient } from "../../lib/chain/chain-client.ts";
import type { FollowClock } from "../../lib/chain/follow.ts";
import type { EndingReads, PastReads } from "../../lib/chain/past-chain.ts";
import {
  IN_FLIGHT,
  createTxTracker,
  type TxTracker,
  type TxView,
} from "../../lib/chain/tx-tracker.ts";
import type { SeaCreatures } from "../../lib/prices/sea-creature.ts";
import { failureExplainer } from "../../lib/staking/explain.ts";
import type { PoolActivity, PoolPast } from "../../lib/staking/history.ts";
import { keptChecker } from "../../lib/staking/kept-schema.ts";
import type { PoolKeeper } from "../../lib/staking/pasts.ts";
import type { TxSummary } from "../../lib/staking/plan.ts";
import {
  createStakingService,
  type ServiceDeps,
  type ServiceSettings,
  type StakingService,
} from "../../lib/staking/service.ts";
import type { PriceView } from "../../lib/staking/view-types.ts";
import { UserError } from "../../lib/user-error.ts";
import { logInto } from "./base-log.ts";
import { fakeClock, type FakeClock } from "./fake-clock.ts";
import { fakeOrders, type FakeOrders } from "./fake-orders.ts";
import type { ServiceWorld } from "./service-world.ts";

/** Names shares, and keeps each share it was asked to name. */
export interface FakeCreatures {
  /** The namer the code under test is given. */
  readonly creatures: SeaCreatures;
  /** Every share it was asked to name, in order. */
  readonly asked: Array<number>;
}

/**
 * Makes a namer of shares that says which share it named.
 *
 * @param nameOf - The name of a share; `size of 0.25` for a quarter
 *   when omitted.
 * @returns The namer, and what it was asked.
 */
export function fakeCreatures(
  nameOf: (fraction: number) => string = (fraction) => `size of ${fraction}`,
): FakeCreatures {
  const asked: Array<number> = [];
  return {
    asked,
    creatures: {
      sizeOf: (fraction) => {
        asked.push(fraction);
        return Promise.resolve(nameOf(fraction));
      },
      close: () => Promise.resolve(),
    },
  };
}

/** One transaction the service registered. */
export interface Registered {
  /** The wallet it is for. */
  readonly wallet: Address;
  /** What it does, in amounts. */
  readonly summary: TxSummary;
  /** The transaction, as it was built. */
  readonly built: Built;
  /** What the service was answered. */
  readonly view: TxView;
}

/** A record of transactions that keeps what the service registers. */
export interface FakeTracker {
  /** The record the service is given. */
  readonly tracker: TxTracker;
  /** Every transaction registered, in order. */
  readonly opened: Array<Registered>;
  /** The wallets a test says have a transaction on its way. */
  readonly sending: Set<string>;
  /** Tells the service that a transaction of a wallet has settled. */
  readonly settle: (wallet: string) => void;
}

/**
 * Makes a record of transactions with no follower: it registers what
 * it is handed, refuses while a test says the wallet has a transaction
 * on its way, and settles when a test says so.
 *
 * @returns The record, and what a test reads and changes.
 */
export function fakeTracker(): FakeTracker {
  const opened: Array<Registered> = [];
  const sending = new Set<string>();
  const latest = new Map<string, TxView>();
  const listeners: Array<(wallet: string) => void> = [];
  const unused = (): never => {
    throw new Error("the service does not call this part of the tracker");
  };
  return {
    opened,
    sending,
    settle: (wallet) => {
      sending.delete(wallet);
      listeners.forEach((tell) => {
        tell(wallet);
      });
    },
    tracker: {
      open: (wallet, summary, built) => {
        if (sending.has(wallet)) {
          throw new UserError(IN_FLIGHT, 409);
        }
        const view: TxView = {
          id: `registered-${opened.length + 1}`,
          kind: summary.kind,
          wallet,
          state: "awaiting-signature",
          version: 1,
          done: false,
          signature: null,
          sent: false,
          finalized: false,
          status: "Waiting for the wallet.",
          problem: null,
          reachable: true,
          summary,
          feeLamports: built.feeLamports.toString(),
          unsigned: built.wire,
          openedAt: 0,
          changedAt: 0,
        };
        opened.push({ wallet, summary, built, view });
        latest.set(wallet, view);
        return view;
      },
      inFlight: (wallet) => sending.has(wallet),
      whenSettled: (tell) => {
        listeners.push(tell);
      },
      latest: (wallet) => latest.get(wallet) ?? null,
      signed: unused,
      declined: unused,
      wait: unused,
      stop: () => undefined,
    },
  };
}

/** What the chain's past says of the pool, as a test sets it. */
export interface FakeHistory {
  /** The keeper the service is given. */
  readonly history: PoolKeeper;
  /** When the pool opened: what `openedAt` answers. */
  opened: bigint | null;
  /** The pool's transactions by day: what `activity` answers. */
  activity: PoolActivity | null;
  /** How many times the service brought the pool's past up to date. */
  catchUps: number;
  /**
   * What each such read waits for; `null` for one that is over at once.
   */
  reading: (() => Promise<void>) | null;
  /** The final part of the pool's past: what `kept` answers. */
  kept: PoolPast | null;
  /** Whether a past handed over is taken: what `seed` answers. */
  takes: boolean;
  /** Every past the keeper was handed, taken or not, in order. */
  readonly seeded: Array<PoolPast>;
}

/**
 * Makes a keeper of the pool's past that answers what a test sets.
 *
 * @returns The keeper, knowing nothing yet.
 */
export function fakeHistory(): FakeHistory {
  const fake: FakeHistory = {
    opened: null,
    activity: null,
    catchUps: 0,
    reading: null,
    kept: null,
    takes: true,
    seeded: [],
    history: {
      openedAt: () => fake.opened,
      activity: () => fake.activity,
      catchUp: () => {
        fake.catchUps += 1;
        return fake.reading?.() ?? Promise.resolve();
      },
      seed: (past) => {
        fake.seeded.push(past);
        return fake.takes;
      },
      kept: () => fake.kept,
    },
  };
  return fake;
}

/**
 * The service's settings over a world: none is the shipped value.
 *
 * @param world - The world, whose pool the settings name.
 * @returns The settings.
 */
export function serviceSettings(world: ServiceWorld): ServiceSettings {
  return {
    staking: {
      program: world.pool.program,
      stakePool: world.pool.stakePool,
      mint: world.pool.mint,
      wrappedSolMint: world.wrappedSol,
      tokens: world.pool.tokens,
      burnAddresses: world.pool.burnAddresses,
      receiptSlots: world.pool.receiptSlots,
      holderLabels: new Map(),
    },
    stats: {
      cacheMs: 120_000,
      heatmap: { top: 3, neighbors: 1 },
      topStakers: 2,
      stakerList: 4,
      lockupBucketDays: [120, 400],
    },
    overviewCacheMs: 3_000,
    walletsKept: 3,
    genesisHash: world.chain.state.genesisHash,
    build: {
      unitMarginPercent: 10,
      unitHeadroom: 1_000,
      priorityFee: {
        percentile: 50,
        minMicroLamports: 100,
        maxMicroLamports: 5_000,
      },
    },
    names: {
      app: "Staking under test",
      blockchain: "Solana",
      network: "a test network",
    },
    calendar: { reminderMs: 6 * 3_600_000, eventMs: 15 * 60_000 },
    prices: { updateMinutes: 20, updateChoices: [20, 40] },
    history: {
      maxPages: 3,
      statsWaitMs: 5_000,
      emptyRun: 1,
      cacheMs: 60_000,
      transactionsKept: 50,
      browser: { characters: 100_000 },
    },
  };
}

/**
 * Takes the reads of the chain's past from a chain client, as a
 * provider of the past that is never behind the chain.
 *
 * @param chain - The chain client.
 * @returns The reads.
 */
export function pastReadsOf(
  chain: Pick<ChainClient, "signatures" | "transaction" | "tip">,
): PastReads {
  return {
    signatures: chain.signatures,
    transaction: chain.transaction,
    tip: chain.tip,
    reach: () => Promise.resolve(),
  };
}

/**
 * One list of providers of the past, which every person shares whatever
 * they set, and which is never let go.
 *
 * @param past - The reads through it.
 * @returns The list, as the service uses it.
 */
export function oneList(past: PastReads): ServiceDeps["lists"] {
  const reads: EndingReads = { ...past, ended: new AbortController().signal };
  return { use: async (_own, work) => work(reads) };
}

/** A service over a world, with what a test reads and changes. */
export interface ServiceHarness {
  /** The service under test. */
  readonly service: StakingService;
  /** The clock the service reads. */
  readonly clock: FakeClock;
  /** The orders in which the service asked its rpc endpoints. */
  readonly orders: FakeOrders;
  /** The record of transactions, when the harness made a stand-in. */
  readonly tracker: FakeTracker;
  /** The namer of shares. */
  readonly creatures: FakeCreatures;
  /**
   * What the chain's past says of the pool. The service reads it unless
   * the harness was made with a keeper of a test's own.
   */
  readonly history: FakeHistory;
  /** Every line the service logged, in order. */
  readonly logs: Array<string>;
  /** Those of them that tell of trouble. */
  readonly trouble: Array<string>;
  /** The prices the service hands on; a test may add to them. */
  readonly prices: Record<string, PriceView>;
  /** How old a price could be each time the prices were asked, in ms. */
  readonly priceAges: ReadonlyArray<number>;
}

/** What a harness is made with, in place of its own. */
export interface HarnessOptions {
  /** The settings; {@link serviceSettings} when omitted. */
  readonly settings?: ServiceSettings;
  /** The chain client; the world's own when omitted. */
  readonly chain?: ChainClient;
  /**
   * The reads of the chain's past, which every person shares; those of
   * the chain client, which has always caught up, when omitted.
   */
  readonly past?: PastReads;
  /** The lists of the past's providers, in place of the one above. */
  readonly lists?: ServiceDeps["lists"];
  /** The record of transactions; a stand-in when omitted. */
  readonly tracker?: TxTracker;
  /** The clock; a new one when omitted. */
  readonly clock?: FakeClock;
  /** The name of a share; `size of 0.25` for a quarter when omitted. */
  readonly nameOf?: (fraction: number) => string;
  /**
   * Opens the keeper of the pool's past for one list; a stand-in that
   * every list shares when omitted. A test hands in the app's own to
   * have the pool's past read from the world.
   */
  readonly poolHistoryOf?: ServiceDeps["poolHistoryOf"];
}

/**
 * Builds the staking service over a world, with a stand-in for
 * everything else it takes from outside.
 *
 * @param world - The world the service reads.
 * @param options - What to use in place of the harness's own.
 * @returns The service, and what a test reads and changes.
 */
export function serviceHarness(
  world: ServiceWorld,
  options: HarnessOptions = {},
): ServiceHarness {
  const clock = options.clock ?? fakeClock();
  const tracker = fakeTracker();
  const creatures = fakeCreatures(options.nameOf);
  const history = fakeHistory();
  const logs: Array<string> = [];
  const trouble: Array<string> = [];
  const prices: Record<string, PriceView> = {};
  const priceAges: Array<number> = [];
  const chain = options.chain ?? world.chain.client;
  const orders = fakeOrders(chain);
  const service = createStakingService({
    orders: orders.orders,
    lists: options.lists ?? oneList(options.past ?? pastReadsOf(chain)),
    poolHistoryOf: options.poolHistoryOf ?? (() => history.history),
    settings: options.settings ?? serviceSettings(world),
    creatures: creatures.creatures,
    tracker: options.tracker ?? tracker.tracker,
    explain: failureExplainer(world.pool.program),
    prices: {
      known: (maxAgeMs) => {
        priceAges.push(maxAgeMs);
        return prices;
      },
    },
    kept: keptChecker(),
    log: logInto(logs, trouble),
    now: clock.clock.now,
  });
  return {
    service,
    clock,
    orders,
    tracker,
    creatures,
    history,
    logs,
    trouble,
    prices,
    priceAges,
  };
}

/** The app's own record of transactions, with its followers held. */
export interface HeldTracker {
  /** The record. */
  readonly tracker: TxTracker;
  /** Ends each wait a follower is in, so that it reads the chain again. */
  readonly release: () => void;
  /** Every line the record and its followers logged, in order. */
  readonly logs: Array<string>;
}

/**
 * Builds the app's own record of transactions (`createTxTracker`) on a
 * clock whose waits end only when a test releases them. So a
 * transaction stays on its way for as long as a test needs.
 *
 * @param chain - The chain client the followers send through.
 * @param program - The staking program, for a failure's explanation.
 * @param clock - The clock the record reads.
 * @returns The record, and the release of its followers' waits.
 */
export function heldTracker(
  chain: ChainClient,
  program: Address,
  clock: FakeClock,
): HeldTracker {
  const logs: Array<string> = [];
  let waiting: Array<() => void> = [];
  let made = 0;
  const held: FollowClock = {
    now: clock.clock.now,
    sleep: (_ms, signal) =>
      new Promise<void>((resolve) => {
        waiting.push(resolve);
        signal.addEventListener("abort", () => {
          resolve();
        });
      }),
  };
  const tracker = createTxTracker({
    orders: fakeOrders(chain).orders,
    settings: {
      resendMs: 2_000,
      statusMs: 500,
      settleChecks: 2,
      validBlocks: 150,
      finalityMs: 10_000,
      waitMs: 25,
      remembered: 10,
    },
    explain: failureExplainer(program),
    describe: ({ kind }, by) => `${kind} for ${by}`,
    log: logInto(logs),
    clock: held,
    newId: () => {
      made += 1;
      return `prepared-${made}`;
    },
  });
  return {
    tracker,
    logs,
    release: () => {
      const ended = waiting;
      waiting = [];
      ended.forEach((end) => {
        end();
      });
    },
  };
}

/**
 * The bytes a wallet would hand back for a prepared transaction: the
 * same transaction, with the paying wallet's signature filled in. The
 * signature is made up. The app checks that one is there, and leaves
 * its checking to the network.
 *
 * @param unsigned - The prepared transaction, as its view gives it.
 * @param mark - The byte the signature is made of; not 0.
 * @returns The signed bytes.
 * @throws {Error} When the view holds no unsigned transaction.
 */
export function signedBytes(unsigned: string | null, mark = 7): Uint8Array {
  if (unsigned === null) {
    throw new Error("the transaction is not waiting for a signature");
  }
  const bytes = bytesOfBase64(unsigned);
  /*- A transaction's bytes open with how many signatures it has, in
      one byte here, and then hold each in sixty-four. The paying
      wallet's is the first. */
  bytes.fill(mark, 1, 65);
  return bytes;
}

/** Something a test holds shut, and opens when it chooses. */
export interface Gate {
  /** Settles once the gate is opened. */
  readonly opened: Promise<void>;
  /** Opens the gate. */
  readonly open: () => void;
}

/**
 * Makes a gate: a read made to wait at it goes on when a test opens
 * it. So a test decides what happens while the read is under way.
 *
 * @returns The gate, shut.
 */
export function gate(): Gate {
  let open: () => void = () => undefined;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { opened, open: () => open() };
}
