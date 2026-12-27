/**
 * Follows one signed transaction until the chain says what became of
 * it: landed, failed or expired. `tx-tracker.ts` starts one follower
 * for each signed transaction, and never a second.
 *
 * The follower's rules, which `spec/transaction.pml` checks in every
 * order of events:
 *
 * - **Check, then send.** The signed transaction is first run without
 *   being sent. A transaction that would fail is never sent, so it is
 *   reported as failed at once, at no cost. When the network cannot be
 *   reached for the check, the follower asks a few times, and then says
 *   that nothing was sent.
 * - **Send, and send again.** The same signed bytes are sent until the
 *   chain has them. The network may drop a transaction, and sending
 *   the same bytes twice can never make it land twice.
 * - **Only the chain settles it.** A transaction is called landed or
 *   failed only once a block that holds it is confirmed. It is called
 *   expired only once the chain can no longer take it: a final block
 *   is past the last block its blockhash is good for, and reads made
 *   at or after that block still find no trace of it. A read that
 *   fails, or a clock running out, settles nothing. While the network
 *   cannot be reached, the transaction stays open, and the follower
 *   keeps trying.
 *
 * The Rpc Decider never gives a call up by itself: while no endpoint
 * answers, it holds the call, and asks again. So the follower gives each
 * of its calls up after `answerMs`, says that the network cannot be
 * reached, and makes the call anew.
 *
 * @module
 */
import { messageOf } from "../error-message.ts";
import type { Log } from "../log/log.ts";
import {
  failureOf,
  raisedBy,
  type ChainFailure,
} from "../staking/program-errors.ts";
import type {
  ChainClient,
  Simulation,
  StatusRead,
  Tip,
} from "./chain-client.ts";
import type { SignedTransaction } from "./signed.ts";

/** How a signed transaction is sent and followed. */
export interface FollowSettings {
  /** How often it is sent again, in milliseconds. */
  readonly resendMs: number;
  /** How often its status is read, in milliseconds. */
  readonly statusMs: number;
  /** How long a call to the network may go unanswered, in milliseconds. */
  readonly answerMs: number;
  /**
   * How many reads must find no trace of it, once it can no longer
   * land, before it is called expired.
   */
  readonly settleChecks: number;
  /** How many blocks a blockhash lasts, when the wallet replaced ours. */
  readonly validBlocks: number;
  /** How long a landed transaction is watched for finality, in ms. */
  readonly finalityMs: number;
}

/** The time, and a wait that a stop ends early. */
export interface FollowClock {
  /** The time now, in milliseconds. */
  readonly now: () => number;
  /** Waits; resolves early, without an error, when the signal aborts. */
  readonly sleep: (ms: number, signal: AbortSignal) => Promise<void>;
}

/** News of a transaction that is not settled yet. */
export type Progress =
  /** Being run without being sent. */
  | { readonly step: "checking" }
  /** Handed to the network, this many times so far. */
  | { readonly step: "sent"; readonly sends: number }
  /** In a block that is not confirmed yet. */
  | { readonly step: "seen" }
  /** The network could not be reached: for the check, or since. */
  | { readonly step: "unreachable"; readonly checked: boolean }
  /** The network answered. */
  | { readonly step: "reachable" };

/** What became of a transaction. */
export type Outcome =
  | {
      readonly state: "landed";
      /** Whether its block is final already. */
      readonly finalized: boolean;
    }
  | {
      readonly state: "failed";
      /** Why, in the person's terms. */
      readonly problem: string;
      /** Whether it was sent: a failure on the chain costs the fee. */
      readonly sent: boolean;
    }
  | {
      readonly state: "expired";
      /** Whether it was sent at all. */
      readonly sent: boolean;
    };

/** The transaction to follow. */
export interface Followed {
  /** The signed transaction. */
  readonly signed: SignedTransaction;
  /**
   * The last block it can land in; `null` when the wallet replaced the
   * blockhash, so that the app must work it out.
   */
  readonly lastValidBlockHeight: bigint | null;
}

/** What a follower uses from outside. */
export interface FollowDeps {
  /** The chain client. */
  readonly chain: Pick<ChainClient, "simulate" | "send" | "status" | "tip">;
  /** How a signed transaction is sent and followed. */
  readonly settings: FollowSettings;
  /** Explains a failure, given the failed instruction's program. */
  readonly explain: (failure: ChainFailure, program: string | null) => string;
  /** The log. */
  readonly log: Log;
  /** The time and the waits. */
  readonly clock: FollowClock;
  /** Aborts when the app stops. */
  readonly stop: AbortSignal;
  /** Takes news of the transaction. */
  readonly progress: (news: Progress) => void;
  /** Takes what became of it: called once, unless the app stops first. */
  readonly settle: (outcome: Outcome) => void;
  /** Called when a landed transaction's block becomes final. */
  readonly finalized: () => void;
}

/** What to say when the network could not be asked before sending. */
export const NOT_CHECKED =
  "The network could not be reached to check the transaction, so it " +
  "was not sent. Nothing was changed; try again in a moment.";

/** How many times the check before sending is made anew, unanswered. */
const CHECK_TRIES = 3;

/** The network did not answer a call in the time it has. */
class NoAnswerError extends Error {
  override readonly name = "NoAnswerError";
}

/**
 * Makes a call to the network, and gives it up after `answerMs`.
 *
 * @param call - Makes the call; its signal aborts when it is given up.
 * @param deps - The settings, the clock, and the app's stop.
 * @returns What the call brought.
 * @throws {NoAnswerError} When it was given up.
 */
async function inTime<T>(
  call: (signal: AbortSignal) => Promise<T>,
  deps: FollowDeps,
): Promise<T> {
  const { answerMs } = deps.settings;
  const late = new AbortController();
  const over = new AbortController();
  void deps.clock
    .sleep(answerMs, AbortSignal.any([over.signal, deps.stop]))
    .then(() => {
      late.abort(new NoAnswerError(`no answer in ${answerMs / 1_000} seconds`));
    });
  try {
    return await call(AbortSignal.any([late.signal, deps.stop]));
  } finally {
    over.abort();
  }
}

/** The reads that found no trace of a transaction past its last block. */
interface Gone {
  /** The final slot at which it was first seen to be past; `null` before. */
  since: bigint | null;
  /** How many reads at or after that slot found no trace of it. */
  misses: number;
}

/**
 * Names a transaction in the log.
 *
 * @param tx - The transaction.
 * @returns Its signature, marked as one.
 */
function named(tx: Followed): string {
  return `signature= ${tx.signed.signature}`;
}

/**
 * Explains a failure of the signed transaction.
 *
 * @param err - The chain's record of the failure.
 * @param tx - The transaction.
 * @param deps - The explainer.
 * @param logs - The run's log, where there is one: it names the
 *   program that raised the error, which may be one the instruction
 *   called. A transaction's status carries none.
 * @returns The explanation.
 */
function explained(
  err: unknown,
  tx: Followed,
  deps: FollowDeps,
  logs: ReadonlyArray<string> = [],
): string {
  try {
    const failure = failureOf(err);
    const program =
      raisedBy(logs) ??
      (failure.instruction === null
        ? null
        : (tx.signed.programs[failure.instruction] ?? null));
    return deps.explain(failure, program);
  } catch (error) {
    deps.log.error(
      `[tx] a failure could not be explained, ${named(tx)}: ` +
        messageOf(error),
      error,
    );
    return "The network refused the transaction.";
  }
}

/** What a trial run of a signed transaction showed. */
interface Trial {
  /** The run. */
  readonly run: Simulation;
  /** The last block the transaction can land in. */
  readonly lastValid: bigint;
}

/**
 * Runs the signed transaction once, without sending it.
 *
 * @param tx - The transaction.
 * @param deps - The chain client and the settings.
 * @returns What the run showed.
 * @throws When the network could not be asked.
 */
async function trialOf(tx: Followed, deps: FollowDeps): Promise<Trial> {
  let lastValid = tx.lastValidBlockHeight;
  if (lastValid === null) {
    const tip = await inTime(
      async (signal) => deps.chain.tip("confirmed", signal),
      deps,
    );
    lastValid = tip.blockHeight + BigInt(deps.settings.validBlocks);
  }
  const run = await inTime(
    async (signal) => deps.chain.simulate(tx.signed.wire, "signed", signal),
    deps,
  );
  return { run, lastValid };
}

/**
 * Runs the signed transaction without sending it, until a run says
 * whether it may be sent.
 *
 * A run that is not answered in time is made anew. So is one that does
 * not know the blockhash a wallet put in itself: the endpoint may not
 * have got as far yet.
 *
 * @param tx - The transaction.
 * @param deps - The chain client, the settings and the callbacks.
 * @returns What the last run showed.
 * @throws When the network could not be asked.
 */
async function trialsOf(tx: Followed, deps: FollowDeps): Promise<Trial> {
  let unanswered = 0;
  let unknown = 0;
  for (;;) {
    try {
      const trial = await trialOf(tx, deps);
      if (unanswered > 0) {
        deps.progress({ step: "reachable" });
      }
      const { err } = trial.run;
      if (err === null || failureOf(err).kind !== "BlockhashNotFound") {
        return trial;
      }
      unknown += 1;
      if (
        tx.lastValidBlockHeight !== null ||
        unknown >= deps.settings.settleChecks
      ) {
        return trial;
      }
      await deps.clock.sleep(deps.settings.statusMs, deps.stop);
      deps.stop.throwIfAborted();
    } catch (error) {
      unanswered += 1;
      if (!(error instanceof NoAnswerError) || unanswered >= CHECK_TRIES) {
        throw error;
      }
      deps.progress({ step: "unreachable", checked: false });
    }
  }
}

/**
 * Checks the signed transaction before it is sent.
 *
 * @param tx - The transaction.
 * @param deps - The chain client and the callbacks.
 * @returns The last block it can land in, when it may be sent; `null`
 *   when it was settled here, or the app stopped.
 */
async function checkedBeforeSending(
  tx: Followed,
  deps: FollowDeps,
): Promise<bigint | null> {
  deps.progress({ step: "checking" });
  let trial: Trial;
  try {
    trial = await trialsOf(tx, deps);
  } catch (error) {
    if (!deps.stop.aborted) {
      deps.log.warn(
        `[tx] the check before sending failed, ${named(tx)}: ` +
          messageOf(error),
      );
      deps.settle({ state: "failed", problem: NOT_CHECKED, sent: false });
    }
    return null;
  }
  const { run, lastValid } = trial;
  if (run.err === null) {
    return lastValid;
  }
  const { kind } = failureOf(run.err);
  if (kind === "AlreadyProcessed") {
    /*- The network has it already: the wallet sent it too. */
    return lastValid;
  }
  deps.settle(
    kind === "BlockhashNotFound"
      ? { state: "expired", sent: false }
      : {
          state: "failed",
          problem: explained(run.err, tx, deps, run.logs),
          sent: false,
        },
  );
  return null;
}

/**
 * Tells of a call that failed while the transaction is on its way.
 *
 * @param what - What failed, for the log.
 * @param tx - The transaction.
 * @param error - Why.
 * @param deps - The log and the callbacks.
 */
function tellFailed(
  what: string,
  tx: Followed,
  error: unknown,
  deps: FollowDeps,
): void {
  if (deps.stop.aborted) {
    return;
  }
  deps.log.warn(`[tx] ${what}, ${named(tx)}: ${messageOf(error)}`);
  deps.progress({ step: "unreachable", checked: true });
}

/**
 * Hands the signed transaction to the network once.
 *
 * @param tx - The transaction.
 * @param deps - The chain client and the callbacks.
 * @returns Whether an endpoint took it.
 */
async function sentOnce(tx: Followed, deps: FollowDeps): Promise<boolean> {
  try {
    await inTime(
      async (signal) => deps.chain.send(tx.signed.wire, signal),
      deps,
    );
    return true;
  } catch (error) {
    tellFailed("a send failed, and is tried again", tx, error, deps);
    return false;
  }
}

/**
 * What a status the chain reported means.
 *
 * @param status - The status.
 * @param tx - The transaction.
 * @param deps - The explainer and the callbacks.
 * @returns The outcome; `null` while its block is not confirmed.
 */
function outcomeOf(
  status: NonNullable<StatusRead["status"]>,
  tx: Followed,
  deps: FollowDeps,
): Outcome | null {
  if (status.confirmationStatus === "processed") {
    /*- A block that is not confirmed may yet be dropped, and the
        transaction may land in another with another result. */
    deps.progress({ step: "seen" });
    return null;
  }
  if (status.err !== null) {
    return {
      state: "failed",
      problem: explained(status.err, tx, deps),
      sent: true,
    };
  }
  return {
    state: "landed",
    finalized: status.confirmationStatus === "finalized",
  };
}

/**
 * Reads what the chain knows of the transaction.
 *
 * @param tx - The transaction.
 * @param lastValid - The last block it can land in.
 * @param gone - The reads that found no trace of it, kept between calls.
 * @param deps - The chain client and the callbacks.
 * @returns The outcome; `null` while there is none.
 */
async function observed(
  tx: Followed,
  lastValid: bigint,
  gone: Gone,
  deps: FollowDeps,
): Promise<Outcome | null> {
  let read: StatusRead;
  let tip: Tip | null = null;
  try {
    read = await inTime(
      async (signal) => deps.chain.status(tx.signed.signature, signal),
      deps,
    );
    if (read.status === null) {
      tip = await inTime(
        async (signal) => deps.chain.tip("finalized", signal),
        deps,
      );
    }
  } catch (error) {
    tellFailed("a status read failed", tx, error, deps);
    return null;
  }
  deps.progress({ step: "reachable" });
  if (read.status !== null) {
    return outcomeOf(read.status, tx, deps);
  }
  if (tip === null || tip.blockHeight <= lastValid) {
    gone.since = null;
    gone.misses = 0;
    return null;
  }
  gone.since ??= tip.slot;
  if (read.slot < gone.since) {
    /*- An endpoint that has not reached the final block that is past
        the transaction's last one cannot say the transaction is not
        there. */
    return null;
  }
  gone.misses += 1;
  return gone.misses >= deps.settings.settleChecks
    ? { state: "expired", sent: true }
    : null;
}

/**
 * Sends the transaction, again and again, until the chain settles it.
 *
 * @param tx - The transaction.
 * @param lastValid - The last block it can land in.
 * @param deps - The chain client and the callbacks.
 * @returns Whether it landed in a block that is not final yet.
 */
async function sendUntilSettled(
  tx: Followed,
  lastValid: bigint,
  deps: FollowDeps,
): Promise<boolean> {
  const gone: Gone = { since: null, misses: 0 };
  let lastSend = Number.NEGATIVE_INFINITY;
  let sends = 0;
  while (!deps.stop.aborted) {
    if (deps.clock.now() - lastSend >= deps.settings.resendMs) {
      lastSend = deps.clock.now();
      if (await sentOnce(tx, deps)) {
        sends += 1;
        deps.progress({ step: "sent", sends });
      }
    }
    await deps.clock.sleep(deps.settings.statusMs, deps.stop);
    if (deps.stop.aborted) {
      return false;
    }
    const outcome = await observed(tx, lastValid, gone, deps);
    if (outcome !== null) {
      deps.settle(outcome);
      return outcome.state === "landed" && !outcome.finalized;
    }
  }
  return false;
}

/**
 * Watches a landed transaction until its block is final, or the watch
 * runs out.
 *
 * @param tx - The transaction.
 * @param deps - The chain client and the callbacks.
 */
async function watchFinality(tx: Followed, deps: FollowDeps): Promise<void> {
  const until = deps.clock.now() + deps.settings.finalityMs;
  while (!deps.stop.aborted && deps.clock.now() < until) {
    await deps.clock.sleep(deps.settings.statusMs, deps.stop);
    if (deps.stop.aborted) {
      return;
    }
    try {
      const read = await inTime(
        async (signal) => deps.chain.status(tx.signed.signature, signal),
        deps,
      );
      if (read.status?.confirmationStatus === "finalized") {
        deps.finalized();
        return;
      }
    } catch (error) {
      if (!deps.stop.aborted) {
        deps.log.warn(
          `[tx] a finality read failed, ${named(tx)}: ${messageOf(error)}`,
        );
      }
    }
  }
}

/**
 * Follows a signed transaction until the chain settles it.
 *
 * @param tx - The transaction.
 * @param deps - The chain client, the settings and the callbacks.
 * @returns Settles once the transaction is settled and watched, or the
 *   app stops. It never rejects.
 */
export async function follow(tx: Followed, deps: FollowDeps): Promise<void> {
  let lastValid: bigint | null;
  try {
    lastValid = await checkedBeforeSending(tx, deps);
  } catch (error) {
    deps.log.error(
      `[tx] the check before sending hit an error, ${named(tx)}: ` +
        messageOf(error),
      error,
    );
    if (!deps.stop.aborted) {
      deps.settle({ state: "failed", problem: NOT_CHECKED, sent: false });
    }
    return;
  }
  /*- Once the transaction may have been sent, only the chain's answer
      ends the follower. Whatever else goes wrong, it starts again. */
  while (lastValid !== null && !deps.stop.aborted) {
    try {
      if (await sendUntilSettled(tx, lastValid, deps)) {
        await watchFinality(tx, deps);
      }
      return;
    } catch (error) {
      deps.log.error(
        `[tx] following a transaction hit an error, and goes on, ` +
          `${named(tx)}: ${messageOf(error)}`,
        error,
      );
      await deps.clock.sleep(deps.settings.statusMs, deps.stop);
    }
  }
}
