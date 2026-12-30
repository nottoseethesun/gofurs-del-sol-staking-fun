/**
 * Everything the app does for the person using it, in one place: read
 * the pool and a wallet, preview a stake, prepare a transaction for the
 * wallet to sign, read the Stats section's figures, and read the past of
 * the pool and of a wallet.
 *
 * The server's routes (`app/staking/server/routes.ts`) call this for all
 * of it. Each read of the chain is kept for a short while
 * (`pool-reads.ts`), so that the client's parts share one read. A read
 * made for a transaction, or after one, is always fresh.
 *
 * What a person set in the app comes along with each call whose answer
 * goes by it (`lib/config/own-settings.ts`): how old a price may be, the
 * order in which the rpc endpoints are asked, and the list of providers
 * the chain's past is read through. The service keeps none of it. What
 * it read through a person's own list goes as the request that brought
 * the list is over (`pasts.ts`). So a call that needs the past takes a
 * signal, which says that its request is over. What the service holds of
 * the pool as it is now is one for all: the endpoints are the same in
 * every order.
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
import { buildTransaction, type BuildSettings } from "../chain/build.ts";
import type { ChainClient } from "../chain/chain-client.ts";
import type { ChainOrders } from "../chain/chain-orders.ts";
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
import { UserError } from "../user-error.ts";
import type {
  ActivityBody,
  CalendarBody,
  HandKeptBody,
  HistoryBody,
} from "./api-paths.ts";
import { assertZone } from "./calendar.ts";
import type { Explain } from "./explain.ts";
import { historyViewOf } from "./history-view.ts";
import type { PoolHistory } from "./history.ts";
import { createKeptExchange } from "./kept-exchange.ts";
import type { KeptChecker } from "./kept-schema.ts";
import { namedAccounts, type NamedAccount } from "./named-accounts.ts";
import { createPasts, type HeldPast } from "./pasts.ts";
import { planClaim, planStake, planUnstake, type TxPlan } from "./plan.ts";
import type { PoolSettings, PoolSnapshot } from "./pool-reader.ts";
import { createPoolReads } from "./pool-reads.ts";
import { statsViewOf, type StatsOptions, type StatsView } from "./stats.ts";
import type {
  CalendarFileView,
  HistoryProgressView,
  HistoryView,
  KeptTakenView,
  PoolPastView,
  PoolView,
  PreviewView,
  PriceView,
  WalletPastView,
  WalletView,
} from "./view-types.ts";
import { poolViewOf, previewOf, stakeViewsOf, walletViewOf } from "./views.ts";
import { walletCalendar, type CalendarHouse } from "./wallet-calendar.ts";
import type { WalletPast } from "./wallet-history.ts";
import { createWalletPasts, pastOfKept } from "./wallet-pasts.ts";

/** Why a transaction was not registered: its request gave up waiting. */
const GAVE_UP =
  "The request for this transaction gave up waiting for the network, so " +
  "none was prepared.";

/** Why the pool's past is not up to date, for a failure with no words. */
const NOT_CAUGHT_UP =
  "What is new in the pool's past could not be read just now.";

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
  /** The chain, with its endpoints in the order each person set. */
  readonly orders: Pick<ChainOrders, "use" | "raiseFloor">;
  /** The lists of providers through which the chain's past is read. */
  readonly lists: Pick<PastLists, "use">;
  /** Opens what the chain's past says of the pool, as one list tells it. */
  readonly poolHistoryOf: (past: PastReads) => PoolHistory;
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

/** What a request asks for, without what its person set in the app. */
export type Asked<Body> = Omit<Body, "own">;

/**
 * Everything the app does for the person using it. What they set in the
 * app comes last in each call that goes by it, and is left out when
 * nothing is set. A signal named `over` aborts when the request is over
 * before the call is.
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
    own?: OwnSettings,
  ) => Promise<PreviewView>;
  /** Prepares a new stake for the wallet to sign. */
  readonly prepareStake: (
    ask: StakeAsk,
    gaveUp: AbortSignal,
    own?: OwnSettings,
  ) => Promise<TxView>;
  /** Prepares a claim of a stake's rewards. */
  readonly prepareClaim: (
    ask: StakeAction,
    gaveUp: AbortSignal,
    own?: OwnSettings,
  ) => Promise<TxView>;
  /** Prepares an unstake. */
  readonly prepareUnstake: (
    ask: StakeAction,
    gaveUp: AbortSignal,
    own?: OwnSettings,
  ) => Promise<TxView>;
  /** Reads the Stats section's figures. */
  readonly stats: (
    wallet: string,
    fresh: boolean,
    own?: OwnSettings,
  ) => Promise<StatsView>;
  /**
   * Brings the pool's past up to date, and tells its transactions by day.
   *
   * @throws When what is new cannot be read, and nothing is held from an
   *   earlier read.
   */
  readonly activity: (
    asked: Asked<ActivityBody>,
    over: AbortSignal,
    own?: OwnSettings,
  ) => Promise<PoolPastView>;
  /**
   * Reads a wallet's stakes over time, past and present. The first
   * read of a wallet with many past stakes takes a while.
   */
  readonly history: (
    asked: Asked<HistoryBody>,
    over: AbortSignal,
    own?: OwnSettings,
  ) => Promise<WalletPastView>;
  /** How far the read of a wallet's past has got. */
  readonly historyProgress: (
    wallet: string,
    over: AbortSignal,
    own?: OwnSettings,
  ) => Promise<HistoryProgressView>;
  /**
   * Takes what a browser kept of a wallet's past, where it reaches
   * further than what the app holds. A kept past that does not fit is
   * passed over, and never an error, here and in each call that brings
   * one.
   *
   * @returns The wallet's stakes over time as they are held, at once and
   *   with no read of its past: to be shown while the past is brought up
   *   to date.
   */
  readonly handKept: (
    asked: Asked<HandKeptBody>,
    over: AbortSignal,
    own?: OwnSettings,
  ) => Promise<KeptTakenView>;
  /** Writes a calendar file of a wallet's unlock dates. */
  readonly calendar: (
    asked: Asked<CalendarBody>,
    over: AbortSignal,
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
 * @param deps - The chain, the configuration and the tracker.
 * @returns The service.
 */
export function createStakingService(deps: ServiceDeps): StakingService {
  const { settings, creatures, tracker, explain } = deps;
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

  const reads = createPoolReads({
    pool,
    statsOptions,
    statsCacheMs: settings.stats.cacheMs,
    overviewCacheMs: settings.overviewCacheMs,
    walletsKept: settings.walletsKept,
    creatures,
    log: deps.log,
    now,
  });

  /** Does work with the chain, its endpoints in the order a person set. */
  const withChain = async <T>(
    own: OwnSettings,
    work: (chain: ChainClient) => Promise<T>,
  ): Promise<T> => deps.orders.use(own.rpcOrder ?? [], work);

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
    chain: ChainClient,
    { wallets, exchange }: HeldPast,
    wallet: Address,
    asked: Pick<HistoryBody, "fresh" | "walletPast">,
  ): Promise<HistoryView> => {
    /*- The check of a body lets `null` stand for a part left out. */
    const fresh = asked.fresh ?? false;
    const snapshot = await reads.snapshot(chain, wallet, fresh);
    await exchange.takeWallet(wallet, asked.walletPast ?? null, snapshot);
    const { past, readAt } = await wallets.read(wallet, fresh, async (one) =>
      reads.snapshot(chain, one, false),
    );
    return spansOf(snapshot, wallet, past, readAt);
  };

  /** Brings the pool's past up to date; says why, where it cannot be. */
  const caughtUp = async (
    history: PoolHistory,
    fresh: boolean,
  ): Promise<Pick<PoolPastView, "activity" | "behind">> => {
    let behind: string | null = null;
    try {
      await history.catchUp(fresh);
    } catch (error) {
      if (history.activity() === null) {
        throw error;
      }
      behind = error instanceof UserError ? error.message : NOT_CAUGHT_UP;
    }
    const activity = history.activity();
    if (activity === null) {
      throw new Error("The pool's past was read, and nothing of it is held.");
    }
    return { activity, behind };
  };

  const pasts = createPasts({
    lists: deps.lists,
    open: (past) => {
      const history = deps.poolHistoryOf(past);
      const wallets = createWalletPasts({
        chain: past,
        slots: pool.receiptSlots,
        walletsKept: settings.walletsKept,
        history: settings.history,
        log: deps.log,
        now,
      });
      const exchange = createKeptExchange({
        checker: deps.kept,
        isKept: settings.history.browser.characters > 0,
        of: { genesisHash: settings.genesisHash, stakePool: pool.stakePool },
        stakePool: pool.stakePool,
        history,
        walletPasts: wallets,
        log: deps.log,
      });
      return { history, wallets, exchange };
    },
  });

  /** Plans and builds a transaction on a fresh read of the wallet. */
  const prepare = async (
    walletText: string,
    gaveUp: AbortSignal,
    own: OwnSettings,
    plan: (snapshot: PoolSnapshot) => Promise<TxPlan> | TxPlan,
  ): Promise<TxView> => {
    const wallet = walletAddress(walletText);
    if (tracker.inFlight(wallet)) {
      throw new UserError(IN_FLIGHT, 409);
    }
    const { planned, built } = await withChain(own, async (chain) => {
      const planned = await plan(await reads.snapshot(chain, wallet, true));
      const built = await buildTransaction(
        { chain, settings: settings.build, explain, log: deps.log },
        wallet,
        planned.instructions,
      );
      return { planned, built };
    });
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
      figures from before it (`spec/cache.pml`). An endpoint that has not
      got as far as the transaction is not read from, in any order. */
  tracker.whenSettled((wallet) => {
    deps.orders.raiseFloor();
    reads.forget(wallet);
    pasts.forget(wallet);
  });

  return {
    overview: async (walletText, fresh, own = {}) => {
      const wallet = walletText === null ? null : walletAddress(walletText);
      /*- The transaction's state is taken before the read is waited
          for. So the state is never newer than the figures beside it. */
      const transaction = wallet === null ? null : tracker.latest(wallet);
      const snapshot = await withChain(own, async (chain) =>
        reads.snapshot(chain, wallet, fresh),
      );
      return {
        pool: poolViewOf(snapshot),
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
    preview: async (walletText, amount, lockupSeconds, own = {}) => {
      const wallet = walletText === null ? null : walletAddress(walletText);
      const snapshot = await withChain(own, async (chain) =>
        reads.snapshot(chain, wallet, false),
      );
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
    prepareStake: async (ask, gaveUp, own = {}) =>
      prepare(ask.wallet, gaveUp, own, async (snapshot) =>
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
    prepareClaim: async (ask, gaveUp, own = {}) =>
      prepare(ask.wallet, gaveUp, own, (snapshot) =>
        planClaim(snapshot, ask.nonce, ask.unwrap, planSettings),
      ),
    prepareUnstake: async (ask, gaveUp, own = {}) =>
      prepare(ask.wallet, gaveUp, own, (snapshot) =>
        planUnstake(snapshot, ask.nonce, ask.unwrap, planSettings),
      ),
    stats: async (wallet, fresh, own = {}) =>
      statsViewOf(
        await withChain(own, async (chain) => reads.figures(chain, fresh)),
        statsOptions,
        wallet,
      ),
    activity: async (asked, over, own = {}) =>
      pasts.use(own, over, async ({ history, exchange }) => {
        exchange.takePool(asked.pool ?? null);
        const read = await caughtUp(history, asked.fresh ?? false);
        const opened = history.openedAt();
        return {
          ...read,
          openedAt: opened === null ? null : Number(opened) * 1_000,
          keep: exchange.give(null),
        };
      }),
    history: async (asked, over, own = {}) => {
      const wallet = walletAddress(asked.wallet);
      return withChain(own, async (chain) =>
        pasts.use(own, over, async (held) => ({
          history: await historyOf(chain, held, wallet, asked),
          keep: held.exchange.give(wallet),
        })),
      );
    },
    historyProgress: async (walletText, over, own = {}) => {
      const wallet = walletAddress(walletText);
      return pasts.use(own, over, async ({ wallets }) =>
        wallets.progress(wallet),
      );
    },
    handKept: async (asked, over, own = {}) => {
      const wallet = walletAddress(asked.wallet);
      return withChain(own, async (chain) =>
        pasts.use(own, over, async ({ wallets, exchange }) => {
          const snapshot = await reads.snapshot(chain, wallet, false);
          await exchange.takeWallet(wallet, asked.walletPast ?? null, snapshot);
          const held = wallets.kept(wallet);
          return {
            history:
              held === null
                ? null
                : spansOf(snapshot, wallet, pastOfKept(held), held.readAt),
          };
        }),
      );
    },
    calendar: async (asked, over, own = {}) => {
      const { format, zone } = asked;
      const wallet = walletAddress(asked.wallet);
      assertZone(zone);
      return withChain(own, async (chain) =>
        walletCalendar(settings, {
          wallet,
          snapshot: await reads.snapshot(chain, wallet, false),
          history: async () =>
            pasts.use(own, over, async (held) =>
              historyOf(chain, held, wallet, asked),
            ),
          format,
          zone,
          generatedAt: now(),
          log: deps.log,
        }),
      );
    },
  };
}
