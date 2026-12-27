/**
 * The providers of the chain's past, as a person sees and changes them
 * in the app's Settings: History Providers.
 *
 * The list is the person's own, and their browser keeps it
 * (`lib/config/own-settings.ts`). It comes along with each request, and
 * nothing of it is kept here. This module shows how its providers stand,
 * and makes its changes: it works out the new list (`provider-list.ts`),
 * checks a provider that is new or has a new key, and hands the new list
 * back for the browser to keep.
 *
 * - **A provider is checked before it is added**, and so is a key. One
 *   that cannot be used is refused, with the reason, and nothing is
 *   changed. Another order, or a provider taken out, is a change
 *   without a check: the list's providers are checked in the
 *   background then, and the person sees how each one stands.
 * - **A check takes only so long.** Past its limit it is ended, and the
 *   provider is refused.
 * - **The new list takes over at once.** The list before it is let go,
 *   and what is read through it is ended (`lib/chain/past-lists.ts`).
 *
 * A view has each provider's name, and never its address or its key:
 * either can let another person use the service. Only the list that is
 * handed back for keeping holds them, to the browser that sent them.
 *
 * @module
 */
import type { OwnProvider } from "../config/own-settings.ts";
import type { EndpointConfig } from "../config/rpc-settings.ts";
import { UserError } from "../user-error.ts";
import {
  composeProviders,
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
import { ranked } from "./ranked.ts";
import type { RpcStatus } from "./rpc-decider.ts";
import { RpcStoppedError } from "./rpc-errors.ts";
import type { EndpointStatus } from "./selection.ts";

/** A provider, as the person sees it. */
export interface HistoryProviderView {
  /** Its name, by which a change of it is asked for. */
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

/** The providers of the chain's past, as the person sees them. */
export interface HistoryProvidersView {
  /** Each provider, in the order they are asked. */
  readonly providers: ReadonlyArray<HistoryProviderView>;
  /** How long until they are tried again, once all failed; else 0. */
  readonly holdRemainingMs: number;
}

/** What came of a change of the list. */
export interface ProvidersChange {
  /**
   * The person's list from now on, for their browser to keep. It can
   * hold addresses and keys.
   */
  readonly own: ReadonlyArray<OwnProvider>;
  /** That list, as the person sees it. */
  readonly view: HistoryProvidersView;
}

/** A person's list of the providers of the chain's past. */
type OwnList = ReadonlyArray<OwnProvider>;

/** The providers of the chain's past, and the changes of a list. */
export interface HistoryProviders {
  /** A person's list, and how each provider stands. */
  readonly view: (own: OwnList) => HistoryProvidersView;
  /**
   * Puts a provider in front, by its address: a new one once it has
   * passed its check, and one that is listed already in its new place.
   * The address of a service that needs a key, with a key in it, sets
   * that service's key.
   *
   * @throws {UserError} When it is refused; nothing is changed then.
   */
  readonly add: (own: OwnList, address: string) => Promise<ProvidersChange>;
  /**
   * Sets the person's key to a service that needs one, once the
   * service has passed its check with it. The service keeps its place.
   *
   * @throws {UserError} When it is refused; nothing is changed then.
   */
  readonly setKey: (
    own: OwnList,
    name: string,
    key: string,
  ) => Promise<ProvidersChange>;
  /**
   * Puts the listed providers into another order: the ones named, and
   * then any others, as they stood. One that needs a key has its place
   * too, and is asked once it has the key.
   */
  readonly setOrder: (
    own: OwnList,
    names: ReadonlyArray<string>,
  ) => Promise<ProvidersChange>;
  /**
   * Takes out a provider the person added, or the key of a service
   * that needs one.
   */
  readonly remove: (own: OwnList, name: string) => Promise<ProvidersChange>;
}

/** What the view and the changes use. */
export interface HistoryProvidersDeps {
  /** What `rpc.json` says of the providers. */
  readonly settings: ProviderSettings;
  /** How long the check of one provider may take, in milliseconds. */
  readonly checkMs: number;
  /** The lists that are read through (`lib/chain/past-lists.ts`). */
  readonly lists: {
    readonly status: (own: OwnList) => RpcStatus;
    readonly replaced: (before: OwnList, after: OwnList) => void;
    readonly check: (
      endpoint: EndpointConfig,
      gaveUp: AbortSignal,
    ) => Promise<void>;
  };
}

/** The status of a refusal: what was asked for cannot be done. */
const REFUSED = 422;

/**
 * Says how a provider stands.
 *
 * @param provider - The provider.
 * @param endpoints - The state of each provider that lacks nothing.
 * @returns What the person sees of it.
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

/** A change, worked out but not made yet. */
interface Planned {
  /** The person's list with it. */
  readonly own: OwnList;
  /** The provider that must pass its check first; `null` for none. */
  readonly toCheck: string | null;
}

/**
 * Works out the list with a provider added in front.
 *
 * @param providers - The list as it is.
 * @param address - The provider's address.
 * @param settings - The services, as `rpc.json` lists them.
 * @returns The change.
 * @throws {UserError} When the list is full.
 */
function plannedAdd(
  providers: ReadonlyArray<Provider>,
  address: URL,
  settings: ProviderSettings,
): Planned {
  const service = serviceOf(address, settings);
  if (service !== null) {
    if (!providers.some(({ name }) => name === service.name)) {
      requireRoom(providers);
    }
    const keyed = composeProviders(
      withKey(providers, service.name, service.key),
      settings,
    );
    return { own: withFirst(keyed, service.name), toCheck: service.name };
  }
  const listed = providers.find(
    ({ endpoint }) =>
      endpoint !== null && new URL(endpoint.url).href === address.href,
  );
  if (listed !== undefined) {
    return { own: withFirst(providers, listed.name), toCheck: listed.name };
  }
  const added = newProvider(providers, address);
  return {
    own: [added, ...providers.map(({ own }) => own)],
    toCheck: added.name,
  };
}

/**
 * Builds the view and the changes of the providers of the chain's past.
 *
 * @param deps - The shipped providers, and the lists that are read
 *   through.
 * @returns The view and the changes. They hold no list themselves.
 */
export function createHistoryProviders(
  deps: HistoryProvidersDeps,
): HistoryProviders {
  const { settings, lists } = deps;

  const view = (own: OwnList): HistoryProvidersView => {
    const { endpoints, holdRemainingMs } = lists.status(own);
    return {
      providers: composeProviders(own, settings).map((provider) =>
        viewOf(provider, endpoints),
      ),
      holdRemainingMs,
    };
  };

  /** Checks a provider of a list that is not in use yet. */
  const check = async (own: OwnList, name: string): Promise<void> => {
    const { endpoint } = providerNamed(composeProviders(own, settings), name);
    if (endpoint === null) {
      throw new UserError(`${name} needs your key first.`, REFUSED);
    }
    const tooLong = new AbortController();
    const timer = setTimeout(() => {
      tooLong.abort();
    }, deps.checkMs);
    try {
      await lists.check(endpoint, tooLong.signal);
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
   * the change names one, and lets go of the list before it.
   */
  const change = async (
    before: OwnList,
    plan: (providers: ReadonlyArray<Provider>) => Planned,
  ): Promise<ProvidersChange> => {
    const { own, toCheck } = plan(composeProviders(before, settings));
    if (toCheck !== null) {
      await check(own, toCheck);
    }
    lists.replaced(before, own);
    return { own, view: view(own) };
  };

  return {
    view,
    add: async (own, text) => {
      const address = readAddress(text);
      return change(own, (providers) =>
        plannedAdd(providers, address, settings),
      );
    },
    setKey: async (own, name, text) => {
      const service = settings.historyEndpoints.find(
        (listed) => listed.name === name && listed.keyPage !== null,
      );
      if (service === undefined) {
        throw new UserError("That provider takes no key.", REFUSED);
      }
      const key = readKey(text, service);
      return change(own, (providers) => ({
        own: withKey(providers, name, key),
        toCheck: name,
      }));
    },
    setOrder: async (own, names) =>
      change(own, (providers) => ({
        own: ranked(providers, names).map((provider) => provider.own),
        toCheck: null,
      })),
    remove: async (own, name) =>
      change(own, (providers) => ({
        own: without(providers, name),
        toCheck: null,
      })),
  };
}
