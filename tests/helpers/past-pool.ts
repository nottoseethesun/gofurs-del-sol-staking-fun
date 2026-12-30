/**
 * Test helper: a keeper of the pool's past
 * (`lib/staking/history.ts`) over a chain held in memory, for the
 * tests of the pool's past.
 *
 * The pool's past is the list of one made-up address on the chain. The
 * keeper is given the chain's reads of that list and of the chain's
 * tip, each noted as it is asked for. So a test reads what the keeper
 * asked, in which order, and what it logged. The newest slot the
 * network has made final is the chain's slot, which a test sets.
 *
 * @module
 */
import type {
  SignatureInfo,
  SignatureRange,
} from "../../lib/chain/chain-client.ts";
import {
  createPoolHistory,
  type PoolHistory,
} from "../../lib/staking/history.ts";
import { dummyAddress } from "./addresses.ts";
import { logInto } from "./base-log.ts";
import { fakeChain, type FakeChain } from "./fake-chain.ts";
import { fakeClock, type FakeClock } from "./fake-clock.ts";

/** How long after a failed read it is tried again: not the shipped time. */
export const RETRY_MS = 30_000;

/** How long a read stands: not the shipped time either. */
export const STANDS_MS = 90_000;

/** The most pages a keeper reads, unless a test says. The app's is another. */
const MAX_PAGES = 3;

/** A keeper of the pool's past over a chain held in memory. */
export interface PoolKeeper {
  /** The chain. */
  readonly chain: FakeChain;
  /** The clock the keeper reads. */
  readonly clock: FakeClock;
  /** Every line the keeper logged. */
  readonly logs: Array<string>;
  /** Those of them that tell of trouble. */
  readonly trouble: Array<string>;
  /** The range of each list the keeper asked for, in order. */
  readonly ranges: Array<SignatureRange>;
  /**
   * Each read the keeper asked of the chain, in order: `signatures`
   * for a list, and `tip` with how settled a tip it asked for.
   */
  readonly asked: Array<string>;
  /** The keeper. */
  readonly history: PoolHistory;
  /** Puts another past in the place of the pool's, newest first. */
  readonly put: (newestFirst: ReadonlyArray<SignatureInfo>) => void;
  /** Sets the newest slot the network has made final. */
  readonly makeFinal: (slot: bigint) => void;
}

/** What a keeper of the pool's past is made with. */
export interface KeeperOptions {
  /** The most pages the keeper reads; 3 when omitted. */
  readonly maxPages?: number;
  /**
   * The newest slot the network has made final; the chain's own slot,
   * 1,000, when omitted.
   */
  readonly finalSlot?: bigint;
  /**
   * The pool's first transaction, by signature; the last one listed
   * when omitted.
   */
  readonly first?: string;
}

/**
 * Makes a keeper of a pool's past.
 *
 * @param newestFirst - The pool's past, newest first.
 * @param options - The most pages, the newest final slot, and the
 *   pool's first transaction.
 * @returns The keeper, and what a test reads and changes.
 */
export function poolKeeper(
  newestFirst: ReadonlyArray<SignatureInfo>,
  options: KeeperOptions = {},
): PoolKeeper {
  const chain = fakeChain();
  const pool = dummyAddress(2);
  const clock = fakeClock();
  const logs: Array<string> = [];
  const trouble: Array<string> = [];
  const ranges: Array<SignatureRange> = [];
  const asked: Array<string> = [];
  const put = (past: ReadonlyArray<SignatureInfo>): void => {
    chain.signatures.set(pool, [...past]);
  };
  put(newestFirst);
  chain.state.slot = options.finalSlot ?? chain.state.slot;
  const history = createPoolHistory({
    chain: {
      signatures: (address, range, signal) => {
        asked.push("signatures");
        ranges.push(range);
        return chain.client.signatures(address, range, signal);
      },
      tip: (commitment, signal) => {
        asked.push(`tip ${commitment}`);
        return chain.client.tip(commitment, signal);
      },
    },
    stakePool: pool,
    firstTransaction:
      options.first ?? newestFirst.at(-1)?.signature ?? "the first",
    maxPages: options.maxPages ?? MAX_PAGES,
    cacheMs: STANDS_MS,
    retryMs: RETRY_MS,
    log: logInto(logs, trouble),
    now: clock.clock.now,
  });
  return {
    chain,
    clock,
    logs,
    trouble,
    ranges,
    asked,
    history,
    put,
    makeFinal: (slot) => {
      chain.state.slot = slot;
    },
  };
}
