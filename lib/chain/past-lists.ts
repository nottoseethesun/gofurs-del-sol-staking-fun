/**
 * The lists of providers through which the chain's past is read now,
 * each with reads of its own (`past-chain.ts`).
 *
 * `rpc.json` gives one list for everyone. A person can set another in
 * the app's Settings, with keys of their own in it. That list is kept in
 * their browser (`lib/config/own-settings.ts`), and comes along with
 * each request that needs the past. So the app may read through several
 * lists at once: one for each browser that has set its own.
 *
 * - **Lists never mix.** What is worked out from the reads of a list is
 *   kept for that list alone (`lib/staking/pasts.ts`). So a provider
 *   that one person added never tells another person anything, and one
 *   person's key is never used for another. Two who set the very same
 *   list, with no key or the same ones, share it.
 * - **The list of `rpc.json` is always open.** It is opened as the app
 *   starts, for everyone who set none.
 * - **Of the others, the most recently used stay open**, up to a set
 *   number. With one too many, the one used longest ago is let go. One
 *   that is being read through goes only when all of them are.
 * - **A list that its person changed is let go at once**, and a read
 *   under way through it is ended, with a word to try again. So a
 *   provider that was taken out is asked nothing more, but for a request
 *   that was on its way as the list changed: it opens the list before
 *   once more, for that one read.
 *
 * A single provider can also be checked before it joins a list.
 *
 * The log names a list by its providers' names. Their addresses, which
 * can hold a key, stay in here.
 *
 * @module
 */
import type { OwnProvider } from "../config/own-settings.ts";
import type { EndpointConfig } from "../config/rpc-settings.ts";
import { throughLog, type Log } from "../log/log.ts";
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
  type DeciderFor,
  type EndingReads,
  type PastChain,
} from "./past-chain.ts";

/** A list of providers, as a person set it; empty when none is set. */
export type OwnList = ReadonlyArray<OwnProvider>;

/** The lists through which the chain's past is read. */
export interface PastLists {
  /**
   * Opens the list of `rpc.json`, and has its providers checked in the
   * background.
   */
  readonly start: () => void;
  /**
   * Does work with the reads through a list, which is opened when it is
   * not open yet.
   */
  readonly use: <T>(
    own: OwnList,
    work: (past: EndingReads) => Promise<T>,
  ) => Promise<T>;
  /** Which provider of a list is in use, and each one's state. */
  readonly status: (own: OwnList) => RpcStatus;
  /**
   * Lets go of a list, once its person has put another in its place.
   * The list of `rpc.json` stays, and so does one that is the same.
   */
  readonly replaced: (before: OwnList, after: OwnList) => void;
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
  /** The providers `rpc.json` lists. */
  readonly settings: ProviderSettings;
  /** How many lists stay open besides the one of `rpc.json`. */
  readonly most: number;
  /** Builds the rpc decider of a list, which logs through `log`. */
  readonly deciderFor: DeciderFor;
  /** The log. */
  readonly log: Log;
  /** Waits, in milliseconds; tests pass their own. */
  readonly pause?: (ms: number) => Promise<unknown>;
}

/** A list that is open. */
interface Open {
  readonly past: PastChain;
  /** How many are reading through it now. */
  uses: number;
}

/** The status of a refusal: what was asked for cannot be done. */
const REFUSED = 422;

/**
 * Tells a list apart from every other, by its providers' names and
 * addresses, in their order. It can hold a key, and is never logged.
 *
 * @param endpoints - The list's endpoints.
 * @returns The list's key.
 */
function keyOf(endpoints: ReadonlyArray<EndpointConfig>): string {
  return JSON.stringify(endpoints.map(({ name, url }) => [name, url]));
}

/**
 * Builds the lists.
 *
 * @param deps - The shipped providers, and how a list is asked.
 * @returns The lists, with none of them open.
 */
export function createPastLists(deps: PastListsDeps): PastLists {
  const { settings, log } = deps;
  /*- The open lists, by their keys, the most recently used last. */
  const lists = new Map<string, Open>();
  /*- The checks of single providers under way: a stop ends them. */
  const trials = new Set<RpcDecider>();
  let stopped = false;

  const askedOf = (own: OwnList): ReadonlyArray<EndpointConfig> =>
    endpointsOf(composeProviders(own, settings));
  const shipped = keyOf(askedOf([]));

  const letGo = (key: string, list: Open): void => {
    lists.delete(key);
    list.past.end(new PastListEndedError());
  };

  /** Lets a list go when there are too many beside the one just opened. */
  const makeRoomFor = (opened: string): void => {
    const others = [...lists].filter(
      ([key]) => key !== shipped && key !== opened,
    );
    const spare = others.find(([, { uses }]) => uses === 0) ?? others[0];
    if (others.length >= deps.most && spare !== undefined) {
      letGo(...spare);
    }
  };

  /** Finds a list, or opens it, and marks it as the last one used. */
  const open = (own: OwnList): Open => {
    const endpoints = askedOf(own);
    const key = keyOf(endpoints);
    const known = lists.get(key);
    if (known !== undefined) {
      lists.delete(key);
      lists.set(key, known);
      return known;
    }
    const past = createPastChain({
      endpoints,
      deciderFor: deps.deciderFor,
      log,
      ...(deps.pause === undefined ? {} : { pause: deps.pause }),
    });
    const list = { past, uses: 0 };
    lists.set(key, list);
    if (stopped) {
      past.end(new RpcStoppedError());
      return list;
    }
    past.start();
    if (key !== shipped) {
      log.info(
        `${HISTORY_TAG}a list of a person's own: ` +
          endpoints.map(({ name }) => name).join(", "),
      );
      makeRoomFor(key);
    }
    return list;
  };

  return {
    start: () => {
      open([]);
    },
    use: async (own, work) => {
      const list = open(own);
      list.uses += 1;
      try {
        return await work(list.past);
      } finally {
        list.uses -= 1;
      }
    },
    status: (own) => open(own).past.status(),
    replaced: (before, after) => {
      const key = keyOf(askedOf(before));
      const list = lists.get(key);
      if (
        list !== undefined &&
        key !== shipped &&
        key !== keyOf(askedOf(after))
      ) {
        letGo(key, list);
      }
    },
    check: async (endpoint, gaveUp) => {
      /*- The check's own lines are left out: the two below say what
          came of it. */
      const trial = deps.deciderFor(
        [endpoint],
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
