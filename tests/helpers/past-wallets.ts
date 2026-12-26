/**
 * Test helper: a keeper of the wallets' pasts
 * (`lib/staking/wallet-pasts.ts`) over a chain held in memory, for the
 * tests of the wallets' pasts.
 *
 * The pool is the model one (`staking-model.ts`), and each transaction
 * is in a slot the test states (`past-bench.ts`, `past-slots.ts`). The
 * keeper notes in a log, and reads a clock that a test sets.
 *
 * @module
 */
import type { Address } from "@solana/kit";
import type {
  PastTransaction,
  PastTransfer,
} from "../../lib/chain/past-transaction.ts";
import type { PoolSnapshot } from "../../lib/staking/pool-reader.ts";
import {
  createWalletPasts,
  type PastRead,
  type WalletPasts,
} from "../../lib/staking/wallet-pasts.ts";
import { logInto } from "./base-log.ts";
import { fakeClock, type FakeClock } from "./fake-clock.ts";
import { pastBench, type PastBench } from "./past-bench.ts";
import { stakeIn } from "./past-slots.ts";
import { transferFrom, type PastAbout } from "./service-past.ts";
import { model, modelSnapshot } from "./staking-model.ts";

/** The model pool's accounts, and its one wallet. */
export const AT = model();

/** The program, the pool, and the wallet whose past is read. */
export const OWNER = {
  program: AT.program,
  stakePool: AT.stakePool,
  wallet: AT.wallet,
};

/** The model pool's reward vaults, in the pool's order. */
export const VAULTS = [AT.tokenRewards, AT.solRewards];

/** How long a wallet's past is kept, in ms: not the shipped time. */
export const CACHE_MS = 60_000;

/** A keeper of the wallets' pasts over a chain held in memory. */
export interface Keeper {
  /** The chain, and the noted reads of it. */
  readonly bench: PastBench;
  /** The clock the keeper reads. */
  readonly clock: FakeClock;
  /** The keeper. */
  readonly pasts: WalletPasts;
  /**
   * Reads a wallet's past, with the pool as {@link Keeper.pool} has it.
   *
   * @param wallet - The wallet.
   * @param fresh - `true` for a read made after this ask.
   */
  readonly read: (wallet: Address, fresh: boolean) => Promise<PastRead>;
  /** The pool as a read finds it: a test may put another in its place. */
  readonly pool: { snapshot: PoolSnapshot };
  /** Every line it logged, in order. */
  readonly logs: Array<string>;
}

/**
 * Makes a keeper of the wallets' pasts. It holds two wallets' pasts at
 * most, and its look for stakes ends after one number never used:
 * neither is the shipped value.
 *
 * @returns The keeper, and what a test reads and changes.
 */
export function keeper(): Keeper {
  const bench = pastBench(OWNER);
  const clock = fakeClock();
  const pool = { snapshot: modelSnapshot() };
  const logs: Array<string> = [];
  const pasts = createWalletPasts({
    chain: bench.client,
    slots: 6,
    walletsKept: 2,
    history: {
      maxPages: 3,
      emptyRun: 1,
      cacheMs: CACHE_MS,
      transactionsKept: 50,
    },
    log: logInto(logs),
    now: clock.clock.now,
  });
  const read: Keeper["read"] = async (wallet, fresh) =>
    pasts.read(wallet, fresh, async () => pool.snapshot);
  return { bench, clock, pasts, read, pool, logs };
}

/**
 * What a call paid out of the model pool's second reward vault.
 *
 * @param amount - How much, in the token's smallest unit.
 * @returns The one transfer.
 */
export function sol(amount: bigint): ReadonlyArray<PastTransfer> {
  return [transferFrom(AT.solRewards, amount)];
}

/**
 * The past of a stake number that holds one stake, made in slot 100.
 *
 * @param signature - The signature of the transaction that made it.
 * @returns The number's transactions, given its accounts.
 */
export function oneStake(
  signature: string,
): (about: PastAbout) => Array<PastTransaction> {
  return (about) => [stakeIn(100n, signature, about, 0)];
}

/**
 * Puts on the chain a stake number 0 that holds one stake, made in
 * slot 100, with slot 500 the newest final one.
 *
 * @param bench - The chain.
 * @param signature - The signature of the transaction that made it.
 * @param wallet - The wallet, when it is not the model's.
 * @returns The number's accounts.
 */
export async function staked(
  bench: PastBench,
  signature = "made",
  wallet?: Address,
): Promise<PastAbout> {
  bench.makeFinal(500n);
  return bench.tell(0, oneStake(signature), wallet);
}
