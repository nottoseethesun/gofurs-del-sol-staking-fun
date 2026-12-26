/**
 * Test helper: the app's record of transactions
 * (`lib/chain/tx-tracker.ts`) on a chain held in memory and a clock
 * the test moves, with a wallet that signs while the test runs.
 *
 * Every setting differs from the shipped one in
 * `config/defaults/transactions.json`. The tracker is stopped when the
 * test ends, so no wait of the page's is left open.
 *
 * @module
 */
import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import {
  AccountRole,
  type Address,
  type Base64EncodedWireTransaction,
  type Instruction,
} from "@solana/kit";
import type { Built } from "../../lib/chain/build.ts";
import type { StatusRead } from "../../lib/chain/chain-client.ts";
import {
  createTxTracker,
  type TrackerSettings,
  type TxTracker,
  type TxView,
} from "../../lib/chain/tx-tracker.ts";
import type { TxKind, TxSummary } from "../../lib/staking/plan.ts";
import { dummyAddress } from "./addresses.ts";
import { logInto } from "./base-log.ts";
import {
  FOLLOW_SETTINGS,
  explained,
  followClock,
} from "./chain-follow-bench.ts";
import {
  signWire,
  signedBytes,
  testWallet,
  unsignedWire,
  type TestWallet,
} from "./chain-signing.ts";
import { fakeChain, type FakeChain } from "./fake-chain.ts";
import { fakeClock, settle } from "./fake-clock.ts";
import { fakeOrders, type FakeOrders } from "./fake-orders.ts";

/** How the bench's tracker runs: no figure is the shipped one. */
const TRACKER_SETTINGS: TrackerSettings = {
  ...FOLLOW_SETTINGS,
  waitMs: 60_000,
  remembered: 5,
};

/** The last block the bench's prepared transactions can land in. */
const LAST_VALID = 1_050n;

/** The network fee the bench's prepared transactions state. */
const FEE_LAMPORTS = 5_015n;

/** A tracker's surroundings. */
export interface TrackerBench {
  /** The tracker under test. */
  readonly tracker: TxTracker;
  /** The chain held in memory. */
  readonly chain: FakeChain;
  /** The orders in which the tracker asked its rpc endpoints. */
  readonly orders: FakeOrders;
  /** The wallet most tests prepare for: its key is made as the test runs. */
  readonly wallet: TestWallet;
  /** Every line logged, in order. */
  readonly lines: Array<string>;
  /** Those of them that tell of trouble. */
  readonly trouble: Array<string>;
  /**
   * Lets the followers run as far as their next wait, then moves the
   * clock, running each wait as it comes due.
   */
  readonly advance: (ms: number) => Promise<void>;
  /** Registers a transaction prepared for a wallet: the bench's own when omitted. */
  readonly open: (wallet?: TestWallet, kind?: TxKind) => TxView;
  /** The bytes the wallet hands back after signing a transaction as prepared. */
  readonly sign: (view: TxView, wallet?: TestWallet) => Promise<Uint8Array>;
  /** Prepares a transaction, signs it as prepared, and hands the bytes in. */
  readonly send: (wallet?: TestWallet) => Promise<TxView>;
  /** Says what the chain knows of a signed transaction. */
  readonly chainSays: (
    view: TxView,
    confirmationStatus: "processed" | "confirmed" | "finalized",
    err?: unknown,
  ) => void;
}

/** What a test sets of a bench. */
export interface TrackerBenchOptions {
  /** Settings to use in place of the bench's own. */
  readonly settings?: Partial<TrackerSettings>;
  /**
   * `true` to leave the clock and the naming of transactions to the
   * tracker's own: the computer's clock, and random names.
   */
  readonly ownClock?: boolean;
}

/**
 * The instructions the bench's transactions are planned with.
 *
 * @param wallet - The wallet they are planned for.
 * @returns Two calls of two programs.
 */
export function plannedFor(wallet: Address): ReadonlyArray<Instruction> {
  return [
    {
      programAddress: dummyAddress(21),
      accounts: [
        { address: wallet, role: AccountRole.WRITABLE_SIGNER },
        { address: dummyAddress(22), role: AccountRole.WRITABLE },
      ],
      data: Uint8Array.of(1, 2, 3),
    },
    {
      programAddress: dummyAddress(24),
      accounts: [{ address: dummyAddress(25), role: AccountRole.WRITABLE }],
      data: Uint8Array.of(9),
    },
  ];
}

/**
 * What a transaction does, for the page.
 *
 * @param kind - What it does.
 * @returns The summary of a stake, a claim or an unstake of 25 tokens.
 */
export function summaryOf(kind: TxKind = "stake"): TxSummary {
  return {
    kind,
    nonce: 3,
    tokens: { symbol: "TEST", decimals: 6, amount: "25000000" },
    stakeTokens: null,
    rewards: [],
    lockupSeconds: kind === "claim" ? null : 7_776_000,
    unwraps: false,
  };
}

/**
 * A transaction ready for a wallet to sign, as the build hands one
 * over.
 *
 * @param wallet - The wallet that pays.
 * @returns The transaction, on the fake chain's own blockhash.
 */
export function builtFor(wallet: Address): Built {
  const instructions = plannedFor(wallet);
  return {
    wire: unsignedWire(wallet, instructions),
    lifetime: {
      blockhash: dummyAddress(9),
      lastValidBlockHeight: LAST_VALID,
    },
    instructions,
    feeLamports: FEE_LAMPORTS,
  };
}

/**
 * The bytes a wallet hands back after putting a blockhash of its own
 * into a prepared transaction, and signing that.
 *
 * @param wallet - The wallet.
 * @param blockhash - The blockhash it put in.
 * @returns The signed bytes, with every planned instruction unchanged.
 */
export function signedAnew(
  wallet: TestWallet,
  blockhash: string,
): Promise<Uint8Array> {
  return signedBytes(wallet, plannedFor(wallet.address), { blockhash });
}

/**
 * Sets a tracker up on a chain held in memory.
 *
 * @param t - The test, at whose end the tracker is stopped.
 * @param options - Any setting of the test's own.
 * @returns The tracker, the chain, a wallet, and the clock.
 */
export async function trackerBench(
  t: TestContext,
  options: TrackerBenchOptions = {},
): Promise<TrackerBench> {
  const chain = fakeChain();
  const orders = fakeOrders(chain.client);
  const { clock, advance: move } = fakeClock();
  const wallet = await testWallet();
  const lines: Array<string> = [];
  const trouble: Array<string> = [];
  let opened = 0;
  const tracker = createTxTracker({
    orders: orders.orders,
    settings: { ...TRACKER_SETTINGS, ...options.settings },
    explain: explained,
    describe: ({ kind }, by) => `${kind} for ${by}`,
    log: logInto(lines, trouble),
    ...(options.ownClock === true
      ? {}
      : {
          clock: followClock(clock),
          newId: () => {
            opened += 1;
            return `tx-${opened}`;
          },
        }),
  });
  t.after(() => {
    tracker.stop();
  });
  const open = (by: TestWallet = wallet, kind: TxKind = "stake"): TxView =>
    tracker.open(by.address, summaryOf(kind), builtFor(by.address));
  const sign = (view: TxView, by: TestWallet = wallet): Promise<Uint8Array> => {
    assert.ok(view.unsigned !== null, "the transaction is not to be signed");
    return signWire(by, view.unsigned as Base64EncodedWireTransaction);
  };
  return {
    tracker,
    chain,
    orders,
    wallet,
    lines,
    trouble,
    advance: async (ms) => {
      await settle();
      await move(ms);
    },
    open,
    sign,
    send: async (by = wallet) => {
      const view = open(by);
      return tracker.signed(view.id, await sign(view, by));
    },
    chainSays: (view, confirmationStatus, err = null) => {
      assert.ok(view.signature !== null, "the transaction is not signed");
      const status: StatusRead["status"] = {
        slot: 990n,
        err,
        confirmationStatus,
      };
      chain.statuses.set(view.signature, status);
    },
  };
}
