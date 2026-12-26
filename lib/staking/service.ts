/**
 * Everything the app does for the person using it, in one place: read
 * the pool and a wallet, preview a stake, prepare a transaction for the
 * wallet to sign, read the Stats section's figures, and read a wallet's
 * stakes over time.
 *
 * The server's routes (`app/staking/server/routes.ts`) call this and
 * nothing else. Each read of the chain is kept for a short while
 * (`lib/cached.ts`), so that the client's parts share one read. A read
 * made for a transaction, or after one, is always fresh.
 *
 * What a person set in the app comes along with each call whose answer
 * goes by it (`lib/config/own-settings.ts`): how old a price may be, and
 * the list of providers the chain's past is read through. The service
 * keeps none of it. What it holds of the past, it holds for each list
 * apart (`pasts.ts`).
 *
 * A transaction is prepared in three steps: read the wallet fresh,
 * plan the instructions (`plan.ts`), and try the transaction out
 * (`lib/chain/build.ts`). Only then is it registered
 * (`lib/chain/tx-tracker.ts`), which refuses it if another of the
 * wallet's transactions went on its way meanwhile.
 *
 * @module
 */
import { address as toAddress, isAddress, type Address } from "@solana/kit";
import { cached, type Cached } from "../cached.ts";
import { buildTransaction, type BuildSettings } from "../chain/build.ts";
import type { ChainClient } from "../chain/chain-client.ts";
import type { PastReads } from "../chain/past-chain.ts";
import type { PastLists } from "../chain/past-lists.ts";
import { IN_FLIGHT, type TxTracker, type TxView } from "../chain/tx-tracker.ts";
import {
  priceMinutesOf,
  type OwnSettings,
  type PriceChoices,
} from "../config/own-settings.ts";
import type { Log } from "../log/log.ts";
import type { SeaCreatures } from "../prices/sea-creature.ts";
import { recentOf } from "../recent.ts";
import { UserError } from "../user-error.ts";
import type { CalendarFormat, HandKeptBody } from "./api-paths.ts";
import { assertZone } from "./calendar.ts";
import type { Explain } from "./explain.ts";
import { historyViewOf } from "./history-view.ts";
import { createKeptExchange } from "./kept-exchange.ts";
import type { KeptChecker } from "./kept-schema.ts";
import { statsLine, walletLine } from "./log-lines.ts";
import { namedAccounts, type NamedAccount } from "./named-accounts.ts";
import { createPasts, type PoolKeeper } from "./pasts.ts";
import { planClaim, planStake, planUnstake, type TxPlan } from "./plan.ts";
import {
  ShapeChangedError,
  readShape,
  readSnapshot,
  type PoolSettings,
  type PoolShape,
  type PoolSnapshot,
} from "./pool-reader.ts";
import {
  readStats,
  statsViewOf,
  type StatsData,
  type StatsOptions,
  type StatsView,
} from "./stats.ts";
import type {
  CalendarFileView,
  HistoryProgressView,
  HistoryView,
  KeptTakenView,
  KeptView,
  PoolView,
  PreviewView,
  PriceView,
  WalletView,
} from "./view-types.ts";
import { poolViewOf, previewOf, stakeViewsOf, walletViewOf } from "./views.ts";
import { walletCalendar, type CalendarHouse } from "./wallet-calendar.ts";
import type { WalletPast } from "./wallet-history.ts";
import { createWalletPasts, type WalletPasts } from "./wallet-pasts.ts";

/** Why a transaction was not registered: its request gave up waiting. */
const GAVE_UP =
  "The request for this transaction gave up waiting for the network, so " +
  "none was prepared.";

/** The pool, a wallet's place in it, and the wallet's transaction. */
export interface OverviewView {
  /** The pool. */
  readonly pool: PoolView;
  /** The accounts the app works with. */
  readonly accounts: ReadonlyArray<NamedAccount>;
  /** The wallet; `null` when none was named. */
  readonly wallet: WalletView | null;
  /** The wallet's latest transaction, if the app remembers one. */
  readonly transaction: TxView | null;
  /** What each token is worth in US dollars, by mint, where known. */
  readonly prices: Readonly<Record<string, PriceView>>;
}

/** What the service is configured with. */
export interface ServiceSettings extends CalendarHouse {
  /** The pool's configuration, as `staking.json` gives it. */
  readonly staking: {
    readonly program: string;
    readonly stakePool: string;
    readonly mint: string;
    readonly wrappedSolMint: string;
    readonly tokens: ReadonlyMap<string, { symbol: string; name: string }>;
    readonly burnAddresses: ReadonlyArray<string>;
    readonly receiptSlots: number;
    readonly holderLabels: ReadonlyMap<string, string>;
  };
  /** The Stats section's configuration. */
  readonly stats: {
    readonly cacheMs: number;
    readonly heatmap: { readonly top: number; readonly neighbors: number };
    readonly topStakers: number;
    readonly stakerList: number;
    readonly lockupBucketDays: ReadonlyArray<number>;
  };
  /** How long a read of the pool and a wallet is kept, in milliseconds. */
  readonly overviewCacheMs: number;
  /** How many wallets' reads are kept at once. */
  readonly walletsKept: number;
  /** The network's genesis hash, which a kept past is told by. */
  readonly genesisHash: string;
  /** How a transaction is budgeted. */
  readonly build: BuildSettings;
  /** How often the prices are asked for, and what a person can pick. */
  readonly prices: PriceChoices;
  /** How a wallet's past is read. */
  readonly history: {
    /** The most pages of one address's past that are read. */
    readonly maxPages: number;
    /** How long the Stats figures wait for the pool's past, in ms. */
    readonly statsWaitMs: number;
    /** How many never-used stake numbers in a row end the look. */
    readonly emptyRun: number;
    /** How long a wallet's past is kept, in milliseconds. */
    readonly cacheMs: number;
    /** How many past transactions are kept in memory. */
    readonly transactionsKept: number;
    /** What a browser keeps of the past. */
    readonly browser: {
      /** The most characters all of it may take; 0 keeps nothing. */
      readonly characters: number;
    };
  };
}

/** What the service uses from outside. */
export interface ServiceDeps {
  /** The chain client: every read but those of the past. */
  readonly chain: ChainClient;
  /** The lists of providers through which the chain's past is read. */
  readonly lists: Pick<PastLists, "use">;
  /** Opens what the chain's past says of the pool, as one list tells it. */
  readonly poolHistoryOf: (past: PastReads) => PoolKeeper;
  /** The configuration. */
  readonly settings: ServiceSettings;
  /** Names shares by their Sea Creature size. */
  readonly creatures: SeaCreatures;
  /** The record of the app's transactions. */
  readonly tracker: TxTracker;
  /** Explains a transaction's failure. */
  readonly explain: Explain;
  /** The tokens' prices in US dollars, as far as they are known. */
  readonly prices: {
    readonly known: (maxAgeMs: number) => Readonly<Record<string, PriceView>>;
  };
  /** Checks what a browser kept of the chain's past. */
  readonly kept: KeptChecker;
  /** The log. */
  readonly log: Log;
  /** The time, in milliseconds; tests pass their own. */
  readonly now?: () => number;
}

/** A stake, as the page asks for it. */
export interface StakeAsk {
  /** The wallet. */
  readonly wallet: string;
  /** The tokens to stake, in the token's smallest unit. */
  readonly amount: bigint;
  /** The lock-up, in seconds. */
  readonly lockupSeconds: bigint;
  /** The stake's number: the one the page showed as the wallet's next. */
  readonly nonce: number;
}

/** A claim or an unstake, as the page asks for it. */
export interface StakeAction {
  /** The wallet. */
  readonly wallet: string;
  /** The stake's number among the wallet's stakes. */
  readonly nonce: number;
  /** Whether to turn wrapped SOL rewards into SOL. */
  readonly unwrap: boolean;
}

/**
 * Everything the app does for the person using it. What they set in the
 * app comes last in each call that goes by it, and is left out when
 * nothing is set.
 */
export interface StakingService {
  /** Reads the pool and, when named, a wallet. */
  readonly overview: (
    wallet: string | null,
    fresh: boolean,
    own?: OwnSettings,
  ) => Promise<OverviewView>;
  /** What a stake being considered would be. */
  readonly preview: (
    wallet: string | null,
    amount: bigint,
    lockupSeconds: bigint,
  ) => Promise<PreviewView>;
  /** Prepares a new stake for the wallet to sign. */
  readonly prepareStake: (
    ask: StakeAsk,
    gaveUp: AbortSignal,
  ) => Promise<TxView>;
  /** Prepares a claim of a stake's rewards. */
  readonly prepareClaim: (
    ask: StakeAction,
    gaveUp: AbortSignal,
  ) => Promise<TxView>;
  /** Prepares an unstake. */
  readonly prepareUnstake: (
    ask: StakeAction,
    gaveUp: AbortSignal,
  ) => Promise<TxView>;
  /** Reads the Stats section's figures. */
  readonly stats: (
    wallet: string,
    fresh: boolean,
    own?: OwnSettings,
  ) => Promise<StatsView>;
  /**
   * Reads a wallet's stakes over time, past and present. The first
   * read of a wallet with many past stakes takes a while.
   */
  readonly history: (
    wallet: string,
    fresh: boolean,
    own?: OwnSettings,
  ) => Promise<HistoryView>;
  /** How far the read of a wallet's past has got. */
  readonly historyProgress: (
    wallet: string,
    own?: OwnSettings,
  ) => Promise<HistoryProgressView>;
  /**
   * Takes what a browser kept of the chain's past, where the app holds
   * nothing of it yet, so that only what is newer is read. A kept past
   * that does not fit is passed over, and never an error.
   *
   * @returns The named wallet's stakes over time as they are held, at
   *   once and with no read of its past: to be shown while the past is
   *   brought up to date.
   */
  readonly handKept: (handed: HandKeptBody) => Promise<KeptTakenView>;
  /**
   * What the app holds of the chain's past that can no longer change:
   * for the browser to keep.
   */
  readonly takeKept: (
    wallet: string | null,
    own?: OwnSettings,
  ) => Promise<KeptView>;
  /** Writes a calendar file of a wallet's unlock dates. */
  readonly calendar: (
    wallet: string,
    format: CalendarFormat,
    zone: string,
    own?: OwnSettings,
  ) => Promise<CalendarFileView>;
}

/**
 * Reads a wallet's address from text.
 *
 * @param text - What the page sent.
 * @returns The address.
 * @throws {UserError} When the text is not a Solana address.
 */
export function walletAddress(text: string): Address {
  if (!isAddress(text)) {
    throw new UserError("That is not a Solana wallet address.", 400);
  }
  return toAddress(text);
}

/**
 * Builds the service.
 *
 * @param deps - The chain client, the configuration and the tracker.
 * @returns The service.
 */
export function createStakingService(deps: ServiceDeps): StakingService {
  const { chain, settings, creatures, tracker, explain } = deps;
  const now = deps.now ?? Date.now;
  const pool: PoolSettings = {
    program: toAddress(settings.staking.program),
    stakePool: toAddress(settings.staking.stakePool),
    mint: toAddress(settings.staking.mint),
    tokens: settings.staking.tokens,
    burnAddresses: settings.staking.burnAddresses.map((item) =>
      toAddress(item),
    ),
    receiptSlots: settings.staking.receiptSlots,
  };
  const statsOptions: StatsOptions = {
    top: settings.stats.heatmap.top,
    neighbors: settings.stats.heatmap.neighbors,
    topStakers: settings.stats.topStakers,
    listedStakers: settings.stats.stakerList,
    lockupBucketDays: settings.stats.lockupBucketDays,
    labels: settings.staking.holderLabels,
  };

  const shape: Cached<PoolShape> = cached(
    async () => readShape(chain, pool),
    Number.POSITIVE_INFINITY,
    now,
  );
  const snapshots = new Map<string, Cached<PoolSnapshot>>();
  /*- How many reads of the figures have begun: a list's past is brought
      up to date with each. */
  let figuresRead = 0;
  const statsData: Cached<StatsData> = cached(
    async () => {
      figuresRead += 1;
      const began = now();
      const data = await readStats(
        chain,
        pool,
        await shape.get(),
        statsOptions,
        creatures,
        now,
      );
      deps.log.info(statsLine(data, data.readAt - began));
      /*- Counted from the ask, before the pool's shape was read. A past
          that is brought up to date beside the figures began then too. */
      return { ...data, beganAt: began };
    },
    settings.stats.cacheMs,
    now,
  );

  /**
   * The kept reads of the pool with one wallet. The first read of a
   * wallet says in the log what the wallet has. The ones after it say
   * so only when every small step is asked for: a page reads again
   * and again.
   */
  const readsOf = (wallet: Address | null): Cached<PoolSnapshot> =>
    recentOf(
      snapshots,
      wallet ?? "",
      () => {
        let write = deps.log.info;
        return cached(
          async () => {
            const read = await readSnapshot(
              chain,
              pool,
              await shape.get(),
              wallet,
            );
            if (read.wallet !== null) {
              write(walletLine(read, read.wallet));
              write = deps.log.verbose;
            }
            return read;
          },
          settings.overviewCacheMs,
          now,
        );
      },
      settings.walletsKept,
    );

  /**
   * Runs a read; when the pool names other accounts than before, reads
   * its shape again and runs the read once more.
   */
  const withShape = async <T>(
    read: (fresh: boolean) => Promise<T>,
    fresh: boolean,
  ): Promise<T> => {
    try {
      return await read(fresh);
    } catch (error) {
      if (!(error instanceof ShapeChangedError)) {
        throw error;
      }
      deps.log.info(
        "[staking] the pool names other accounts than before: read again",
      );
      await shape.get(true);
      return read(true);
    }
  };

  const snapshotOf = async (
    wallet: Address | null,
    fresh: boolean,
  ): Promise<PoolSnapshot> =>
    withShape(async (again) => readsOf(wallet).get(again), fresh);

  /** A wallet's stakes over time: its open stakes, with a past. */
  const spansOf = (
    snapshot: PoolSnapshot,
    wallet: Address,
    past: WalletPast,
    readAt: number,
  ): HistoryView =>
    historyViewOf({
      wallet,
      chainTime: Number(snapshot.chainTime) * 1_000,
      rule: snapshot.pool,
      rewards: snapshot.shape.rewards.length,
      open:
        snapshot.wallet === null ? [] : stakeViewsOf(snapshot, snapshot.wallet),
      past,
      readAt,
    });

  /*- The open stakes are read first, and the past after them. So a
      stake that is open is in the past too, unless the past could not
      be read whole. */
  const historyOf = async (
    wallets: WalletPasts,
    wallet: Address,
    fresh: boolean,
  ): Promise<HistoryView> => {
    const snapshot = await snapshotOf(wallet, fresh);
    const { past, readAt } = await wallets.read(wallet, fresh);
    return spansOf(snapshot, wallet, past, readAt);
  };

  const pasts = createPasts({
    lists: deps.lists,
    statsWaitMs: settings.history.statsWaitMs,
    open: (past) => {
      const history = deps.poolHistoryOf(past);
      const wallets = createWalletPasts({
        chain: past,
        snapshotOf: async (wallet) => snapshotOf(wallet, false),
        slots: pool.receiptSlots,
        walletsKept: settings.walletsKept,
        history: settings.history,
        log: deps.log,
        now,
      });
      const exchange = createKeptExchange({
        checker: deps.kept,
        takes: settings.history.browser.characters > 0,
        of: { genesisHash: settings.genesisHash, stakePool: pool.stakePool },
        stakePool: pool.stakePool,
        history,
        walletPasts: wallets,
        snapshotOf: async (wallet) => snapshotOf(wallet, false),
        spansOf,
        walletAddress,
        log: deps.log,
      });
      return { history, wallets, exchange };
    },
  });

  /** Plans and builds a transaction on a fresh read of the wallet. */
  const prepare = async (
    walletText: string,
    gaveUp: AbortSignal,
    plan: (snapshot: PoolSnapshot) => Promise<TxPlan> | TxPlan,
  ): Promise<TxView> => {
    const wallet = walletAddress(walletText);
    if (tracker.inFlight(wallet)) {
      throw new UserError(IN_FLIGHT, 409);
    }
    const planned = await plan(await snapshotOf(wallet, true));
    const built = await buildTransaction(
      { chain, settings: settings.build, explain, log: deps.log },
      wallet,
      planned.instructions,
    );
    /*- The request that asked gave up waiting, and its page was told
     *  so. A transaction registered now would be one nobody asked to
     *  see. */
    if (gaveUp.aborted) {
      throw new UserError(GAVE_UP, 503);
    }
    return tracker.open(wallet, planned.summary, built);
  };

  const planSettings = {
    wrappedSolMint: settings.staking.wrappedSolMint,
    receiptSlots: settings.staking.receiptSlots,
  };

  /*- A settled transaction changed what the chain holds: the wallet's
      balances and stakes, and the pool's totals. What was read before
      it is forgotten in the same step in which the transaction's state
      changes. So no request is told the transaction settled beside
      figures from before it (`spec/cache.pml`). */
  tracker.whenSettled((wallet) => {
    snapshots.get(wallet)?.forget();
    snapshots.get("")?.forget();
    pasts.forget(wallet);
    statsData.forget();
  });

  return {
    overview: async (walletText, fresh, own = {}) => {
      const wallet = walletText === null ? null : walletAddress(walletText);
      /*- The transaction's state is taken before the read is waited
          for. So the state is never newer than the figures beside it. */
      const transaction = wallet === null ? null : tracker.latest(wallet);
      const snapshot = await snapshotOf(wallet, fresh);
      const opened = await pasts.use(own, async ({ history }) =>
        history.openedAt(),
      );
      return {
        pool: poolViewOf(snapshot, opened),
        accounts: namedAccounts(snapshot, settings.staking.burnAddresses),
        wallet:
          snapshot.wallet === null
            ? null
            : await walletViewOf(
                snapshot,
                snapshot.wallet,
                pool.receiptSlots,
                creatures,
              ),
        transaction,
        prices: deps.prices.known(
          priceMinutesOf(own, settings.prices) * 60_000,
        ),
      };
    },
    preview: async (walletText, amount, lockupSeconds) => {
      const wallet = walletText === null ? null : walletAddress(walletText);
      const snapshot = await snapshotOf(wallet, false);
      if (
        amount <= 0n ||
        lockupSeconds < snapshot.pool.minDuration ||
        lockupSeconds > snapshot.pool.maxDuration
      ) {
        throw new UserError(
          "Enter an amount above zero and a lock-up the pool allows.",
          422,
        );
      }
      return previewOf(snapshot, amount, lockupSeconds, creatures);
    },
    prepareStake: async (ask, gaveUp) =>
      prepare(ask.wallet, gaveUp, async (snapshot) =>
        planStake(
          snapshot,
          {
            amount: ask.amount,
            lockupSeconds: ask.lockupSeconds,
            nonce: ask.nonce,
          },
          planSettings,
        ),
      ),
    prepareClaim: async (ask, gaveUp) =>
      prepare(ask.wallet, gaveUp, (snapshot) =>
        planClaim(snapshot, ask.nonce, ask.unwrap, planSettings),
      ),
    prepareUnstake: async (ask, gaveUp) =>
      prepare(ask.wallet, gaveUp, (snapshot) =>
        planUnstake(snapshot, ask.nonce, ask.unwrap, planSettings),
      ),
    stats: async (wallet, fresh, own = {}) =>
      pasts.use(own, async (state) => {
        /*- A read of the figures that is due begins in the call, so its
            count is known in the next line. The past is brought up to
            date beside it. One that must wait for the read under way to
            end begins only then, and the past follows it. */
        const figures = withShape(async (again) => statsData.get(again), fresh);
        const [data] = await Promise.all([figures, state.keepUp(figuresRead)]);
        await state.keepUp(figuresRead);
        return statsViewOf(
          data,
          statsOptions,
          wallet,
          state.history.activity(),
        );
      }),
    history: async (walletText, fresh, own = {}) => {
      const wallet = walletAddress(walletText);
      return pasts.use(own, async ({ wallets }) =>
        historyOf(wallets, wallet, fresh),
      );
    },
    historyProgress: async (walletText, own = {}) => {
      const wallet = walletAddress(walletText);
      return pasts.use(own, async ({ wallets }) => wallets.progress(wallet));
    },
    handKept: async (handed) =>
      pasts.use(handed.own ?? {}, async ({ exchange }) =>
        exchange.take(handed),
      ),
    takeKept: async (wallet, own = {}) =>
      pasts.use(own, async ({ exchange }) => exchange.give(wallet)),
    calendar: async (walletText, format, zone, own = {}) => {
      const wallet = walletAddress(walletText);
      assertZone(zone);
      const snapshot = await snapshotOf(wallet, false);
      return walletCalendar(settings, {
        wallet,
        snapshot,
        history: async () =>
          pasts.use(own, async ({ wallets }) =>
            historyOf(wallets, wallet, false),
          ),
        format,
        zone,
        generatedAt: now(),
        log: deps.log,
      });
    },
  };
}
