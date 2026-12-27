/**
 * Test helper: what a follower of a signed transaction runs on
 * (`lib/chain/follow.ts`). The chain is one held in memory, and the
 * clock one the test moves. The bench records every piece of news, the
 * outcome, and each line logged.
 *
 * Every setting differs from the shipped one in
 * `config/defaults/transactions.json`. So code with a shipped figure
 * typed in fails here.
 *
 * @module
 */
import type { Base64EncodedWireTransaction } from "@solana/kit";
import type { ChainClient } from "../../lib/chain/chain-client.ts";
import type {
  FollowClock,
  FollowDeps,
  FollowSettings,
  Followed,
  Outcome,
  Progress,
} from "../../lib/chain/follow.ts";
import type { QueueClock } from "../../lib/rpc/lanes.ts";
import type { ChainFailure } from "../../lib/staking/program-errors.ts";
import { dummyAddress } from "./addresses.ts";
import { logInto } from "./base-log.ts";
import { dummySignature } from "./chain-signing.ts";
import { fakeChain, type FakeChain } from "./fake-chain.ts";
import { fakeClock, settle } from "./fake-clock.ts";

/** How the bench follows a transaction: no figure is the shipped one. */
export const FOLLOW_SETTINGS: FollowSettings = {
  resendMs: 300,
  statusMs: 100,
  answerMs: 2_000,
  settleChecks: 3,
  validBlocks: 120,
  finalityMs: 1_000,
};

/** A follower's surroundings, and what it told them. */
export interface FollowBench {
  /** The chain held in memory. */
  readonly chain: FakeChain;
  /**
   * Lets the follower run as far as its next wait, then moves the
   * clock, running each wait as it comes due.
   */
  readonly advance: (ms: number) => Promise<void>;
  /**
   * How many waits there are now: the time a call to the network has
   * counts as one, for as long as the call goes unanswered.
   */
  readonly waits: () => number;
  /** Every piece of news, in order. */
  readonly news: Array<Progress>;
  /** Every outcome the follower gave: one at most, by its rule. */
  readonly outcomes: Array<Outcome>;
  /**
   * When the block was reported final, each time it was: how long the
   * clock had run since the bench was made, in milliseconds.
   */
  readonly finalAt: Array<number>;
  /** Every line logged, in order. */
  readonly lines: Array<string>;
  /** Stops the follower, as the app's shutdown does. */
  readonly stop: AbortController;
  /** What the follower is given. */
  readonly deps: FollowDeps;
}

/** What a test sets of a bench. */
export interface FollowBenchOptions {
  /** Settings to use in place of the bench's own. */
  readonly settings?: Partial<FollowSettings>;
  /** Puts a client of the test's own in place of the fake chain's. */
  readonly client?: (client: ChainClient) => FollowDeps["chain"];
  /** Explains a failure in place of {@link explained}. */
  readonly explain?: FollowDeps["explain"];
}

/**
 * The clock a follower reads, on a clock a test moves. A wait ends
 * early, without an error, when the signal aborts.
 *
 * @param clock - The clock the test moves.
 * @returns The follower's clock.
 */
export function followClock(clock: QueueClock): FollowClock {
  return {
    now: clock.now,
    sleep: (ms, signal) =>
      new Promise<void>((resolve) => {
        if (signal.aborted) {
          resolve();
          return;
        }
        const done = (): void => {
          clock.clearTimer(timer);
          signal.removeEventListener("abort", done);
          resolve();
        };
        const timer = clock.setTimer(done, ms);
        signal.addEventListener("abort", done);
      }),
  };
}

/**
 * Explains a failure by naming each thing the explainer was given. So
 * a test reads from the sentence what the follower passed.
 *
 * @param failure - The failure.
 * @param program - The failed instruction's program, when known.
 * @returns The sentence.
 */
export function explained(
  failure: ChainFailure,
  program: string | null,
): string {
  const code = failure.code === null ? "" : ` ${failure.code}`;
  const where =
    failure.instruction === null
      ? "the whole transaction"
      : `instruction ${failure.instruction}`;
  return `${failure.kind}${code} in ${where} of ${program ?? "no program"}.`;
}

/**
 * A signed transaction to follow. Its bytes are never read by the fake
 * chain, and its signature is a made-up one.
 *
 * @param lastValidBlockHeight - The last block it can land in; `null`
 *   when the wallet put in a blockhash of its own.
 * @returns The transaction, whose instructions call three programs.
 */
export function followed(
  lastValidBlockHeight: bigint | null = 1_050n,
): Followed {
  return {
    signed: {
      wire: "AQID" as Base64EncodedWireTransaction,
      signature: dummySignature(4),
      blockhash: dummyAddress(9),
      programs: [dummyAddress(21), dummyAddress(22), dummyAddress(23)],
    },
    lastValidBlockHeight,
  };
}

/**
 * Sets a follower up on a chain held in memory and a clock the test
 * moves.
 *
 * @param options - Any setting, client or explainer of the test's own.
 * @returns The chain, the clock, and what the follower told them.
 */
export function followBench(options: FollowBenchOptions = {}): FollowBench {
  const chain = fakeChain();
  const { clock, advance: move, pendingTimers } = fakeClock();
  const start = clock.now();
  /*- A follower just started has not reached its first wait yet. Were
      the clock moved before it does, that wait would start late. */
  const advance = async (ms: number): Promise<void> => {
    await settle();
    await move(ms);
  };
  const news: Array<Progress> = [];
  const outcomes: Array<Outcome> = [];
  const finalAt: Array<number> = [];
  const lines: Array<string> = [];
  const stop = new AbortController();
  const elapsed = (): number => clock.now() - start;
  const deps: FollowDeps = {
    chain: options.client?.(chain.client) ?? chain.client,
    settings: { ...FOLLOW_SETTINGS, ...options.settings },
    explain: options.explain ?? explained,
    log: logInto(lines),
    clock: followClock(clock),
    stop: stop.signal,
    progress: (step) => news.push(step),
    settle: (outcome) => outcomes.push(outcome),
    finalized: () => finalAt.push(elapsed()),
  };
  return {
    chain,
    advance,
    waits: pendingTimers,
    news,
    outcomes,
    finalAt,
    lines,
    stop,
    deps,
  };
}
