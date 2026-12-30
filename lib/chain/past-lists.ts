/**
 * The lists of providers through which the chain's past is read, each
 * with reads of its own (`past-chain.ts`).
 *
 * `rpc.json` gives one list, for each request that brings none. It is the
 * one the app shows before a person has set another. A person can set
 * their own in the app's Settings, with keys of their own in it. That
 * list is kept in their browser (`lib/config/own-settings.ts`), and comes
 * along with each request that needs the past.
 *
 * - **A list that a request brings is here for that request alone.** It
 *   is let go as soon as the request is over: answered, out of time, or
 *   left by its browser. Its addresses, its keys and what its providers
 *   told go with it, and a read under way through it is ended.
 * - **Requests that bring the very same list at one time share it.** So
 *   its providers are checked once and have one pace, and one request can
 *   tell how far the read of another has got. The list goes with the last
 *   of them.
 * - **Lists never mix.** What is worked out from the reads of a list is
 *   held for that list alone (`lib/staking/pasts.ts`), and so is what is
 *   known of its providers. A provider that a person named may say
 *   anything, and no one else is told it.
 * - **The list of `rpc.json` is always open.** It is opened as the app
 *   starts. The turns at its providers, and the rests they ask for, count
 *   for every list that has them too, since a provider's limits count the
 *   requests of this computer (`lib/rpc/endpoint-records.ts`).
 *
 * A single provider can also be checked before it joins a list, a few of
 * them at a time.
 *
 * The log names a list by its providers' names. Their addresses, which
 * can hold a key, stay in the list's own endpoints. A list that a request
 * brought is opened again and again, so what goes well with it is logged
 * only when every small step is asked for.
 *
 * `spec/settings.pml` checks that such a list is let go with the last
 * request that brought it, and not before, in every order of events.
 *
 * @module
 */
import type { OwnProvider } from "../config/own-settings.ts";
import type { EndpointConfig, RpcSettings } from "../config/rpc-settings.ts";
import { throughLog, type Log } from "../log/log.ts";
import {
  createEndpointRecords,
  recordsBeside,
  type EndpointRecords,
} from "../rpc/endpoint-records.ts";
import { endpointId } from "../rpc/endpoint.ts";
import { systemClock, type QueueClock } from "../rpc/lanes.ts";
import {
  composeProviders,
  endpointsOf,
  type ProviderSettings,
} from "../rpc/provider-list.ts";
import type { RpcDecider, RpcStatus } from "../rpc/rpc-decider.ts";
import {
  PastListEndedError,
  RpcStoppedError,
  RpcUnavailableError,
} from "../rpc/rpc-errors.ts";
import { UserError } from "../user-error.ts";
import {
  HISTORY_TAG,
  createPastChain,
  whyUnusable,
  type EndingReads,
  type PastChain,
} from "./past-chain.ts";

/**
 * A list of providers, as a request brings it; empty when its person has
 * set none.
 */
export type OwnList = ReadonlyArray<OwnProvider>;

/** The lists through which the chain's past is read. */
export interface PastLists {
  /**
   * Opens the list of `rpc.json`, and has its providers checked in the
   * background.
   */
  readonly start: () => void;
  /**
   * Does the work of a request with the reads through its list.
   *
   * @param own - The list the request brought.
   * @param over - Aborts when the request is over before the work is.
   * @param work - The work. Its reads through a list that a request
   *   brought fail once no request needs that list any more.
   * @returns What the work gives.
   */
  readonly use: <T>(
    own: OwnList,
    over: AbortSignal,
    work: (past: EndingReads) => Promise<T>,
  ) => Promise<T>;
  /**
   * How the providers of a list stand, as far as is known, with nothing
   * asked of them; `null` for a list that is not open now.
   */
  readonly status: (own: OwnList) => RpcStatus | null;
  /**
   * How the providers of a request's list stand. Those of a list that the
   * request brought are checked for it, in order, until one can be used.
   *
   * @param own - The list the request brought.
   * @param over - Aborts when the request is over, or has waited long
   *   enough.
   * @returns How they stand, as far as was found out by then.
   */
  readonly checked: (own: OwnList, over: AbortSignal) => Promise<RpcStatus>;
  /**
   * Checks one provider that is not in a list yet.
   *
   * @param endpoint - The provider.
   * @param gaveUp - Ends the check early.
   * @throws {UserError} When it cannot be used, with the reason.
   */
  readonly check: (
    endpoint: EndpointConfig,
    gaveUp: AbortSignal,
  ) => Promise<void>;
  /** Ends every read and every check, for a shutdown. */
  readonly stopWaiting: () => void;
}

/** What the lists are made from. */
export interface PastListsDeps {
  /** The providers `rpc.json` lists, and how a request is paced. */
  readonly settings: ProviderSettings & Pick<RpcSettings, "requests">;
  /**
   * Builds the rpc decider of a list, or of a check, which notes what it
   * finds in `records`, and logs through `log`.
   */
  readonly deciderFor: (
    endpoints: ReadonlyArray<EndpointConfig>,
    records: EndpointRecords,
    log: Log,
  ) => RpcDecider;
  /** The log. */
  readonly log: Log;
  /** The clock and timers; tests pass their own. */
  readonly clock?: QueueClock;
  /** Waits, in milliseconds; tests pass their own. */
  readonly pause?: (ms: number) => Promise<unknown>;
}

/** A list that is open. */
interface Open {
  readonly past: PastChain;
  /** Whether it is the list of `rpc.json`, which stays open. */
  readonly isShipped: boolean;
  /** How many requests that use it are under way. */
  uses: number;
}

/** The status of a refusal: what was asked for cannot be done. */
const REFUSED = 422;

/** The status of an answer that says to try again in a moment. */
const BUSY = 503;

/** How many providers are checked at once, whoever asked for it. */
const CHECKS_AT_ONCE = 8;

/**
 * Tells a list apart from every other, by its providers' names and ids,
 * in their order. An id is a hash, so nothing here holds a key.
 *
 * @param endpoints - The list's endpoints.
 * @returns What the list is held under.
 */
function keyOf(endpoints: ReadonlyArray<EndpointConfig>): string {
  return JSON.stringify(
    endpoints.map(({ name, url }) => [name, endpointId(url)]),
  );
}

/**
 * Builds the lists.
 *
 * @param deps - The shipped providers, and how a list is asked.
 * @returns The lists, with none of them open.
 */
export function createPastLists(deps: PastListsDeps): PastLists {
  const { settings, log } = deps;
  const askedOf = (own: OwnList): ReadonlyArray<EndpointConfig> =>
    endpointsOf(composeProviders(own, settings));
  const shipped = askedOf([]);
  const shippedKey = keyOf(shipped);
  const shippedIds = new Set(shipped.map(({ url }) => endpointId(url)));
  const records = createEndpointRecords(
    deps.clock ?? systemClock(),
    settings.requests,
  );
  /*- What is known of the providers of one list that a request brought,
      or of one check. It goes with the list, or with the check. */
  const recordsApart = (): EndpointRecords =>
    recordsBeside(records, settings.requests, (id) => shippedIds.has(id));
  /*- The open lists, by their keys. */
  const lists = new Map<string, Open>();
  /*- The checks of single providers under way: a stop ends them. */
  const trials = new Set<RpcDecider>();
  let stopped = false;

  /** Finds a list, or opens it. */
  const open = (
    key: string,
    endpoints: ReadonlyArray<EndpointConfig>,
  ): Open => {
    const known = lists.get(key);
    if (known !== undefined) {
      return known;
    }
    const isShipped = key === shippedKey;
    const found = isShipped ? records : recordsApart();
    const past = createPastChain({
      endpoints,
      deciderFor: (providers, say) => deps.deciderFor(providers, found, say),
      log: isShipped ? log : { ...log, info: log.verbose },
      ...(deps.pause === undefined ? {} : { pause: deps.pause }),
    });
    const list: Open = { past, isShipped, uses: 0 };
    lists.set(key, list);
    if (stopped) {
      past.end(new RpcStoppedError());
    }
    return list;
  };

  /**
   * Does the work of a request with its list. The request leaves the list
   * once: when the work is done, or before that when the request is over.
   * A list that requests brought is let go as the last of them leaves it.
   */
  const through = async <T>(
    own: OwnList,
    over: AbortSignal,
    work: (list: Open) => Promise<T>,
  ): Promise<T> => {
    const endpoints = askedOf(own);
    const key = keyOf(endpoints);
    const list = open(key, endpoints);
    let hasLeft = false;
    const leave = (): void => {
      if (hasLeft) {
        return;
      }
      hasLeft = true;
      list.uses -= 1;
      if (list.uses === 0 && !list.isShipped) {
        lists.delete(key);
        list.past.end(new PastListEndedError());
      }
    };
    list.uses += 1;
    over.addEventListener("abort", leave, { once: true });
    try {
      if (over.aborted) {
        throw new PastListEndedError();
      }
      return await work(list);
    } finally {
      over.removeEventListener("abort", leave);
      leave();
    }
  };

  return {
    start: () => {
      open(shippedKey, shipped).past.start();
    },
    use: async (own, over, work) =>
      through(own, over, async ({ past }) => work(past)),
    status: (own) => lists.get(keyOf(askedOf(own)))?.past.status() ?? null,
    checked: async (own, over) =>
      through(own, over, async ({ past, isShipped }) => {
        /*- Those of `rpc.json` are checked as the app starts, and as they
            are read from. */
        if (!isShipped) {
          await past.check();
        }
        return past.status();
      }),
    check: async (endpoint, gaveUp) => {
      if (trials.size >= CHECKS_AT_ONCE) {
        throw new UserError(
          "The app is checking other history providers right now. Try again " +
            "in a moment. Nothing was changed.",
          BUSY,
        );
      }
      /*- The check's own lines are left out: the two below say what
          came of it. */
      const trial = deps.deciderFor(
        [endpoint],
        recordsApart(),
        throughLog(log, () => null),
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
        log.info(`${HISTORY_TAG}${endpoint.name} passed its check`);
      } catch (error) {
        if (!(error instanceof RpcUnavailableError)) {
          throw error;
        }
        const reason = whyUnusable(trial.status().endpoints[0]);
        log.warn(`${HISTORY_TAG}${endpoint.name} failed its check: ${reason}`);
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
    stopWaiting: () => {
      stopped = true;
      for (const { past } of lists.values()) {
        past.end(new RpcStoppedError());
      }
      for (const trial of trials) {
        trial.stopWaiting();
      }
    },
  };
}
