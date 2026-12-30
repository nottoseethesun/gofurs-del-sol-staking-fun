/**
 * Test helper: what the app's API routes reach, as fakes.
 *
 * The routes (`app/staking/server/routes.ts`) read a request, call the
 * staking service or the transaction tracker, and answer in JSON. So
 * a test of them needs neither the chain nor a wallet: a fake service
 * and a fake tracker note each call, and answer with small views of a
 * test's own. A test may replace any method, as with one that never
 * answers.
 *
 * Every address here is a dummy one (`addresses.ts`).
 *
 * @module
 */
import {
  apiRoutes,
  type AppInfo,
  type RouteDeps,
} from "../../app/staking/server/routes.ts";
import type { TxTracker, TxView } from "../../lib/chain/tx-tracker.ts";
import type {
  ReleaseCheck,
  UpdateView,
} from "../../lib/updates/release-check.ts";
import type { OwnSettings } from "../../lib/config/own-settings.ts";
import type { Handler } from "../../lib/http/node-adapter.ts";
import { createPageHandler } from "../../lib/http/page-handler.ts";
import type { RpcStatus } from "../../lib/rpc/rpc-decider.ts";
import { apiBodies } from "../../lib/staking/api-schema.ts";
import type {
  OverviewView,
  StakingService,
} from "../../lib/staking/service.ts";
import type { StatsView } from "../../lib/staking/stats.ts";
import type {
  CalendarFileView,
  HistoryProgressView,
  HistoryView,
  KeptTakenView,
  PoolPastView,
  PoolView,
  PreviewView,
  WalletPastView,
} from "../../lib/staking/view-types.ts";
import { dummyAddress } from "./addresses.ts";
import { logInto } from "./base-log.ts";
import { LISTEN } from "./http-requests.ts";

/** A moment for the views' times, in milliseconds since 1970. */
const MOMENT = 1_750_000_000_000;

/** A deadline no test's work comes near, in milliseconds. */
const AMPLE_MS = 60_000;

/**
 * The most characters a browser keeps of the past, unless a test says
 * otherwise: more than any body without a past may hold.
 */
const AMPLE_KEPT_CHARACTERS = 64 * 1_024;

/** One call a route made to the service or to the tracker. */
export interface Call {
  /** The method called, such as `overview` or `signed`. */
  readonly name: string;
  /**
   * What it was called with, in order. What the person set comes last,
   * and only where the request brought it along.
   */
  readonly args: ReadonlyArray<unknown>;
}

/**
 * What each call asked for. The signal that tells a call when its request
 * is over is left out ({@link signalOf}).
 *
 * @param calls - The calls.
 * @returns The same calls, without their signals.
 */
export function askedIn(calls: ReadonlyArray<Call>): ReadonlyArray<Call> {
  return calls.map(({ name, args }) => ({
    name,
    args: args.filter((arg) => !(arg instanceof AbortSignal)),
  }));
}

/**
 * The signal that tells a call when its request is over.
 *
 * @param call - The call.
 * @returns The signal.
 * @throws {Error} When the call was handed none.
 */
export function signalOf(call: Call | undefined): AbortSignal {
  const signal = call?.args.find((arg) => arg instanceof AbortSignal);
  if (signal === undefined) {
    throw new Error(`${call?.name ?? "no call"} was handed no signal`);
  }
  return signal;
}

/** What the fakes answer with, unless a test says otherwise. */
export interface Views {
  /** The service's answer to `overview`. */
  readonly overview: OverviewView;
  /** The service's answer to `preview`. */
  readonly preview: PreviewView;
  /** The answer to each prepare, and the tracker's to each call. */
  readonly transaction: TxView;
  /** The service's answer to `stats`. */
  readonly stats: StatsView;
  /** The service's answer to `activity`. */
  readonly activity: PoolPastView;
  /** The service's answer to `history`. */
  readonly history: WalletPastView;
  /** The service's answer to `historyProgress`. */
  readonly progress: HistoryProgressView;
  /** The service's answer to `calendar`. */
  readonly calendar: CalendarFileView;
  /** The service's answer to `handKept`. */
  readonly keptTaken: KeptTakenView;
  /** What the check for a newer version found. */
  readonly updates: UpdateView;
}

/** What a test may set of the routes' surroundings. */
export interface ApiWorldOptions {
  /** Methods of the service to use in place of the fake's own. */
  readonly service?: Partial<StakingService>;
  /** Methods of the tracker to use in place of the fake's own. */
  readonly tracker?: Partial<TxTracker>;
  /** The check for a newer version, in place of the fake's own. */
  readonly updates?: ReleaseCheck;
  /** How long a read or a prepare may take; ample when omitted. */
  readonly readDeadlineMs?: number;
  /** How long a read of the chain's past may take; ample when omitted. */
  readonly historyDeadlineMs?: number;
  /**
   * The most characters a browser keeps of the past, and so the most a
   * request brings of it; ample when omitted.
   */
  readonly keptCharacters?: number;
}

/** The API's routes over fakes, and what a test hears from them. */
export interface ApiWorld {
  /** What the routes are built from. */
  readonly deps: RouteDeps;
  /**
   * The routes behind the app's handler, on the tests' address
   * (`http-requests.ts`), with no page files.
   */
  readonly handler: Handler;
  /** Each call the routes made, oldest first. */
  readonly calls: ReadonlyArray<Call>;
  /** Each line the handler logged, oldest first. */
  readonly lines: ReadonlyArray<string>;
  /** What the fakes answer with. */
  readonly views: Views;
}

/**
 * The wallet the views are of.
 *
 * @returns A dummy address.
 */
export function sampleWallet(): string {
  return dummyAddress(7);
}

/**
 * The running app, as the client asks for it once.
 *
 * @returns The app's name, its version, and where it has the logo of the
 *   coin. It has none of the staking token.
 */
export function sampleInfo(): AppInfo {
  return {
    name: "Gofurs Staking Under Test",
    version: "9.8.7",
    coinLogo: "/token-logo.png",
    stakingLogo: null,
  };
}

/**
 * What a person set, as their browser sends it along.
 *
 * @returns A pick for the prices, an order of the rpc endpoints, and a
 *   list of providers of their own.
 */
export function sampleOwnSettings(): OwnSettings {
  return {
    usdPriceMinutes: 45,
    rpcOrder: ["second", "first"],
    historyProviders: [
      { name: "rpc.mine.example", url: "https://rpc.mine.example/" },
      { name: "The Keyed One", key: "a-made-up-key" },
    ],
  };
}

/**
 * The rpc decider's status, with two endpoints named.
 *
 * @returns The status.
 */
export function sampleRpcStatus(): RpcStatus {
  return {
    network: "testnet",
    current: "first",
    holdRemainingMs: 0,
    endpoints: [
      { name: "first", primary: true, state: "in use", why: null },
      { name: "second", primary: false, state: "standby", why: null },
    ],
  };
}

/**
 * A small pool.
 *
 * @returns The pool's view.
 */
function samplePool(): PoolView {
  return {
    slot: "1000",
    chainTime: MOMENT,
    token: {
      mint: dummyAddress(1),
      symbol: "GOFURS",
      name: "Gofurs",
      decimals: 6,
    },
    stakeToken: {
      mint: dummyAddress(2),
      symbol: "sGOFURS",
      name: "Staked Gofurs",
      decimals: 6,
    },
    staked: "5000000",
    supply: "100000000",
    burned: "0",
    circulating: "100000000",
    stakedShare: 0.05,
    totalShares: "10000000",
    stakeSupply: "5000000",
    averageWeight: 2,
    baseWeight: 1,
    maxWeight: 4,
    minLockupSeconds: 86_400,
    maxLockupSeconds: 63_072_000,
    flags: {
      escapeHatch: false,
      depositsDisabled: false,
      depositIgnoresStakeTokens: false,
      withdrawIgnoresStakeTokens: false,
    },
    rewards: [],
  };
}

/**
 * A stake that waits for its wallet's signature.
 *
 * @returns The transaction's view.
 */
function sampleTransaction(): TxView {
  return {
    id: "tx-1",
    kind: "stake",
    wallet: sampleWallet(),
    state: "awaiting-signature",
    version: 1,
    done: false,
    signature: null,
    sent: false,
    finalized: false,
    status: "Waiting for your wallet.",
    problem: null,
    reachable: true,
    summary: {
      kind: "stake",
      nonce: 3,
      tokens: { symbol: "GOFURS", decimals: 6, amount: "1500000" },
      stakeTokens: null,
      rewards: [],
      lockupSeconds: 7_776_000,
      unwraps: false,
    },
    feeLamports: "5000",
    unsigned: "AAAA",
    changedAt: MOMENT,
  };
}

/**
 * The Stats section's figures, of a pool with nothing staked.
 *
 * @returns The figures.
 */
function sampleStats(): StatsView {
  return {
    slot: "1000",
    readAt: MOMENT,
    holders: 12,
    stakers: 0,
    openStakes: 0,
    lockups: [],
    unlocks: [],
    deposits: [],
    topStakers: [],
    stakerList: [],
    sizes: [],
    weightCurve: [{ days: 1, weight: 1 }],
    heatmap: {
      cells: [],
      mode: "top",
      highlight: null,
      search: "none",
      wallet: null,
      neighbors: 2,
    },
    timeline: [],
  };
}

/**
 * A wallet's stakes over time, of a wallet that never staked.
 *
 * @returns The view.
 */
function sampleHistory(): HistoryView {
  return {
    wallet: sampleWallet(),
    chainTime: MOMENT,
    stakes: [],
    complete: true,
    numbersRead: 4,
    readAt: MOMENT,
  };
}

/**
 * The pool's past, of three days, with what is worth keeping of it. Its
 * one signature is 64 ones, which is base58 and no real transaction's.
 *
 * @returns The view.
 */
function sampleActivity(): PoolPastView {
  return {
    activity: {
      days: [
        { day: "2025-06-03", transactions: 2 },
        { day: "2025-06-05", transactions: 1 },
      ],
      from: "2025-06-03",
      to: "2025-06-15",
      complete: true,
      readAt: MOMENT,
    },
    openedAt: 1_748_908_800_000,
    behind: null,
    keep: {
      pool: {
        genesis: dummyAddress(3),
        stakePool: dummyAddress(4),
        at: MOMENT,
        edge: { slot: 900, signatures: ["1".repeat(64)] },
        opened: 1_748_908_800,
        from: 20_242,
        counts: [2, 0, 1],
      },
      wallet: null,
    },
  };
}

/**
 * Makes the views the fakes answer with.
 *
 * @returns The views, each small and whole.
 */
export function sampleViews(): Views {
  return {
    overview: {
      pool: samplePool(),
      accounts: [],
      wallet: null,
      transaction: null,
      prices: {},
    },
    preview: {
      amount: "1500000",
      lockupSeconds: 7_776_000,
      weight: 1.5,
      shares: "2250000",
      stakeTokens: "1500000",
      unlocksAt: MOMENT + 7_776_000_000,
      stakeOfSupply: { share: 0.015, seaCreature: "Shrimp" },
      stakeOfPool: { share: 0.18, seaCreature: "Dolphin" },
      walletOfPool: null,
      walletOfPoolNow: null,
    },
    transaction: sampleTransaction(),
    stats: sampleStats(),
    activity: sampleActivity(),
    history: { history: sampleHistory(), keep: { pool: null, wallet: null } },
    progress: { reading: true, numbers: 3, transactions: 12 },
    calendar: {
      filename: "gofurs-unlocks.ics",
      type: "text/calendar",
      content: "BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n",
      stakes: 0,
      withoutTransaction: 0,
    },
    keptTaken: { history: { ...sampleHistory(), numbersRead: 2 } },
    updates: {
      running: "1.2.3",
      latest: "1.3.0",
      newer: true,
      page: "https://releases.example/latest",
      way: "npm",
      commands: ["npm install the-app@latest"],
      start: "the-app",
    },
  };
}

/**
 * What a call is noted with, with what the person set as the last, where
 * there is any.
 *
 * @param args - The rest of what the call was made with.
 * @param own - What the person set.
 * @returns What is noted.
 */
function withOwn(
  args: ReadonlyArray<unknown>,
  own: OwnSettings | undefined,
): ReadonlyArray<unknown> {
  return own === undefined ? args : [...args, own];
}

/**
 * Builds a staking service that notes each call and answers with the
 * views, or with a test's own method.
 *
 * @param views - What it answers with.
 * @param own - A test's own methods, used in place of the fake's.
 * @param note - Notes one call.
 * @returns The service.
 */
function fakeService(
  views: Views,
  own: Partial<StakingService>,
  note: (name: string, args: ReadonlyArray<unknown>) => void,
): StakingService {
  const answers: StakingService = {
    overview: async () => views.overview,
    preview: async () => views.preview,
    prepareStake: async () => views.transaction,
    prepareClaim: async () => views.transaction,
    prepareUnstake: async () => views.transaction,
    stats: async () => views.stats,
    activity: async () => views.activity,
    history: async () => views.history,
    historyProgress: async () => views.progress,
    handKept: async () => views.keptTaken,
    calendar: async () => views.calendar,
    ...own,
  };
  return {
    overview: (wallet, fresh, set) => {
      note("overview", withOwn([wallet, fresh], set));
      return answers.overview(wallet, fresh, set);
    },
    preview: (wallet, amount, lockupSeconds, set) => {
      note("preview", withOwn([wallet, amount, lockupSeconds], set));
      return answers.preview(wallet, amount, lockupSeconds, set);
    },
    prepareStake: (ask, gaveUp, set) => {
      note("prepareStake", withOwn([ask, gaveUp], set));
      return answers.prepareStake(ask, gaveUp, set);
    },
    prepareClaim: (ask, gaveUp, set) => {
      note("prepareClaim", withOwn([ask, gaveUp], set));
      return answers.prepareClaim(ask, gaveUp, set);
    },
    prepareUnstake: (ask, gaveUp, set) => {
      note("prepareUnstake", withOwn([ask, gaveUp], set));
      return answers.prepareUnstake(ask, gaveUp, set);
    },
    stats: (wallet, fresh, set) => {
      note("stats", withOwn([wallet, fresh], set));
      return answers.stats(wallet, fresh, set);
    },
    activity: (asked, over, set) => {
      note("activity", withOwn([asked, over], set));
      return answers.activity(asked, over, set);
    },
    history: (asked, over, set) => {
      note("history", withOwn([asked, over], set));
      return answers.history(asked, over, set);
    },
    historyProgress: (wallet, over, set) => {
      note("historyProgress", withOwn([wallet, over], set));
      return answers.historyProgress(wallet, over, set);
    },
    handKept: (asked, over, set) => {
      note("handKept", withOwn([asked, over], set));
      return answers.handKept(asked, over, set);
    },
    calendar: (asked, over, set) => {
      note("calendar", withOwn([asked, over], set));
      return answers.calendar(asked, over, set);
    },
  };
}

/**
 * Builds a transaction tracker that notes each call a route makes and
 * answers with the transaction's view, under the id asked for.
 *
 * @param view - The view it answers with.
 * @param own - A test's own methods, used in place of the fake's.
 * @param note - Notes one call.
 * @returns The tracker.
 */
function fakeTracker(
  view: TxView,
  own: Partial<TxTracker>,
  note: (name: string, args: ReadonlyArray<unknown>) => void,
): TxTracker {
  const answers: TxTracker = {
    open: () => {
      throw new Error("no route registers a transaction itself");
    },
    inFlight: () => false,
    whenSettled: () => {},
    latest: () => null,
    signed: (id) => ({ ...view, id, state: "sending" }),
    declined: (id) => ({ ...view, id, state: "declined", done: true }),
    wait: async (id, after) => ({ ...view, id, version: after + 1 }),
    stop: () => {},
    ...own,
  };
  return {
    ...answers,
    signed: (id, bytes, order) => {
      note("signed", order === undefined ? [id, bytes] : [id, bytes, order]);
      return answers.signed(id, bytes, order);
    },
    declined: (id) => {
      note("declined", [id]);
      return answers.declined(id);
    },
    wait: (id, after, signal) => {
      note("wait", [id, after, signal]);
      return answers.wait(id, after, signal);
    },
  };
}

/**
 * Builds the API's routes over a fake service and a fake tracker, with
 * the real body checkers, behind the app's handler.
 *
 * @param options - What a test sets: methods of its own, the
 *   deadlines, and the most a browser keeps of the past.
 * @returns The routes' surroundings, and what the test hears from them.
 */
export function apiWorld(options: ApiWorldOptions = {}): ApiWorld {
  const calls: Array<Call> = [];
  const lines: Array<string> = [];
  const views = sampleViews();
  const note = (name: string, args: ReadonlyArray<unknown>): void => {
    calls.push({ name, args });
  };
  const deps: RouteDeps = {
    info: sampleInfo(),
    service: fakeService(views, options.service ?? {}, note),
    tracker: fakeTracker(views.transaction, options.tracker ?? {}, note),
    updates: {
      check: async () => {
        note("updates", []);
        return options.updates?.check() ?? views.updates;
      },
    },
    bodies: apiBodies(),
    readDeadlineMs: options.readDeadlineMs ?? AMPLE_MS,
    historyDeadlineMs: options.historyDeadlineMs ?? AMPLE_MS,
    keptCharacters: options.keptCharacters ?? AMPLE_KEPT_CHARACTERS,
  };
  const handler = createPageHandler({
    listen: LISTEN,
    files: new Map(),
    read: async () => {
      throw new Error("no page file is served here");
    },
    routes: apiRoutes(deps),
    log: logInto(lines),
  });
  return { deps, handler, calls, lines, views };
}
