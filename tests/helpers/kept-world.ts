/**
 * Test helper: the hand-worked wallet's world (`service-wallet.ts`)
 * with the past of the wallet and of the pool on its chain, and the
 * staking service over it as the app's entry point builds it, for the
 * tests of the kept past (`lib/staking/service.ts`).
 *
 * The chain's past, oldest first. Each transaction named the receipt
 * of its stake number, and the pool:
 *
 * | slot | when, at 08:00 UTC | what                                       |
 * | ---- | ------------------ | ------------------------------------------ |
 * | 100  | 2026-03-21         | Number 1 is made: 4 GOFURS for 60 days     |
 * | 200  | 2026-06-29         | Number 1 is unstaked, and paid 0.1 SOL     |
 * | 300  | 2026-10-07         | Number 0 is made: 10 GOFURS for 1,095 days |
 * | 400  | 2026-11-06         | Number 0 claims 0.5 GOFURS and 0.25 SOL    |
 *
 * Number 0 is open still, and number 2 was never used. The chain held
 * in memory tells of slot 1,000 as its newest final one
 * (`fake-chain.ts`), so all four transactions are final. A test sets
 * `state.slot` to change that.
 *
 * A kept past is checked before it is used, so each signature is a
 * made-up one that fits the check (`kept-samples.ts`).
 *
 * @module
 */
import type { Address } from "@solana/kit";
import type { ChainClient } from "../../lib/chain/chain-client.ts";
import type {
  PastCall,
  PastTransaction,
} from "../../lib/chain/past-transaction.ts";
import { createPoolHistory } from "../../lib/staking/history.ts";
import type { StakingService } from "../../lib/staking/service.ts";
import { logInto } from "./base-log.ts";
import { dummySignature } from "./chain-signing.ts";
import { fakeClock, type FakeClock } from "./fake-clock.ts";
import { serviceHarness, serviceSettings } from "./service-fakes.ts";
import {
  claimCall,
  depositCall,
  pastOf,
  putPast,
  transferFrom,
  withdrawCall,
  type PastAbout,
} from "./service-past.ts";
import { receiptOf, walletWorld, type WalletWorld } from "./service-wallet.ts";
import { DAY, GOFURS, WORLD_TIME, type ServiceWorld } from "./service-world.ts";

/** The signature of each transaction of the world's past. */
export interface PastSignatures {
  /** The transaction that made the stake of number 1. */
  readonly madeEarlier: string;
  /** The transaction that unstaked it. */
  readonly endedEarlier: string;
  /** The transaction that made the open stake, of number 0. */
  readonly madeOpen: string;
  /** The transaction that claimed the open stake's rewards. */
  readonly claimed: string;
  /** The claim a test may land later ({@link KeptWorld.claimAgain}). */
  readonly claimedAgain: string;
}

/** The hand-worked wallet's world, with its past on the chain. */
export interface KeptWorld {
  /** The hand-worked wallet's world. */
  readonly made: WalletWorld;
  /** The receipt address of the wallet's stake numbers 0, 1 and 2. */
  readonly receipts: readonly [Address, Address, Address];
  /** The signature of each transaction. */
  readonly signed: PastSignatures;
  /**
   * Lands one more claim of the open stake, which pays it 0.1 GOFURS,
   * on 2027-01-05 at 08:00 UTC. It names the stake's receipt and the
   * pool, as the others do.
   *
   * @param slot - The slot it lands in.
   */
  readonly claimAgain: (slot: bigint) => void;
}

/** One list of an address's past the code under test asked for. */
export interface ListAsked {
  /** The address. */
  readonly address: Address;
  /** The transaction the list was to stop at; `null` for the whole list. */
  readonly until: string | null;
}

/** A chain client that notes which lists and transactions were read. */
export interface Heard {
  /** The client the code under test is given. */
  readonly chain: ChainClient;
  /** Each list asked for, in order. */
  readonly lists: Array<ListAsked>;
  /** The signature of each transaction read, in order. */
  readonly transactions: Array<string>;
}

/** The staking service over a world, with the app's own pool history. */
export interface KeptService {
  /** The service under test. */
  readonly service: StakingService;
  /** The clock the service and the pool's history read. */
  readonly clock: FakeClock;
  /** Which lists and transactions the service read. */
  readonly heard: Heard;
  /** Every line the service logged, in order. */
  readonly logs: Array<string>;
  /** Those of them that tell of trouble. */
  readonly trouble: Array<string>;
  /** Every line the keeper of the pool's past logged, in order. */
  readonly poolLogs: Array<string>;
  /** Tells the service that a transaction of a wallet has settled. */
  readonly settle: (wallet: string) => void;
}

/** What a service over a world is made with, in place of its own. */
export interface KeptServiceOptions {
  /** The clock; a new one when omitted. */
  readonly clock?: FakeClock;
  /** The network's genesis hash; the chain's own when omitted. */
  readonly genesisHash?: string;
  /**
   * The most characters a browser keeps of the past; the harness's own
   * number when omitted.
   */
  readonly characters?: number;
}

/**
 * A transaction that landed in a slot of a test's own choosing.
 *
 * @param signature - Its signature.
 * @param slot - The slot it landed in.
 * @param at - When its block was made: seconds since 1970.
 * @param calls - Its calls, in order.
 * @returns The transaction.
 */
function landed(
  signature: string,
  slot: bigint,
  at: bigint,
  calls: ReadonlyArray<PastCall>,
): PastTransaction {
  return { ...pastOf(signature, at, calls), slot };
}

/**
 * Builds the hand-worked wallet's world, with the past of the table on
 * its chain.
 *
 * @returns The world, the receipts and the signatures.
 */
export async function keptWorld(): Promise<KeptWorld> {
  const made = await walletWorld();
  const { world, wallet } = made;
  const earlier = await receiptOf(world, wallet, 1);
  const unused = await receiptOf(world, wallet, 2);
  const about = (receipt: Address): PastAbout => ({
    program: world.pool.program,
    stakePool: world.pool.stakePool,
    wallet,
    receipt,
  });
  const signed: PastSignatures = {
    madeEarlier: dummySignature(101),
    endedEarlier: dummySignature(102),
    madeOpen: dummySignature(103),
    claimed: dummySignature(104),
    claimedAgain: dummySignature(105),
  };
  const madeEarlier = landed(
    signed.madeEarlier,
    100n,
    WORLD_TIME - 300n * DAY,
    [
      depositCall(about(earlier), {
        nonce: 1,
        amount: 4n * GOFURS,
        lockupSeconds: 60n * DAY,
      }),
    ],
  );
  const endedEarlier = landed(
    signed.endedEarlier,
    200n,
    WORLD_TIME - 200n * DAY,
    [
      withdrawCall(about(earlier), [
        transferFrom(world.vault, 4n * GOFURS),
        transferFrom(world.solRewards.vault, 100_000_000n),
      ]),
    ],
  );
  const madeOpen = landed(signed.madeOpen, 300n, made.stakedAt, [
    depositCall(about(made.receipt), {
      nonce: 0,
      amount: 10n * GOFURS,
      lockupSeconds: 1_095n * DAY,
    }),
  ]);
  const claimed = landed(signed.claimed, 400n, made.stakedAt + 30n * DAY, [
    claimCall(about(made.receipt), [
      transferFrom(world.tokenRewards.vault, 500_000n),
      transferFrom(world.solRewards.vault, 250_000_000n),
    ]),
  ]);
  /*- Each list is newest first. */
  const ofOpen = [claimed, madeOpen];
  const ofPool = [claimed, madeOpen, endedEarlier, madeEarlier];
  putPast(world.chain, made.receipt, ofOpen);
  putPast(world.chain, earlier, [endedEarlier, madeEarlier]);
  putPast(world.chain, world.pool.stakePool, ofPool);
  return {
    made,
    receipts: [made.receipt, earlier, unused],
    signed,
    claimAgain: (slot) => {
      const again = landed(signed.claimedAgain, slot, WORLD_TIME - 10n * DAY, [
        claimCall(about(made.receipt), [
          transferFrom(world.tokenRewards.vault, 100_000n),
        ]),
      ]);
      putPast(world.chain, made.receipt, [again, ...ofOpen]);
      putPast(world.chain, world.pool.stakePool, [again, ...ofPool]);
    },
  };
}

/**
 * Wraps a world's chain client, noting each list and each transaction
 * the code under test reads.
 *
 * @param world - The world.
 * @returns The client, and what it noted.
 */
function hearing(world: ServiceWorld): Heard {
  const { client } = world.chain;
  const lists: Array<ListAsked> = [];
  const transactions: Array<string> = [];
  return {
    lists,
    transactions,
    chain: {
      ...client,
      signatures: (address, range, signal) => {
        lists.push({ address, until: range.until });
        return client.signatures(address, range, signal);
      },
      transaction: (signature, signal) => {
        transactions.push(signature);
        return client.transaction(signature, signal);
      },
    },
  };
}

/**
 * Builds the staking service over a world as the app's entry point
 * does: with the app's own keeper of the pool's past, which reads the
 * pool's list from the world's chain. Each call builds a service that
 * holds nothing, as the app does when it starts.
 *
 * @param world - The world the service reads.
 * @param options - What to use in place of the builder's own.
 * @returns The service, and what a test reads.
 */
export function keptService(
  world: ServiceWorld,
  options: KeptServiceOptions = {},
): KeptService {
  const clock = options.clock ?? fakeClock();
  const heard = hearing(world);
  const poolLogs: Array<string> = [];
  const history = createPoolHistory({
    chain: heard.chain,
    stakePool: world.pool.stakePool,
    firstTransaction: dummySignature(101),
    maxPages: 3,
    cacheMs: 120_000,
    retryMs: 5_000,
    log: logInto(poolLogs),
    now: clock.clock.now,
  });
  const settings = serviceSettings(world);
  const { history: limits } = settings;
  const { service, logs, trouble, tracker } = serviceHarness(world, {
    chain: heard.chain,
    clock,
    poolHistoryOf: () => history,
    settings: {
      ...settings,
      genesisHash: options.genesisHash ?? settings.genesisHash,
      history: {
        ...limits,
        browser: {
          characters: options.characters ?? limits.browser.characters,
        },
      },
    },
  });
  return {
    service,
    clock,
    heard,
    logs,
    trouble,
    poolLogs,
    settle: tracker.settle,
  };
}
