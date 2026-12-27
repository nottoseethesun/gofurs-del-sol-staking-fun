/**
 * Keeps track of each transaction the app prepares, from the moment it
 * is handed to the wallet until the chain has settled it, and tells
 * the page of every change.
 *
 * A transaction's states:
 *
 * - `awaiting-signature`: prepared, and with the wallet.
 * - `sending`: signed. It is checked, then sent until the chain
 *   settles it (`follow.ts`).
 * - `landed`, `failed`, `expired`: what the chain said became of it. One
 *   that waits for its signature for too long is `expired` too.
 * - `declined`: it was turned down before it was signed: the person
 *   said no in the wallet or canceled it on the page, or the page
 *   dropped it because another wallet was connected.
 * - `replaced`: another transaction was prepared for the wallet before
 *   this one was signed.
 *
 * The rules, which `spec/transaction.pml` checks in every order of
 * events:
 *
 * - **One at a time for a wallet.** While a wallet's transaction is
 *   `sending`, no other is prepared for it: {@link TxTracker.open}
 *   refuses. The refusal is decided in the same step that would
 *   register the new one, since the chain reads before it take time.
 * - **Only a waiting transaction is signed, declined or replaced, or
 *   waited for no longer.** Each of those applies only in
 *   `awaiting-signature`. So a late "declined" cannot undo a transaction
 *   that is on its way, and a replaced one can never be sent.
 * - **One follower.** The signed bytes arriving a second time, as when
 *   the page repeats a request whose answer was lost, start nothing
 *   new and get the same answer. It asks the rpc endpoints in the order
 *   that came with the signed bytes, for as long as it follows.
 * - **A settled state stays.** Nothing changes `landed`, `failed`,
 *   `expired`, `declined` or `replaced`.
 *
 * The page learns of changes by asking for the state after the
 * version it has ({@link TxTracker.wait}). The answer is at once when
 * there is news, and otherwise held until there is. The comparison
 * and the wait are one step, so no change is missed between two asks
 * (`spec/pages.pml`).
 *
 * Each step is said in the log, with what the transaction is and for
 * which wallet. The log is no record the app reads.
 *
 * Nothing here is kept on disk. A transaction that the network has when
 * the app stops is still settled by the chain, where the wallet's own
 * history shows it. One that was still being checked then is not sent,
 * and the log says so.
 *
 * @module
 */
import { randomUUID } from "node:crypto";
import type { Address } from "@solana/kit";
import type { Log } from "../log/log.ts";
import type { DescribeTx } from "../staking/log-lines.ts";
import type { TxKind, TxSummary } from "../staking/plan.ts";
import type { ChainFailure } from "../staking/program-errors.ts";
import { UserError } from "../user-error.ts";
import type { Built } from "./build.ts";
import type { ChainOrders, OwnOrder } from "./chain-orders.ts";
import {
  NOT_CHECKED,
  follow,
  type FollowClock,
  type FollowDeps,
  type FollowSettings,
  type Outcome,
  type Progress,
} from "./follow.ts";
import { readSigned, type SignedTransaction } from "./signed.ts";

/** Where a transaction stands. */
export type TxState =
  | "awaiting-signature"
  | "sending"
  | "landed"
  | "failed"
  | "expired"
  | "declined"
  | "replaced";

/** A transaction, as the page sees it. */
export interface TxView {
  /** The app's name for it. */
  readonly id: string;
  /** What it does. */
  readonly kind: TxKind;
  /** The wallet it is for. */
  readonly wallet: string;
  /** Where it stands. */
  readonly state: TxState;
  /** Rises by one with every change. */
  readonly version: number;
  /** Whether anything can still change. */
  readonly done: boolean;
  /** Its signature, once the wallet has signed. */
  readonly signature: string | null;
  /** Whether it was handed to the network at least once. */
  readonly sent: boolean;
  /** Whether its block is final. */
  readonly finalized: boolean;
  /** Where things stand, in a sentence. */
  readonly status: string;
  /** Why it failed, or what is slowing it; `null` when nothing is. */
  readonly problem: string | null;
  /** `false` while the network cannot be reached. */
  readonly reachable: boolean;
  /** What it does, in amounts. */
  readonly summary: TxSummary;
  /** The network fee it pays at most, in lamports. */
  readonly feeLamports: string;
  /** The unsigned transaction, while the wallet is to sign it. */
  readonly unsigned: string | null;
  /** When it last changed, in milliseconds since 1970. */
  readonly changedAt: number;
}

/** How transactions are followed and remembered. */
export interface TrackerSettings extends FollowSettings {
  /** How long a transaction may wait for its signature, in ms. */
  readonly signatureMs: number;
  /** How long the page's wait for news is held open, in milliseconds. */
  readonly waitMs: number;
  /** How many transactions the app remembers once they have ended. */
  readonly remembered: number;
}

/** What the tracker uses from outside. */
export interface TrackerDeps {
  /** The chain, with its endpoints in the order a person set. */
  readonly orders: Pick<ChainOrders, "raiseFloor" | "use">;
  /** How transactions are followed and remembered. */
  readonly settings: TrackerSettings;
  /** Explains a failure, given the failed instruction's program. */
  readonly explain: (failure: ChainFailure, program: string | null) => string;
  /** Says what a transaction is, for the log. */
  readonly describe: DescribeTx;
  /** The log. */
  readonly log: Log;
  /** The time and the waits; tests pass their own. */
  readonly clock?: FollowClock;
  /** Names a new transaction; tests pass their own. */
  readonly newId?: () => string;
}

/** The app's record of every transaction it prepared. */
export interface TxTracker {
  /**
   * Registers a prepared transaction, in place of the wallet's
   * unsigned one if it has one.
   *
   * @throws {UserError} While a transaction of the wallet is `sending`.
   */
  readonly open: (wallet: Address, summary: TxSummary, built: Built) => TxView;
  /** Whether a transaction of the wallet is `sending`. */
  readonly inFlight: (wallet: string) => boolean;
  /**
   * Names what is told, at once, each time a transaction settles:
   * landed, failed or expired. It is told before any request can read
   * the settled state, so what it forgets is never served beside it.
   */
  readonly whenSettled: (tell: (wallet: string) => void) => void;
  /** The wallet's latest transaction, if the app remembers one. */
  readonly latest: (wallet: string) => TxView | null;
  /**
   * Takes the transaction as the wallet signed it, and starts sending
   * it, through the rpc endpoints in the order the person set.
   *
   * @throws {UserError} When there is no such transaction, it is not
   *   waiting for its signature, or the bytes are not what was prepared.
   */
  readonly signed: (id: string, bytes: Uint8Array, order?: OwnOrder) => TxView;
  /** Records that it was turned down, unsigned. */
  readonly declined: (id: string) => TxView;
  /**
   * The transaction's state, once it is past the version given.
   *
   * @throws {UserError} When there is no such transaction.
   */
  readonly wait: (
    id: string,
    after: number,
    signal: AbortSignal,
  ) => Promise<TxView>;
  /** Stops every follower and answers every wait, for a shutdown. */
  readonly stop: () => void;
}

/** What to say while a wallet's transaction is on its way. */
export const IN_FLIGHT =
  "This wallet has a transaction on its way. Wait for it to finish; " +
  "its progress is shown under Your Transaction.";

/** What each state says while nothing more is known. */
const STATUS: Readonly<Record<TxState, string>> = {
  "awaiting-signature":
    "Waiting for your wallet: review the transaction there, then approve it.",
  sending: "Checking the signed transaction before it is sent.",
  landed: "Landed. Waiting for the network to make it final.",
  failed: "The transaction failed.",
  expired:
    "The transaction ran out of time before the network took it. " +
    "Nothing was changed, and it can no longer land. You can try again.",
  declined:
    "The transaction was canceled before it was signed. Nothing was sent.",
  replaced:
    "A newer transaction was prepared in this one's place. Nothing was sent.",
};

/** What one says that was not signed in time. */
const UNSIGNED =
  "The transaction waited too long for its signature, so it was not " +
  "sent. Nothing was changed. You can try again.";

/** What a landed transaction says once it is watched no longer. */
const UNWATCHED =
  "Landed, in a confirmed block. The app has stopped watching for the " +
  "network to make the block final. The block explorer shows whether it is.";

/** What to say while the network cannot be reached. */
const UNREACHABLE =
  "The network cannot be reached right now. The app keeps trying, and " +
  "nothing is lost: the transaction stays open until the network says " +
  "what became of it.";

/** What to say while it cannot be reached for the check before sending. */
const UNCHECKED =
  "The network cannot be reached right now to check the transaction. " +
  "Nothing was sent yet. The app tries a few times more.";

/** The app's own record of one transaction. */
interface Entry {
  readonly id: string;
  readonly wallet: Address;
  readonly summary: TxSummary;
  readonly built: Built;
  /** When it was prepared. */
  readonly openedAt: number;
  state: TxState;
  version: number;
  done: boolean;
  signed: SignedTransaction | null;
  sent: boolean;
  finalized: boolean;
  status: string;
  problem: string | null;
  reachable: boolean;
  changedAt: number;
  readonly waiters: Set<() => void>;
}

/** The real clock. */
const REAL_CLOCK: FollowClock = {
  now: () => Date.now(),
  sleep: async (ms, signal) =>
    new Promise<void>((resolve) => {
      if (signal.aborted) {
        resolve();
        return;
      }
      const done = (): void => {
        clearTimeout(timer);
        signal.removeEventListener("abort", done);
        resolve();
      };
      const timer = setTimeout(done, ms);
      signal.addEventListener("abort", done);
    }),
};

/**
 * A transaction, as the page sees it.
 *
 * @param entry - The app's record of it.
 * @returns Its view.
 */
function viewOf(entry: Entry): TxView {
  return {
    id: entry.id,
    kind: entry.summary.kind,
    wallet: entry.wallet,
    state: entry.state,
    version: entry.version,
    done: entry.done,
    signature: entry.signed?.signature ?? null,
    sent: entry.sent,
    finalized: entry.finalized,
    status: entry.status,
    problem: entry.problem,
    reachable: entry.reachable,
    summary: entry.summary,
    feeLamports: entry.built.feeLamports.toString(),
    unsigned: entry.state === "awaiting-signature" ? entry.built.wire : null,
    changedAt: entry.changedAt,
  };
}

/**
 * What a settled transaction says.
 *
 * @param outcome - What became of it.
 * @returns Its status sentence.
 */
function statusOf(outcome: Outcome): string {
  if (outcome.state === "landed") {
    return outcome.finalized
      ? "Done: the transaction landed, and its block is final."
      : STATUS.landed;
  }
  if (outcome.state === "failed") {
    if (outcome.sent) {
      return "The network refused the transaction. Only the network fee was paid.";
    }
    /*- Only a check that ran can say the transaction would have
        failed. One that never reached the network says no such thing. */
    return outcome.problem === NOT_CHECKED
      ? "The transaction was not sent. Nothing was paid."
      : "The transaction was not sent: it would have failed. Nothing was paid.";
  }
  return outcome.sent ? STATUS.expired : UNSIGNED;
}

/**
 * What news of an open transaction says.
 *
 * @param news - The news.
 * @returns Its status sentence; `null` when the news changes none.
 */
function progressStatus(news: Progress): string | null {
  if (news.step === "checking") {
    return STATUS.sending;
  }
  if (news.step === "sent") {
    return news.sends === 1
      ? "Sent to the network. Waiting for it to land."
      : `Sent to the network ${news.sends} times. Waiting for it to land.`;
  }
  return news.step === "seen"
    ? "The network has it. Waiting for its block to be confirmed."
    : null;
}

/**
 * Builds the tracker.
 *
 * @param deps - The chain, the settings and the log.
 * @returns The tracker.
 */
export function createTxTracker(deps: TrackerDeps): TxTracker {
  const clock = deps.clock ?? REAL_CLOCK;
  const newId = deps.newId ?? randomUUID;
  const entries = new Map<string, Entry>();
  const latestOf = new Map<string, Entry>();
  const stopping = new AbortController();

  /**
   * A line for the log: what became of a transaction, and which it is.
   */
  const lineOf = (entry: Entry, what: string, more = ""): string => {
    const name =
      entry.signed === null
        ? `id= ${entry.id}`
        : `signature= ${entry.signed.signature}`;
    return (
      `[tx] ${what}: ${deps.describe(entry.summary, entry.wallet)}, ` +
      `${name}${more}`
    );
  };

  /** Records a change, and tells everyone who waits for one. */
  const changed = (entry: Entry): void => {
    entry.version += 1;
    entry.changedAt = clock.now();
    const waiting = [...entry.waiters];
    entry.waiters.clear();
    waiting.forEach((wake) => wake());
  };

  const need = (id: string): Entry => {
    const entry = entries.get(id);
    if (entry === undefined) {
      throw new UserError(
        "The app no longer remembers this transaction. It may have been " +
          "restarted. The list under Your Stakes shows what the network " +
          "holds.",
        404,
      );
    }
    return entry;
  };

  /** What is told when a transaction settles. */
  const settledListeners: Array<(wallet: string) => void> = [];

  /** Ends a transaction that will not change again. */
  const finish = (entry: Entry, state: TxState, status: string): void => {
    entry.state = state;
    entry.status = status;
    entry.done = true;
    changed(entry);
  };

  /**
   * Ends the transactions that have waited too long for a signature, as
   * those of pages that were closed. Then it forgets the oldest ended
   * ones past the number kept. One that can still change is never
   * forgotten, so a transaction on its way always stays its wallet's
   * latest.
   */
  const prune = (): void => {
    const all = [...entries.values()];
    const oldest = clock.now() - deps.settings.signatureMs;
    for (const entry of all) {
      if (entry.state === "awaiting-signature" && entry.openedAt < oldest) {
        finish(entry, "expired", UNSIGNED);
        deps.log.info(lineOf(entry, "never signed, and waited for no longer"));
      }
    }
    const ended = all.filter(({ done }) => done);
    const spare = Math.max(0, ended.length - deps.settings.remembered);
    for (const entry of ended.slice(0, spare)) {
      entries.delete(entry.id);
      /*- A wallet whose latest is forgotten has none. */
      if (latestOf.get(entry.wallet) === entry) {
        latestOf.delete(entry.wallet);
      }
    }
  };

  const onProgress = (entry: Entry, news: Progress): void => {
    if (entry.state !== "sending") {
      return;
    }
    if (news.step === "unreachable" || news.step === "reachable") {
      const reachable = news.step === "reachable";
      if (entry.reachable !== reachable) {
        entry.reachable = reachable;
        if (news.step === "reachable") {
          entry.problem = null;
          deps.log.info(lineOf(entry, "the network can be reached again"));
        } else {
          entry.problem = news.checked ? UNREACHABLE : UNCHECKED;
        }
        changed(entry);
      }
      return;
    }
    if (news.step === "sent") {
      const { info, verbose } = deps.log;
      const write = news.sends === 1 ? info : verbose;
      write(lineOf(entry, "sent to the network", `, sends= ${news.sends}`));
    }
    const sent = entry.sent || news.step === "sent" || news.step === "seen";
    const status = progressStatus(news) ?? entry.status;
    if (sent !== entry.sent || status !== entry.status) {
      entry.sent = sent;
      entry.status = status;
      changed(entry);
    }
  };

  const onSettled = (entry: Entry, outcome: Outcome): void => {
    if (entry.state !== "sending") {
      return;
    }
    entry.state = outcome.state;
    entry.status = statusOf(outcome);
    entry.sent = outcome.state === "landed" || outcome.sent;
    entry.problem = outcome.state === "failed" ? outcome.problem : null;
    entry.reachable = true;
    entry.finalized = outcome.state === "landed" && outcome.finalized;
    entry.done = !(outcome.state === "landed" && !outcome.finalized);
    for (const tell of settledListeners) {
      tell(entry.wallet);
    }
    if (outcome.state === "landed") {
      const line = lineOf(entry, "landed", `, final= ${entry.finalized}`);
      deps.log.info(line);
    } else {
      const why = entry.problem === null ? "" : `: ${entry.problem}`;
      deps.log.warn(
        lineOf(entry, outcome.state, `, sent= ${entry.sent}${why}`),
      );
    }
    changed(entry);
  };

  /** Follows a signed transaction until it has settled. */
  const followOne = async (
    entry: Entry,
    signed: SignedTransaction,
    chain: FollowDeps["chain"],
  ): Promise<void> => {
    const sameBlockhash = signed.blockhash === entry.built.lifetime.blockhash;
    await follow(
      {
        signed,
        lastValidBlockHeight: sameBlockhash
          ? entry.built.lifetime.lastValidBlockHeight
          : null,
      },
      {
        chain,
        settings: deps.settings,
        explain: deps.explain,
        log: deps.log,
        clock,
        stop: stopping.signal,
        progress: (news) => onProgress(entry, news),
        settle: (outcome) => onSettled(entry, outcome),
        finalized: () => {
          entry.finalized = true;
          entry.status = statusOf({ state: "landed", finalized: true });
          deps.log.info(lineOf(entry, "landed, and its block is final"));
          changed(entry);
        },
      },
    );
    /*- The follower has ended: unless the app is stopping, nothing
        about the transaction changes again. A landed one whose block
        was not seen to be final by then says so. */
    if (!stopping.signal.aborted && !entry.done) {
      entry.done = entry.state !== "sending";
      if (entry.state === "landed" && !entry.finalized) {
        entry.status = UNWATCHED;
        deps.log.info(lineOf(entry, "landed, and watched no longer"));
      }
      changed(entry);
    }
  };

  return {
    open: (wallet, summary, built) => {
      const current = latestOf.get(wallet);
      if (current?.state === "sending") {
        throw new UserError(IN_FLIGHT, 409);
      }
      if (current?.state === "awaiting-signature") {
        finish(current, "replaced", STATUS.replaced);
        deps.log.info(lineOf(current, "never signed, as a newer one is made"));
      }
      const now = clock.now();
      const entry: Entry = {
        id: newId(),
        wallet,
        summary,
        built,
        openedAt: now,
        state: "awaiting-signature",
        version: 1,
        done: false,
        signed: null,
        sent: false,
        finalized: false,
        status: STATUS["awaiting-signature"],
        problem: null,
        reachable: true,
        changedAt: now,
        waiters: new Set(),
      };
      entries.set(entry.id, entry);
      latestOf.set(wallet, entry);
      prune();
      deps.log.info(
        lineOf(
          entry,
          "prepared for the wallet to sign",
          `, network fee at most ${built.feeLamports} lamports`,
        ),
      );
      return viewOf(entry);
    },
    inFlight: (wallet) => latestOf.get(wallet)?.state === "sending",
    whenSettled: (tell) => {
      settledListeners.push(tell);
    },
    latest: (wallet) => {
      const entry = latestOf.get(wallet);
      return entry === undefined ? null : viewOf(entry);
    },
    signed: (id, bytes, order = []) => {
      const entry = need(id);
      const signed = readSigned(bytes, entry.wallet, entry.built.instructions);
      if (entry.state !== "awaiting-signature") {
        if (entry.signed?.signature === signed.signature) {
          /*- The same signed bytes again: one follower, one answer. */
          return viewOf(entry);
        }
        throw new UserError(
          "This transaction is no longer waiting for a signature. " +
            entry.status,
          409,
        );
      }
      entry.signed = signed;
      entry.state = "sending";
      entry.status = STATUS.sending;
      deps.log.info(lineOf(entry, "signed", `, id= ${entry.id}`));
      changed(entry);
      /*- The person may have set another order since the transaction was
          prepared. An endpoint that is behind the one it was prepared
          through would not know its blockhash, and find it expired. */
      deps.orders.raiseFloor();
      void deps.orders.use(order, async (chain) =>
        followOne(entry, signed, chain),
      );
      return viewOf(entry);
    },
    declined: (id) => {
      const entry = need(id);
      if (entry.state === "awaiting-signature") {
        finish(entry, "declined", STATUS.declined);
        deps.log.info(lineOf(entry, "canceled before it was signed"));
      }
      return viewOf(entry);
    },
    wait: async (id, after, signal) => {
      const entry = need(id);
      if (entry.version > after || entry.done || stopping.signal.aborted) {
        return viewOf(entry);
      }
      return new Promise<TxView>((resolve) => {
        const wake = (): void => {
          clearTimeout(timer);
          signal.removeEventListener("abort", wake);
          entry.waiters.delete(wake);
          resolve(viewOf(entry));
        };
        const timer = setTimeout(wake, deps.settings.waitMs);
        signal.addEventListener("abort", wake);
        entry.waiters.add(wake);
      });
    },
    stop: () => {
      stopping.abort();
      for (const entry of entries.values()) {
        if (entry.state === "sending") {
          deps.log.warn(
            lineOf(
              entry,
              entry.sent
                ? "on its way as the app stops, so the wallet's own history " +
                    "shows what becomes of it"
                : "signed, and not known to be sent as the app stops, so it " +
                    "may never land",
            ),
          );
        }
        const waiting = [...entry.waiters];
        entry.waiters.clear();
        waiting.forEach((wake) => wake());
      }
    },
  };
}
