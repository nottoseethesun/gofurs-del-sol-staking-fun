/**
 * Test helper: the page's handling of its transaction, on no page, for
 * the tests of `app/staking/ui/tx-flow.ts`.
 *
 * The handling is the page's own (`createTxFlow`). What it reaches is
 * made up, and moves only when the test moves it:
 *
 * - **The app.** Each request waits until the test answers it, by its
 *   method and path, or leaves it with no answer at all. So a test can
 *   have two answers cross.
 * - **The wallet.** Asked to sign, it opens a window, in which the test
 *   approves or refuses.
 * - **The clock**, for the page's own waits.
 *
 * The transaction is a made-up stake of a made-up wallet. Its bytes are
 * three numbers, unsigned and signed.
 *
 * @module
 */
import assert from "node:assert/strict";
import type { NoticeKind } from "../../app/staking/ui/notices.ts";
import { createTxFlow, type TxFlow } from "../../app/staking/ui/tx-flow.ts";
import type { TxLocal } from "../../app/staking/ui/tx-panel.ts";
import { base64Of } from "../../lib/base64.ts";
import type { TxView } from "../../lib/chain/tx-tracker.ts";
import {
  API_PATHS,
  type OwnBody,
  type StakeBody,
} from "../../lib/staking/api-paths.ts";
import type { TxSummary } from "../../lib/staking/plan.ts";
import { dummyAddress } from "./addresses.ts";
import { fakeClock, settleAll } from "./fake-clock.ts";
import {
  pageAnswer,
  pageServed,
  type PageRequest,
  type PageServer,
} from "./page-requests.ts";
import { pageTx } from "./page-views.ts";
import { whileWindow } from "./ui-navigator.ts";

/** The wallet connected as a test begins. */
export const FLOW_WALLET = dummyAddress(30);

/** The transaction's bytes before the wallet signs. */
export const UNSIGNED = Uint8Array.of(1, 2, 3);

/** The transaction's bytes once the wallet has signed. */
export const SIGNED = Uint8Array.of(7, 8, 9);

/** A year, in seconds. */
const YEAR = 365 * 86_400;

/** What the page asks the app for: a stake of 1,000 GOFURS for a year. */
export const STAKE_BODY: StakeBody = {
  wallet: FLOW_WALLET,
  amount: "1000000000",
  lockupSeconds: YEAR,
  nonce: 0,
};

/** The same stake, as the app plans it. */
const STAKE: TxSummary = {
  kind: "stake",
  nonce: 0,
  tokens: { symbol: "GOFURS", decimals: 6, amount: "1000000000" },
  stakeTokens: { symbol: "sGOFURS", decimals: 6, amount: "1300000000" },
  rewards: [],
  lockupSeconds: YEAR,
  unwraps: false,
};

/** A notice the page shows. */
export interface ShownNotice {
  readonly kind: NoticeKind;
  readonly message: string;
}

/** The wallet's window, open to sign one transaction. */
export interface WalletWindow {
  /** The account it is to sign for. */
  readonly wallet: string;
  /** The bytes it is to sign. */
  readonly bytes: Uint8Array;
  /** The person approves: the wallet gives the signed bytes. */
  readonly approve: () => Promise<void>;
  /** The wallet does not sign, and says why. */
  readonly refuse: (error: unknown) => Promise<void>;
}

/** The page's handling of its transaction, and what a test moves. */
export interface FlowBench {
  /** The handling. */
  readonly flow: TxFlow;
  /** Connects another wallet, or none, as the header's menu would. */
  readonly connect: (wallet: string | null) => void;
  /** Sets the order of the rpc endpoints, as the Settings menu would. */
  readonly rank: (order: ReadonlyArray<string>) => void;
  /** What the handling told the rest of the page, in order. */
  readonly told: ReadonlyArray<string>;
  /** What the card "Your Transaction" was last given to draw. */
  readonly card: () => {
    readonly view: TxView | null;
    readonly local: TxLocal;
  };
  /** The notice shown under a key; `null` when there is none. */
  readonly notice: (key: string) => ShownNotice | null;
  /** Each window the wallet opened, in order. */
  readonly windows: ReadonlyArray<WalletWindow>;
  /** Every request of the page, in order. */
  readonly sent: ReadonlyArray<PageRequest>;
  /** The requests that wait for an answer, by method and path. */
  readonly waiting: () => ReadonlyArray<string>;
  /** Answers the request that has waited longest at a path. */
  readonly answer: (
    line: string,
    body: unknown,
    status?: number,
  ) => Promise<void>;
  /** Fails that request, as one to an app that does not run. */
  readonly unreachable: (line: string) => Promise<void>;
  /** Lets time pass. */
  readonly pass: (ms: number) => Promise<void>;
}

/** A request that waits for the test. */
interface Held {
  readonly line: string;
  readonly resolve: (response: Response) => void;
  readonly reject: (reason: unknown) => void;
}

/**
 * Makes up the transaction, as the app gives it.
 *
 * @param changes - The fields a test sets itself.
 * @returns The stake, prepared and not yet signed.
 */
export function flowTx(changes: Partial<TxView> = {}): TxView {
  return pageTx(STAKE, {
    wallet: FLOW_WALLET,
    unsigned: base64Of(UNSIGNED),
    ...changes,
  });
}

/**
 * The transaction once the app has its signed bytes.
 *
 * @param changes - The fields a test sets itself.
 * @returns The stake, on its way to the network.
 */
export function flowSending(changes: Partial<TxView> = {}): TxView {
  return flowTx({
    state: "sending",
    version: 2,
    unsigned: null,
    signature: "made-up-signature",
    status: "On its way to the network.",
    ...changes,
  });
}

/**
 * An app that answers each request when the test says so.
 *
 * @returns The app, the requests that wait, and the way to one of them.
 */
function heldApp(): {
  readonly server: PageServer;
  readonly waiting: ReadonlyArray<Held>;
  readonly take: (line: string) => Held;
} {
  const waiting: Array<Held> = [];
  const drop = (held: Held): void => {
    const index = waiting.indexOf(held);
    if (index !== -1) {
      waiting.splice(index, 1);
    }
  };
  return {
    waiting,
    server: ({ line, signal }) =>
      new Promise<Response>((resolve, reject) => {
        const held: Held = { line, resolve, reject };
        waiting.push(held);
        signal?.addEventListener("abort", () => {
          drop(held);
          reject(signal.reason);
        });
      }),
    take: (line) => {
      const held = waiting.find((one) => one.line === line);
      const lines = waiting.map((one) => one.line).join(", ");
      assert.ok(held, `nothing waits at ${line}; what waits: ${lines}`);
      drop(held);
      return held;
    },
  };
}

/**
 * Builds the page's handling of its transaction, and runs a test's work
 * on it.
 *
 * @param work - The work. The browser's timers, and the app's answers,
 *   are made up until it is over.
 */
export async function flowBench(
  work: (bench: FlowBench) => Promise<void>,
): Promise<void> {
  const time = fakeClock();
  const app = heldApp();
  const told: Array<string> = [];
  const shown = new Map<string, ShownNotice>();
  const windows: Array<WalletWindow> = [];
  let connected: string | null = FLOW_WALLET;
  let ranked: OwnBody = {};
  let card: ReturnType<FlowBench["card"]> | null = null;

  const flow = createTxFlow({
    settings: { orderAlong: () => ranked },
    notices: {
      show: (kind, message, key = "") => {
        shown.set(key, { kind, message });
      },
      clear: (key) => {
        shown.delete(key);
      },
      announce: () => undefined,
    },
    wallets: {
      address: () => connected,
      sign: (wallet, bytes) =>
        new Promise((resolve, reject) => {
          told.push("the wallet is asked");
          windows.push({
            wallet,
            bytes,
            approve: async () => {
              resolve(SIGNED);
              await settleAll();
            },
            refuse: async (error) => {
              reject(error);
              await settleAll();
            },
          });
        }),
    },
    draw: (view, local) => {
      card = { view, local };
      told.push(
        `drawn: ${view === null ? "none" : `${view.id} ${view.state}`}`,
      );
    },
    preparing: (on) => {
      told.push(on ? "preparing" : "not preparing");
    },
    refused: (why) => {
      told.push(`none was prepared: ${why}`);
    },
    focus: () => {
      told.push("focus on the card");
    },
    refresh: () => {
      told.push("the overview is asked again");
    },
    settled: (view, own) => {
      const whose = own ? "" : ", of another page";
      told.push(`settled: ${view.id} ${view.state}${whose}`);
    },
    heldChanged: () => undefined,
  });

  await whileWindow(
    { setTimeout: time.clock.setTimer, clearTimeout: time.clock.clearTimer },
    () =>
      pageServed(app.server, async (sent) => {
        await work({
          flow,
          connect: (wallet) => {
            connected = wallet;
            flow.walletChanged();
          },
          rank: (rpcOrder) => {
            ranked = { own: { rpcOrder } };
          },
          told,
          card: () => {
            assert.ok(card, "the card was never drawn");
            return card;
          },
          notice: (key) => shown.get(key) ?? null,
          windows,
          sent,
          waiting: () => app.waiting.map(({ line }) => line),
          answer: async (line, body, status = 200) => {
            app.take(line).resolve(pageAnswer(body, status));
            await settleAll();
          },
          unreachable: async (line) => {
            app.take(line).reject(new TypeError("fetch failed"));
            await settleAll();
          },
          pass: async (ms) => {
            await time.advance(ms);
            await settleAll();
          },
        });
        /*- The work is over: the page lets its transaction go, so that
            no wait of its is left when the made-up app goes. */
        flow.walletChanged();
        await settleAll();
      }),
  );
}

/**
 * Has the page prepare the stake, and the app answer it.
 *
 * @param bench - The page's handling.
 * @param view - The app's answer.
 */
export async function preparesStake(
  bench: FlowBench,
  view: TxView = flowTx(),
): Promise<void> {
  void bench.flow.prepare(API_PATHS.stake, STAKE_BODY);
  await bench.answer("POST /api/stake", view);
}

/**
 * Finds a window the wallet opened.
 *
 * @param bench - The page's handling.
 * @param n - Which one, from 0; the first when left out.
 * @returns The window.
 */
export function walletWindow(bench: FlowBench, n = 0): WalletWindow {
  const window = bench.windows[n];
  assert.ok(window, `the wallet opened ${bench.windows.length} windows`);
  return window;
}
