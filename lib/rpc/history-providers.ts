/**
 * The providers of the chain's past, as a person sees and changes them
 * in the app's Settings: History Providers.
 *
 * The list itself is composed in `provider-list.ts`. This module makes
 * its changes: it checks a provider that is new or has a new key, saves
 * the list, and puts it in force (`lib/chain/past-chain.ts`).
 *
 * - **A provider is checked before it is added**, and so is a key. One
 *   that cannot be used is refused, with the reason, and nothing is
 *   changed. Moving a provider to the front, or taking one out, is done
 *   without a check: the list's providers are checked in the
 *   background then, and the page shows how each one stands.
 * - **A check takes only so long.** Past its limit it is ended, and the
 *   provider is refused.
 * - **A list is saved before it is put in force.** When it cannot be
 *   saved, the list before it stays.
 * - **One change at a time.** Each starts from the list the one before
 *   it left (`lib/one-at-a-time.ts`).
 *
 * The page gets each provider's name, and never its address or its
 * key: either can let another person use the service.
 *
 * @module
 */
import type { EndpointConfig } from "../config/rpc-settings.ts";
import type { SavedProvider } from "../config/saved-settings.ts";
import { oneAtATime } from "../one-at-a-time.ts";
import { UserError } from "../user-error.ts";
import {
  composeProviders,
  endpointsOf,
  keyInAddress,
  newProvider,
  providerNamed,
  readAddress,
  readKey,
  requireRoom,
  withFirst,
  withKey,
  without,
  type Provider,
  type ProviderKind,
  type ProviderSettings,
} from "./provider-list.ts";
import type { RpcStatus } from "./rpc-decider.ts";
import { RpcStoppedError } from "./rpc-errors.ts";
import type { EndpointStatus } from "./selection.ts";

/** A provider, as the page shows it. */
export interface HistoryProviderView {
  /** Its name, by which the page asks for a change of it. */
  readonly name: string;
  /** Where it comes from, and whether it needs a key. */
  readonly kind: ProviderKind;
  /** The service's own page on its keys; `null` when it needs none. */
  readonly keyPage: string | null;
  /** Where it stands. */
  readonly state: EndpointStatus["state"] | "needs a key";
  /**
   * What was found wrong when it was last asked. It is said of one that
   * is down, and of the one in use while that one fails; else `null`.
   */
  readonly why: string | null;
}

/** The providers of the chain's past, as the page shows them. */
export interface HistoryProvidersView {
  /** Each provider, in the order they are asked. */
  readonly providers: ReadonlyArray<HistoryProviderView>;
  /** How long until they are tried again, once all failed; else 0. */
  readonly holdRemainingMs: number;
}

/** The list of the providers of the chain's past, and its changes. */
export interface HistoryProviders {
  /** The list, and how each provider stands. */
  readonly view: () => HistoryProvidersView;
  /**
   * Puts a provider in front, by its address: a new one once it has
   * passed its check, and one that is listed already in its new place.
   * The address of a service that needs a key, with a key in it, sets
   * that service's key.
   *
   * @throws {UserError} When it is refused; nothing is changed then.
   */
  readonly add: (address: string) => Promise<HistoryProvidersView>;
  /**
   * Sets the person's key to a service that needs one, once the
   * service has passed its check with it. The service keeps its place.
   *
   * @throws {UserError} When it is refused; nothing is changed then.
   */
  readonly setKey: (name: string, key: string) => Promise<HistoryProvidersView>;
  /** Moves a listed provider to the front. */
  readonly useFirst: (name: string) => Promise<HistoryProvidersView>;
  /**
   * Takes out a provider the person added, or the key of a service
   * that needs one.
   */
  readonly remove: (name: string) => Promise<HistoryProvidersView>;
  /** Resolves once every change asked for so far has ended. */
  readonly idle: () => Promise<void>;
}

/** What the list's changes use. */
export interface HistoryProvidersDeps {
  /** What `rpc.json` says of the providers. */
  readonly settings: ProviderSettings;
  /** What the person set before. */
  readonly saved: ReadonlyArray<SavedProvider>;
  /** Saves what the person set. */
  readonly save: (providers: ReadonlyArray<SavedProvider>) => Promise<void>;
  /** How long the check of one provider may take, in milliseconds. */
  readonly checkMs: number;
  /** The reads the list is for (`lib/chain/past-chain.ts`). */
  readonly past: {
    readonly check: (
      endpoint: EndpointConfig,
      gaveUp: AbortSignal,
    ) => Promise<void>;
    readonly use: (endpoints: ReadonlyArray<EndpointConfig>) => void;
    readonly status: () => RpcStatus;
  };
}

/** The status of a refusal: what was asked for cannot be done. */
const REFUSED = 422;

/**
 * Says how a provider stands.
 *
 * @param provider - The provider.
 * @param endpoints - The state of each provider that lacks nothing.
 * @returns What the page shows of it.
 */
function viewOf(
  provider: Provider,
  endpoints: ReadonlyArray<EndpointStatus>,
): HistoryProviderView {
  const { name, kind, keyPage, endpoint } = provider;
  if (endpoint === null) {
    return { name, kind, keyPage, state: "needs a key", why: null };
  }
  const found = endpoints.find((status) => status.name === name);
  return {
    name,
    kind,
    keyPage,
    state: found?.state ?? "unchecked",
    why: found?.why ?? null,
  };
}

/**
 * Finds the listed service an address belongs to, and the key in it.
 *
 * @param address - The address.
 * @param settings - The services, as `rpc.json` lists them.
 * @returns The service's name and the key; `null` when the address is
 *   none of theirs.
 */
function serviceOf(
  address: URL,
  settings: ProviderSettings,
): { readonly name: string; readonly key: string } | null {
  for (const { name, url, keyPage } of settings.historyEndpoints) {
    const key = keyPage === null ? null : keyInAddress(address, url);
    if (key !== null) {
      return { name, key };
    }
  }
  return null;
}

/**
 * Opens the list of the providers of the chain's past.
 *
 * @param deps - The shipped providers, what the person set, and the
 *   reads the list is for, which already go by that list.
 * @returns The list and its changes.
 */
export function createHistoryProviders(
  deps: HistoryProvidersDeps,
): HistoryProviders {
  const { settings, past } = deps;
  const queue = oneAtATime();
  let list = composeProviders(deps.saved, settings);

  const view = (): HistoryProvidersView => {
    const { endpoints, holdRemainingMs } = past.status();
    return {
      providers: list.map((provider) => viewOf(provider, endpoints)),
      holdRemainingMs,
    };
  };

  /** Checks a provider of a list that is not in force yet. */
  const check = async (
    providers: ReadonlyArray<Provider>,
    name: string,
  ): Promise<void> => {
    const { endpoint } = providerNamed(providers, name);
    if (endpoint === null) {
      throw new UserError(`${name} needs your key first.`, REFUSED);
    }
    const tooLong = new AbortController();
    const timer = setTimeout(() => {
      tooLong.abort();
    }, deps.checkMs);
    try {
      await past.check(endpoint, tooLong.signal);
    } catch (error) {
      throw tooLong.signal.aborted && error instanceof RpcStoppedError
        ? new UserError(
            `${name} took too long to answer, so it cannot be used now. ` +
              "Nothing was changed.",
            REFUSED,
          )
        : error;
    } finally {
      clearTimeout(timer);
    }
  };

  /**
   * Makes a change: works out the new list, has a provider checked if
   * the change names one, saves the list and puts it in force.
   */
  const change = async (
    work: (providers: ReadonlyArray<Provider>) => {
      readonly saved: ReadonlyArray<SavedProvider>;
      readonly toCheck: string | null;
    },
  ): Promise<HistoryProvidersView> =>
    queue.run(async () => {
      const { saved, toCheck } = work(list);
      const next = composeProviders(saved, settings);
      if (toCheck !== null) {
        await check(next, toCheck);
      }
      await deps.save(saved);
      list = next;
      past.use(endpointsOf(next));
      return view();
    });

  return {
    view,
    add: async (text) => {
      const address = readAddress(text);
      return change((providers) => {
        const service = serviceOf(address, settings);
        if (service !== null) {
          if (!providers.some(({ name }) => name === service.name)) {
            requireRoom(providers);
          }
          const keyed = composeProviders(
            withKey(providers, service.name, service.key),
            settings,
          );
          return {
            saved: withFirst(keyed, service.name),
            toCheck: service.name,
          };
        }
        const listed = providers.find(
          ({ endpoint }) =>
            endpoint !== null && new URL(endpoint.url).href === address.href,
        );
        if (listed !== undefined) {
          return {
            saved: withFirst(providers, listed.name),
            toCheck: listed.name,
          };
        }
        const added = newProvider(providers, address);
        return {
          saved: [added, ...providers.map(({ saved }) => saved)],
          toCheck: added.name,
        };
      });
    },
    setKey: async (name, text) => {
      const service = settings.historyEndpoints.find(
        (listed) => listed.name === name && listed.keyPage !== null,
      );
      if (service === undefined) {
        throw new UserError("That provider takes no key.", REFUSED);
      }
      const key = readKey(text, service);
      return change((providers) => ({
        saved: withKey(providers, name, key),
        toCheck: name,
      }));
    },
    useFirst: async (name) =>
      change((providers) => {
        if (providerNamed(providers, name).endpoint === null) {
          throw new UserError(`${name} needs your key first.`, REFUSED);
        }
        return { saved: withFirst(providers, name), toCheck: null };
      }),
    remove: async (name) =>
      change((providers) => ({
        saved: without(providers, name),
        toCheck: null,
      })),
    idle: queue.idle,
  };
}
