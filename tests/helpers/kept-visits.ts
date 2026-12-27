/**
 * Test helper: a page's visits to the app, one after another, over the
 * made-up chain of `kept-chain.ts`, for
 * `tests/kept-past-visits.test.ts`.
 *
 * Between two visits the past goes on, and the app may be started anew,
 * so that it holds nothing. At each visit the page hands over what its
 * browser kept, as a text that went through JSON and the checks of the
 * app. The app reads the pool's past and the wallet's, and gives back
 * what is worth keeping. The page joins that with what the browser's
 * storage holds. The app's own modules, and the page's, do all of that.
 *
 * Now and then the page hands over an older copy, as a tab does that
 * read the storage a while ago, or the storage was emptied.
 *
 * After each step the truth is worked out from the chain itself
 * (`kept-truth.ts`), and compared with:
 *
 * - **What the app tells**: the pool's transactions by day, and the
 *   wallet's stakes with what each was paid.
 * - **What the app has to keep, and what the browser then keeps**: all
 *   that is final and was told whole, and no more. Nothing that either
 *   had is ever lost.
 * - **What was asked for**: each list stops where what the app has
 *   stops, and only the transactions it lacks are read.
 *
 * @module
 */
import assert from "node:assert/strict";
import {
  merged,
  walletIn,
  type KeptStore,
} from "../../app/staking/ui/kept-past.ts";
import { messageOf } from "../../lib/error-message.ts";
import type { HandKeptBody } from "../../lib/staking/api-paths.ts";
import { apiBodies } from "../../lib/staking/api-schema.ts";
import {
  createPoolHistory,
  type PoolHistory,
} from "../../lib/staking/history.ts";
import {
  createKeptExchange,
  type KeptExchange,
} from "../../lib/staking/kept-exchange.ts";
import type { KeptPool, KeptWallet } from "../../lib/staking/kept-past.ts";
import {
  keptChecker,
  type KeptChecker,
} from "../../lib/staking/kept-schema.ts";
import type { PoolSnapshot } from "../../lib/staking/pool-reader.ts";
import { walletAddress } from "../../lib/staking/service.ts";
import type { KeptView } from "../../lib/staking/view-types.ts";
import {
  createWalletPasts,
  type WalletPasts,
} from "../../lib/staking/wallet-pasts.ts";
import { noLog } from "./base-log.ts";
import {
  diceOf,
  madeUpChain,
  type Dice,
  type MadeUpChain,
  type Visit,
} from "./kept-chain.ts";
import {
  AT,
  VAULTS,
  compareKept,
  comparePool,
  compareWallet,
  edgeOfNumber,
  endsAfter,
  endsOf,
  genesis,
  lackedBy,
  ofNumber,
  type Kept,
} from "./kept-truth.ts";
import { modelSnapshot } from "./staking-model.ts";

/** What can happen at a visit that a test must have seen happen. */
export const CASES = [
  "the app started anew, and was handed a past",
  "the past handed over ends in a slot of several transactions",
  "an endpoint lists that slot in another order",
  "an endpoint does not know the place to stop",
  "another endpoint took over within the visit",
  "a request was not answered",
  "a stake's transaction had no time, or no record",
  "a final transaction had no time yet",
  "a transaction that was not final was read again",
  "a list took more than one page",
  "a page was short, with more to come",
  "a stake number was used again",
  "an older copy was handed over",
  "the app had more than it was handed",
  "the browser had more than it was given",
  "the browser had lost its copy",
] as const;

/** How often each case was met. */
export type Met = Record<(typeof CASES)[number], number>;

/** One run of the app. */
interface App {
  readonly history: PoolHistory;
  readonly pasts: WalletPasts;
  readonly exchange: KeptExchange;
  /** Each transaction this run has read, with its record and its time. */
  readonly known: Set<string>;
}

/** What stays the same through the visits. */
interface Bench {
  readonly chain: MadeUpChain;
  readonly checker: KeptChecker;
  readonly body: (sent: unknown) => HandKeptBody;
  /** The time of the visit under way, in ms since 1970. */
  readonly clock: { now: number };
  /** Each transaction any run has read. */
  readonly everRead: Set<string>;
}

/** How a visit begins. */
interface Arrival {
  /** The run of the app. */
  readonly app: App;
  /** Whether it was just started. */
  readonly isNew: boolean;
  /** What the browser's storage holds. */
  readonly browser: KeptStore;
  /** What the page hands over: the same, or an older copy. */
  readonly handed: KeptStore;
}

/** A browser that keeps nothing. */
const NOTHING: KeptStore = { pool: null, wallets: [] };

/** How much the browser may keep: more than these visits ever do. */
const LIMITS = { wallets: 3, characters: 2_000_000 };

/**
 * The most transactions of one slot a list may hold twice, once at the
 * end of a page and once at the start of the next: more than a slot of
 * the made-up chain ever holds.
 */
const MOST_IN_A_SLOT = 20;

/**
 * Reads the pool as it is now, with the wallet's open stakes: the same
 * at every visit.
 *
 * @returns What the read gives.
 */
async function poolRead(): Promise<PoolSnapshot> {
  return modelSnapshot();
}

/**
 * Starts the app, holding nothing.
 *
 * @param bench - The chain, the checks and the clock.
 * @returns The run.
 */
function start(bench: Bench): App {
  const { chain, checker, clock } = bench;
  const now = (): number => clock.now;
  const log = noLog();
  const history = createPoolHistory({
    chain: chain.client,
    stakePool: AT.stakePool,
    firstTransaction: chain.first,
    maxPages: 80,
    retryMs: 0,
    log,
    now,
  });
  const pasts = createWalletPasts({
    chain: chain.client,
    slots: 8,
    walletsKept: 1,
    history: {
      maxPages: 3,
      emptyRun: 1,
      cacheMs: 0,
      transactionsKept: 5_000,
    },
    log,
    now,
  });
  const exchange = createKeptExchange({
    checker,
    takes: true,
    of: { genesisHash: genesis(), stakePool: AT.stakePool },
    stakePool: AT.stakePool,
    history,
    walletPasts: pasts,
    spansOf: (_snapshot, wallet, past, readAt) => ({
      wallet,
      chainTime: 0,
      stakes: [],
      complete: past.complete,
      numbersRead: past.numbersRead,
      readAt,
    }),
    walletAddress,
    log,
  });
  return { history, pasts, exchange, known: new Set() };
}

/**
 * What the app has to keep, as the page gets it: a text, read again.
 *
 * @param app - The run.
 * @returns The final part of each past.
 */
function givenBy(app: App): KeptView {
  return JSON.parse(JSON.stringify(app.exchange.give(AT.wallet))) as KeptView;
}

/**
 * What a browser's storage holds of the pool and of the wallet.
 *
 * @param store - The storage.
 * @returns Both, by the shapes the app gave them.
 */
function inStore(store: KeptStore): Kept {
  return {
    pool: store.pool as KeptPool | null,
    wallet: walletIn(store, AT.wallet) as KeptWallet | null,
  };
}

/**
 * The slot each part of two joined pasts should reach.
 *
 * @param one - A past.
 * @param other - Another.
 * @param chain - The chain.
 * @returns For each part the further of the two.
 */
function endsOfBoth(
  one: Kept,
  other: Kept,
  chain: MadeUpChain,
): Map<number | null, number | null> {
  const others = endsOf(other, chain);
  return new Map(
    [...endsOf(one, chain)].map(([part, end]) => {
      const furthest = Math.max(end ?? -1, others.get(part) ?? -1);
      return [part, furthest < 0 ? null : furthest] as const;
    }),
  );
}

/**
 * Tells whether one past reaches further than another in any part.
 *
 * @param one - A past.
 * @param other - Another.
 * @param chain - The chain.
 * @returns Whether it does.
 */
function hasMore(one: Kept, other: Kept, chain: MadeUpChain): boolean {
  const others = endsOf(other, chain);
  return [...endsOf(one, chain)].some(
    ([part, end]) => (end ?? -1) > (others.get(part) ?? -1),
  );
}

/**
 * Compares what the wallet's read asked for with what the app lacked.
 *
 * @param had - What the app had before it read.
 * @param app - The run, with what it knew before.
 * @param chain - The chain, with what was asked of it.
 * @param ended - Whether the read came to its end. Of one that did
 *   not, no more is asked than of one that did.
 */
function compareAsked(
  had: Kept,
  app: App,
  chain: MadeUpChain,
  ended: boolean,
): void {
  const wanted: Array<string> = [];
  for (const [number, receipt] of chain.receipts.entries()) {
    const edge = edgeOfNumber(had.wallet, number);
    wanted.push(
      ...lackedBy(ofNumber(chain.past, number), edge)
        .filter(({ failed, signature }) => !failed && !app.known.has(signature))
        .map(({ signature }) => signature),
    );
    for (const { address, until } of chain.lists) {
      if (address === receipt) {
        assert.equal(until, edge?.signatures[0] ?? null, "the place to stop");
      }
    }
  }
  assert.deepEqual(
    chain.read,
    ended ? wanted : wanted.slice(0, chain.read.length),
    "the transactions read",
  );
}

/**
 * Compares the pool's list, as an app that was just started asks for
 * it, with what the app lacked.
 *
 * @param had - What the app had before it read.
 * @param chain - The chain, with what was asked of it.
 * @param visit - How the visit went.
 */
function compareList(had: Kept, chain: MadeUpChain, visit: Visit): void {
  const { edge } = had.pool ?? { edge: null };
  const lists = chain.lists.filter(({ address }) => address === AT.stakePool);
  const got = lists.reduce((sum, list) => sum + list.got, 0);
  for (const { until } of lists) {
    assert.equal(until, edge?.signatures[0] ?? null, "the place to stop");
  }
  if (edge !== null && !visit.endpoints.some((by) => by.knowsNoStop)) {
    /*- What is new, and at most the edge's slot once more, and the last
        slot of each page but the last. */
    const lacked = lackedBy(chain.past, edge).length;
    const twice = (lists.length - 1) * MOST_IN_A_SLOT;
    assert.ok(got >= lacked, "every new transaction was listed");
    assert.ok(
      got <= lacked + edge.signatures.length + twice,
      "and little else",
    );
  }
}

/**
 * Counts the cases one visit met on its way through the endpoints.
 *
 * @param bench - The chain, and what was read before this visit.
 * @param had - What the app had before it read.
 * @param isNew - Whether the app was just started.
 * @param visit - How the visit went.
 * @returns Each of those cases, with whether it was met.
 */
function casesOf(
  { chain, everRead }: Bench,
  had: Kept,
  isNew: boolean,
  visit: Visit,
): Partial<Record<keyof Met, boolean>> {
  const took = isNew && had.pool !== null;
  const several = took && (had.pool?.edge.signatures.length ?? 0) > 1;
  const [first] = visit.endpoints;
  const pages = chain.lists.filter(({ address }) => address === AT.stakePool);
  const final = chain.finalSlot();
  return {
    "the app started anew, and was handed a past": took,
    "the past handed over ends in a slot of several transactions": several,
    "an endpoint lists that slot in another order": several && first.turnsSlots,
    "an endpoint does not know the place to stop": took && first.knowsNoStop,
    "another endpoint took over within the visit":
      chain.lists.length + chain.read.length >= visit.changesAt,
    "a final transaction had no time yet": chain.past.some(
      ({ slot }) => slot <= final && !chain.isTimed(slot),
    ),
    "a transaction that was not final was read again":
      isNew && chain.read.some((signature) => everRead.has(signature)),
    "a list took more than one page": pages.length > 1,
    "a page was short, with more to come": pages.some(
      ({ wasShort }) => wasShort,
    ),
    "a stake number was used again":
      had.wallet?.numbers.some(({ stakes }) => stakes.length > 1) ?? false,
  };
}

/**
 * Notes what a visit read, for the visits after it.
 *
 * @param bench - The chain, and what any run has read.
 * @param app - The run, which keeps a transaction once it has its
 *   record and its time.
 */
function note({ chain, everRead }: Bench, app: App): void {
  const landed = new Map(chain.past.map((each) => [each.signature, each]));
  for (const signature of chain.read) {
    const each = landed.get(signature);
    everRead.add(signature);
    if (
      each !== undefined &&
      chain.isTimed(each.slot) &&
      !chain.isLacking(each)
    ) {
      app.known.add(signature);
    }
  }
}

/**
 * Takes one visit from its start to its end.
 *
 * @param bench - The chain, the checks and the clock.
 * @param arrival - The run of the app, and what the browser kept.
 * @param met - Counts the cases met.
 * @returns What the browser's storage holds after the visit.
 */
async function visitOnce(
  bench: Bench,
  { app, isNew, browser, handed }: Arrival,
  met: Met,
): Promise<KeptStore> {
  const { chain, clock } = bench;
  const visit = chain.goOn();
  clock.now += 1_000;
  const copy = inStore(handed);
  const held = givenBy(app);
  await app.exchange.take(
    bench.body({
      pool: copy.pool,
      wallet: AT.wallet,
      walletPast: copy.wallet,
    }),
    poolRead,
  );
  const had = givenBy(app);
  compareKept(
    had,
    chain,
    endsOfBoth(held, copy, chain),
    "the app, once handed",
  );
  await app.history.catchUp();
  const pool = app.history.activity()?.readAt === clock.now;
  if (pool) {
    comparePool(app.history, chain);
    if (isNew) {
      compareList(had, chain, visit);
    }
  }
  const read = await app.pasts
    .read(AT.wallet, true, poolRead)
    .catch(() => null);
  const isTold = read === null || compareWallet(read, chain);
  compareAsked(had, app, chain, read !== null);
  const given = givenBy(app);
  const ends = endsAfter(had, chain, { pool, wallet: read !== null });
  compareKept(given, chain, ends, "the app, once it has read");
  const kept = inStore(browser);
  const store = merged(browser, given, LIMITS, clock.now);
  const both = endsOfBoth(kept, given, chain);
  compareKept(inStore(store), chain, both, "the browser");
  const cases: Partial<Record<keyof Met, boolean>> = {
    ...casesOf(bench, had, isNew, visit),
    "a request was not answered": !pool || read === null,
    "a stake's transaction had no time, or no record": !isTold,
    "an older copy was handed over": hasMore(kept, copy, chain),
    "the app had more than it was handed": hasMore(held, copy, chain),
    "the browser had more than it was given": hasMore(kept, given, chain),
    "the browser had lost its copy":
      browser.pool === null && chain.past.length > 1,
  };
  for (const each of CASES) {
    met[each] += Number(cases[each] ?? false);
  }
  note(bench, app);
  return store;
}

/**
 * Makes a count of cases that has met none.
 *
 * @returns Each case, with 0.
 */
export function noneMet(): Met {
  return Object.fromEntries(CASES.map((each) => [each, 0])) as Met;
}

/**
 * Chooses what the page hands over at a visit.
 *
 * @param copies - What the storage held after each visit so far.
 * @param roll - Chance.
 * @returns What it holds now; an older copy one time in six.
 */
function handedAt(copies: ReadonlyArray<KeptStore>, roll: Dice): KeptStore {
  const at = roll(6) === 0 ? roll(copies.length) : copies.length - 1;
  return copies[at] ?? NOTHING;
}

/**
 * Takes a page through many visits, and compares each with the truth.
 *
 * @param seed - Which story chance tells: a whole number from 1.
 * @param count - How many visits.
 * @param met - Counts the cases met.
 * @throws When what the app told, kept or asked for at a visit is not
 *   as it should be. The message names the seed and the visit.
 */
export async function visitsOf(
  seed: number,
  count: number,
  met: Met,
): Promise<void> {
  const roll = diceOf(seed);
  const { program, stakePool, wallet } = AT;
  const chain = await madeUpChain(
    { program, stakePool, wallet, vaults: VAULTS },
    roll,
  );
  const bench: Bench = {
    chain,
    checker: keptChecker(),
    body: apiBodies().handKept,
    clock: { now: 1_800_000_000_000 },
    everRead: new Set(),
  };
  let app = start(bench);
  let isNew = true;
  let copies: ReadonlyArray<KeptStore> = [NOTHING];
  for (let visit = 1; visit <= count; visit += 1) {
    const browser = copies.at(-1) ?? NOTHING;
    const handed = handedAt(copies, roll);
    try {
      const store = await visitOnce(
        bench,
        { app, isNew, browser, handed },
        met,
      );
      /*- One time in twelve the storage is emptied, and no tab has a
          copy of what it held. */
      copies = roll(12) === 0 ? [NOTHING] : [...copies, store];
    } catch (error) {
      throw new Error(`seed ${seed}, visit ${visit}: ${messageOf(error)}`, {
        cause: error,
      });
    }
    isNew = roll(2) === 0;
    app = isNew ? start(bench) : app;
  }
}
