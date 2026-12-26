/**
 * The app's reads of the chain's past: the lists of the transactions
 * that named an address, and the past transactions themselves.
 *
 * They go to a list of providers of their own. Few rpc endpoints keep
 * the whole past, and a person may use a service of their own for it,
 * in the app's Settings. Everything else the app asks the chain goes
 * to the endpoints of `chain-client.ts`.
 *
 * Each list has an rpc decider of its own (`lib/rpc/rpc-decider.ts`).
 * So the providers are paced, judged, and changed for one another by
 * the same rules as the app's other endpoints. A decider's list never
 * changes. A new list gets a new decider, and the one before it is
 * retired:
 *
 * - **No provider is read from before its list is checked.** A read
 *   waits for the check. When no provider passes, the read fails with
 *   a message that says what is wrong with each, and the next read has
 *   them checked again.
 * - **A new list takes over at once.** A read under way at a retired
 *   list's provider is ended there, and asked again of the new list.
 *   So whoever asked never learns of the change, and a provider that
 *   was taken out of the list is asked nothing more.
 * - **A stop ends every read.** A read of a long past would otherwise
 *   hold up the app's exit for minutes.
 *
 * A provider of the past can be some moments behind the endpoint that
 * told the app of a wallet's stakes. {@link PastReads.reach} waits
 * until it has caught up with a slot. So a past that is read after it
 * tells of every stake the app saw at that slot.
 *
 * A reader of a list first asks which slot is final, and then takes
 * what the list holds up to that slot for good. Another provider may
 * answer the second question, also one of a new list. So every read
 * after a final slot was told names that slot, and a provider that has
 * not got as far answers "not yet" in place of a list that lacks its
 * newest transactions.
 *
 * The log's lines of these deciders say `history` after their tag.
 *
 * @module
 */
import { setTimeout as wait } from "node:timers/promises";
import type { EndpointConfig } from "../config/rpc-settings.ts";
import { throughLog, type Log } from "../log/log.ts";
import type { RpcDecider, RpcStatus } from "../rpc/rpc-decider.ts";
import { RpcStoppedError, RpcUnavailableError } from "../rpc/rpc-errors.ts";
import type { EndpointStatus } from "../rpc/selection.ts";
import { UserError } from "../user-error.ts";
import { chainClientFromRpc, type ChainClient } from "./chain-client.ts";

/** The reads of the chain's past. */
export interface PastReads extends Pick<
  ChainClient,
  "signatures" | "transaction" | "tip"
> {
  /**
   * Waits until the provider in use has got as far as a slot. The
   * reads after it are answered from that slot or a later one. A
   * provider that stays behind is not waited for long.
   */
  readonly reach: (slot: bigint) => Promise<void>;
}

/** The reads of the chain's past, and the list of who answers them. */
export interface PastChain extends PastReads {
  /**
   * Checks the providers in the background, so that the first read
   * need not wait for it.
   */
  readonly start: () => void;
  /**
   * Checks one provider that is not in the list yet.
   *
   * @param endpoint - The provider.
   * @param gaveUp - Ends the check early.
   * @throws {UserError} When it cannot be used, with the reason.
   */
  readonly check: (
    endpoint: EndpointConfig,
    gaveUp: AbortSignal,
  ) => Promise<void>;
  /**
   * Puts a new list in force, in failover order; at least one. Its
   * providers are checked in the background.
   */
  readonly use: (endpoints: ReadonlyArray<EndpointConfig>) => void;
  /** The list in force: which provider is in use, and each one's state. */
  readonly status: () => RpcStatus;
  /** Ends every read and every check, for a shutdown. */
  readonly stopWaiting: () => void;
}

/** What the reads of the past are made from. */
export interface PastChainDeps {
  /** The list in force at first, in failover order; at least one. */
  readonly endpoints: ReadonlyArray<EndpointConfig>;
  /** Builds the rpc decider of a list, which logs through `log`. */
  readonly deciderFor: (
    endpoints: ReadonlyArray<EndpointConfig>,
    log: Log,
  ) => RpcDecider;
  /** The log. */
  readonly log: Log;
  /** Waits, in milliseconds; tests pass their own. */
  readonly pause?: (ms: number) => Promise<unknown>;
}

/** One list, with its decider. */
interface Held {
  readonly decider: RpcDecider;
  readonly chain: ChainClient;
  /** Resolves once the list is checked and a provider is in use. */
  readonly ready: () => Promise<void>;
  /** Aborts when the list is retired, and when the app stops. */
  readonly ended: AbortController;
  /**
   * The newest slot a provider of this list, or of one before it, has
   * said it reached: each read after it is answered from that slot or a
   * later one.
   */
  reached: bigint;
}

/** The status of a refusal: what was asked for cannot be done. */
const REFUSED = 422;

/** How often a provider that is behind is asked how far it has got, in ms. */
const REACH_EVERY_MS = 500;

/** How many times it is asked before the read goes on without it. */
const REACH_TRIES = 20;

/** The tag of the deciders' log lines. */
const TAG = "[rpc] ";

/** The tag of a log line about the providers of the past. */
const HISTORY_TAG = "[rpc] history: ";

/**
 * Marks a decider's log line as one about the past.
 *
 * @param line - The line.
 * @returns The line, with `history` after its tag.
 */
function ofHistory(line: string): string {
  return line.startsWith(TAG)
    ? `${HISTORY_TAG}${line.slice(TAG.length)}`
    : line;
}

/**
 * Says why a provider is not usable.
 *
 * @param endpoint - Its state, as its last check left it.
 * @returns The reason, with no full stop.
 */
function reasonOf(endpoint: EndpointStatus | undefined): string {
  if (endpoint?.state === "other network") {
    return "it serves another network";
  }
  return endpoint?.why ?? "it did not answer as it should";
}

/**
 * Says that no provider of the past can be used, and why.
 *
 * @param endpoints - Each provider's state.
 * @returns The sentences, for a person.
 */
function noneUsable(endpoints: ReadonlyArray<EndpointStatus>): string {
  const reasons = endpoints
    .map((endpoint) => `${endpoint.name}: ${reasonOf(endpoint)}.`)
    .join(" ");
  return (
    `The chain's past cannot be read right now. ${reasons} Check this ` +
    "computer's connection, then the list under Settings, History Providers."
  );
}

/**
 * Builds the reads of the chain's past.
 *
 * @param deps - The first list, and how a list's decider is built.
 * @returns The reads. Nothing is asked of a provider until `start` is
 *   called, or a read is made.
 */
export function createPastChain(deps: PastChainDeps): PastChain {
  const pause = deps.pause ?? (async (ms: number) => wait(ms));
  /*- The checks of single providers under way: a stop ends them. */
  const trials = new Set<RpcDecider>();
  let stopped = false;

  const hold = (
    endpoints: ReadonlyArray<EndpointConfig>,
    reached: bigint,
  ): Held => {
    const ended = new AbortController();
    /*- What a retired list's decider still has to say is of no use to
        whoever reads the log. */
    const decider = deps.deciderFor(
      endpoints,
      throughLog(deps.log, (line) =>
        ended.signal.aborted ? null : ofHistory(line),
      ),
    );
    let checking: Promise<void> | null = null;
    const held: Held = {
      decider,
      chain: chainClientFromRpc(decider.rpc, () => {
        const seen = decider.slotFloor();
        return held.reached > seen ? held.reached : seen;
      }),
      /*- Reads that arrive together share one check. A check no
          provider passed is forgotten, so the next read has them
          checked again. */
      ready: async () => {
        checking ??= decider.start().catch((error: unknown) => {
          checking = null;
          throw error instanceof RpcUnavailableError
            ? new RpcUnavailableError(noneUsable(decider.status().endpoints))
            : error;
        });
        return checking;
      },
      ended,
      reached,
    };
    return held;
  };

  /** Ends the reads and the checks a list has under way. */
  const retire = (held: Held): void => {
    held.ended.abort(new RpcStoppedError());
    held.decider.stopWaiting();
  };

  let current = hold(deps.endpoints, 0n);

  /** Has the list in force checked, without waiting for it. */
  const checkInBackground = (): void => {
    const held = current;
    held.ready().catch(() => {
      /*- The decider's own lines have said what is wrong with each. */
      if (!stopped && held === current) {
        deps.log.warn(
          `${HISTORY_TAG}no provider can be used yet; they are checked ` +
            "again when the past is next read",
        );
      }
    });
  };

  /**
   * Makes a read through the list in force. When a new list takes over
   * before the read is answered, the read is made again there.
   */
  const ask = async <T>(
    read: (held: Held, signal: AbortSignal) => Promise<T>,
    signal?: AbortSignal,
  ): Promise<T> => {
    for (;;) {
      const used = current;
      const { signal: ended } = used.ended;
      try {
        await used.ready();
        return await read(
          used,
          signal === undefined ? ended : AbortSignal.any([ended, signal]),
        );
      } catch (error) {
        if (stopped || used === current || signal?.aborted === true) {
          throw error;
        }
      }
    }
  };

  /** Whether the provider in use has got as far as a slot. */
  const hasReached = async (slot: bigint): Promise<boolean> =>
    ask(async (held, signal) => {
      if (held.reached >= slot) {
        return true;
      }
      const tip = await held.chain.tip("confirmed", signal);
      if (tip.slot < slot) {
        return false;
      }
      held.reached = slot;
      return true;
    });

  return {
    signatures: async (address, range, signal) =>
      ask(
        async (held, until) => held.chain.signatures(address, range, until),
        signal,
      ),
    transaction: async (signature, signal) =>
      ask(
        async (held, until) => held.chain.transaction(signature, until),
        signal,
      ),
    tip: async (commitment, signal) =>
      ask(async (held, until) => {
        const tip = await held.chain.tip(commitment, until);
        /*- The newest slot of one node says nothing of the next: behind
            one address there may be several, a moment apart. A final
            slot is one every node in service has long passed. */
        if (commitment === "finalized" && tip.slot > held.reached) {
          held.reached = tip.slot;
        }
        return tip;
      }, signal),
    reach: async (slot) => {
      for (let tries = 0; tries < REACH_TRIES; tries += 1) {
        if (tries > 0) {
          await pause(REACH_EVERY_MS);
        }
        if (await hasReached(slot)) {
          return;
        }
      }
      deps.log.warn(
        `${HISTORY_TAG}${current.decider.status().current} is still behind ` +
          `slot ${slot}: what is read now may lack the newest transactions`,
      );
    },
    start: checkInBackground,
    check: async (endpoint, gaveUp) => {
      /*- The check's own lines are left out: the two below say what
          came of it. */
      const trial = deps.deciderFor(
        [endpoint],
        throughLog(deps.log, () => null),
      );
      const end = (): void => {
        trial.stopWaiting();
      };
      trials.add(trial);
      gaveUp.addEventListener("abort", end, { once: true });
      try {
        if (stopped || gaveUp.aborted) {
          throw new RpcStoppedError();
        }
        await trial.start();
        deps.log.info(`${HISTORY_TAG}${endpoint.name} passed its check`);
      } catch (error) {
        if (!(error instanceof RpcUnavailableError)) {
          throw error;
        }
        const reason = reasonOf(trial.status().endpoints[0]);
        deps.log.warn(
          `${HISTORY_TAG}${endpoint.name} failed its check: ${reason}`,
        );
        throw new UserError(
          `${endpoint.name} cannot be used: ${reason}. Check the address ` +
            "or the key. Nothing was changed.",
          REFUSED,
        );
      } finally {
        gaveUp.removeEventListener("abort", end);
        trials.delete(trial);
      }
    },
    use: (endpoints) => {
      if (stopped) {
        return;
      }
      const before = current;
      current = hold(endpoints, before.reached);
      retire(before);
      deps.log.info(
        `${HISTORY_TAG}a new list of providers: ` +
          endpoints.map(({ name }) => name).join(", "),
      );
      checkInBackground();
    },
    status: () => current.decider.status(),
    stopWaiting: () => {
      stopped = true;
      retire(current);
      for (const trial of trials) {
        trial.stopWaiting();
      }
    },
  };
}
