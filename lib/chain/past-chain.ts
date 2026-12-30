/**
 * The app's reads of the chain's past through one list of providers: the
 * lists of the transactions that named an address, and the past
 * transactions themselves.
 *
 * They go to a list of providers of their own. Few rpc endpoints keep
 * the whole past, and a person may use a service of their own for it,
 * in the app's Settings. Everything else the app asks the chain goes
 * to the endpoints of `chain-client.ts`. Which lists are in use, and
 * for how long, is up to `past-lists.ts`.
 *
 * Each list has an rpc decider of its own (`lib/rpc/rpc-decider.ts`).
 * So the providers are paced, judged, and changed for one another by
 * the same rules as the app's other endpoints.
 *
 * - **No provider is read from before the list is checked.** A read
 *   waits for the check. The providers are checked in order, until one
 *   passes. A list that was started has every one of them checked, so
 *   that the state of each is known. When no provider passes, the read
 *   fails with a message that says what is wrong with each, and the next
 *   read has them checked again.
 * - **An end ends every read.** Once a list is let go, or the app stops,
 *   its providers are asked nothing more. A read under way fails with the
 *   reason it was ended for. A read of a long past would otherwise go on
 *   for minutes.
 *
 * A provider of the past can be some moments behind the endpoint that
 * told the app of a wallet's stakes. {@link PastReads.reach} waits
 * until it has caught up with a slot. So a past that is read after it
 * tells of every stake the app saw at that slot.
 *
 * A reader of a list first asks which slot is final, and then takes
 * what the list holds up to that slot for good. Another provider may
 * answer the second question. So every read after a final slot was told
 * names that slot, and a provider that has not got as far answers "not
 * yet" in place of a list that lacks its newest transactions.
 *
 * The log's lines of these deciders say `history` after their tag.
 *
 * @module
 */
import { setTimeout as wait } from "node:timers/promises";
import type { EndpointConfig } from "../config/rpc-settings.ts";
import { throughLog, type Log } from "../log/log.ts";
import type { RpcDecider, RpcStatus } from "../rpc/rpc-decider.ts";
import { RpcUnavailableError } from "../rpc/rpc-errors.ts";
import type { EndpointStatus } from "../rpc/selection.ts";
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

/** The reads of the chain's past, until their list is let go. */
export interface EndingReads extends PastReads {
  /** Aborts once nothing more can be read through the list. */
  readonly ended: AbortSignal;
}

/** The reads of the chain's past, and the list of who answers them. */
export interface PastChain extends EndingReads {
  /**
   * Checks every provider in the background, so that the first read
   * need not wait for it.
   */
  readonly start: () => void;
  /**
   * Checks the providers in order until one passes, unless one has
   * before. It never rejects: the status says what was found.
   */
  readonly check: () => Promise<void>;
  /** Which provider is in use, and each one's state. */
  readonly status: () => RpcStatus;
  /**
   * Ends every read and every check, and all that are asked for later.
   *
   * @param why - What each of them fails with.
   */
  readonly end: (why: Error) => void;
}

/** What the reads of the past are made from. */
export interface PastChainDeps {
  /** The list, in failover order; at least one. */
  readonly endpoints: ReadonlyArray<EndpointConfig>;
  /** Builds the rpc decider of a list, which logs through `log`. */
  readonly deciderFor: DeciderFor;
  /** The log. */
  readonly log: Log;
  /** Waits, in milliseconds; tests pass their own. */
  readonly pause?: (ms: number) => Promise<unknown>;
}

/** Builds the rpc decider of a list of the past's providers. */
export type DeciderFor = (
  endpoints: ReadonlyArray<EndpointConfig>,
  log: Log,
) => RpcDecider;

/** How often a provider that is behind is asked how far it has got, in ms. */
const REACH_EVERY_MS = 500;

/** How many times it is asked before the read goes on without it. */
const REACH_TRIES = 20;

/** The tag of the deciders' log lines. */
const TAG = "[rpc] ";

/** The tag of a log line about the providers of the past. */
export const HISTORY_TAG = "[rpc] history: ";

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
export function whyUnusable(endpoint: EndpointStatus | undefined): string {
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
    .map((endpoint) => `${endpoint.name}: ${whyUnusable(endpoint)}.`)
    .join(" ");
  return (
    `The network's past cannot be read right now. ${reasons} Look at the ` +
    "list under Settings, History Providers. If you run the app yourself, " +
    "check this computer's connection too."
  );
}

/**
 * Builds the reads of the chain's past through one list.
 *
 * @param deps - The list, and how its decider is built.
 * @returns The reads. Nothing is asked of a provider until `start` is
 *   called, or a read is made.
 */
export function createPastChain(deps: PastChainDeps): PastChain {
  const pause = deps.pause ?? (async (ms: number) => wait(ms));
  const ending = new AbortController();
  /*- What a read fails with once the list is ended. */
  let why: Error | null = null;
  /*- The newest slot a provider of the list has said it reached: each
      read after it is answered from that slot or a later one. */
  let reached = 0n;
  let checking: Promise<void> | null = null;
  /*- Whether every provider is checked, and not only up to the first
      that passes. */
  let checksAll = false;
  /*- What the decider of an ended list still has to say is of no use to
      whoever reads the log. */
  const decider = deps.deciderFor(
    deps.endpoints,
    throughLog(deps.log, (line) => (why === null ? ofHistory(line) : null)),
  );
  const chain = chainClientFromRpc(decider.rpc, () => {
    const seen = decider.slotFloor();
    return reached > seen ? reached : seen;
  });

  /*- Reads that arrive together share one check. A check no provider
      passed is forgotten, so the next read has them checked again. */
  const ready = async (): Promise<void> => {
    checking ??= (checksAll ? decider.start() : decider.begin()).catch(
      (error: unknown) => {
        checking = null;
        throw error instanceof RpcUnavailableError
          ? new RpcUnavailableError(noneUsable(decider.status().endpoints))
          : error;
      },
    );
    return checking;
  };

  /** Makes a read, once the list is checked. */
  const ask = async <T>(
    read: (until: AbortSignal) => Promise<T>,
    signal?: AbortSignal,
  ): Promise<T> => {
    try {
      await ready();
      return await read(
        signal === undefined
          ? ending.signal
          : AbortSignal.any([ending.signal, signal]),
      );
    } catch (error) {
      throw why ?? error;
    }
  };

  /** Whether the provider in use has got as far as a slot. */
  const hasReached = async (slot: bigint): Promise<boolean> =>
    ask(async (until) => {
      if (reached >= slot) {
        return true;
      }
      const tip = await chain.tip("confirmed", until);
      if (tip.slot < slot) {
        return false;
      }
      reached = slot;
      return true;
    });

  return {
    signatures: async (address, range, signal) =>
      ask(async (until) => chain.signatures(address, range, until), signal),
    transaction: async (signature, signal) =>
      ask(async (until) => chain.transaction(signature, until), signal),
    tip: async (commitment, signal) =>
      ask(async (until) => {
        const tip = await chain.tip(commitment, until);
        /*- The newest slot of one node says nothing of the next: behind
            one address there may be several, a moment apart. A final
            slot is one every node in service has long passed. */
        if (commitment === "finalized" && tip.slot > reached) {
          reached = tip.slot;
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
        `${HISTORY_TAG}${decider.status().current} is still behind slot ` +
          `${slot}: what is read now may lack the newest transactions`,
      );
    },
    ended: ending.signal,
    start: () => {
      checksAll = true;
      ready().catch(() => {
        /*- The decider's own lines have said what is wrong with each. */
        if (why === null) {
          deps.log.warn(
            `${HISTORY_TAG}no provider can be used yet; they are checked ` +
              "again when the past is next read",
          );
        }
      });
    },
    check: async () => ready().catch(() => undefined),
    status: () => decider.status(),
    end: (reason) => {
      why ??= reason;
      ending.abort(why);
      decider.stopWaiting();
    },
  };
}
