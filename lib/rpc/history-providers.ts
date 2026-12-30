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
 *   without a check.
 * - **A check takes only so long.** Past its limit it is ended, and the
 *   provider is refused.
 * - **How the providers of a person's own list stand is found out for
 *   the request that asks.** The app holds such a list, and what it knows
 *   of its providers, only while a request brings it
 *   (`lib/chain/past-lists.ts`). So a view of it says "unchecked" of
 *   each, unless the request has them checked.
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
  /**
   * A person's list, and how each provider stands as far as is known,
   * with nothing asked of them.
   */
  readonly view: (own: OwnList) => HistoryProvidersView;
  /**
   * That, once the providers of a list of the person's own have been
   * checked, in order, until one can be used.
   *
   * @param own - The person's list.
   * @param over - Aborts when the request is over.
   */
  readonly checked: (
    own: OwnList,
    over: AbortSignal,
  ) => Promise<HistoryProvidersView>;
  /**
   * Puts a provider in front, by its address: a new one once it has
   * passed its check, and one that is listed already in its new place.
   * The address of a service that needs a key, with a key in it, sets
   * that service's key.
   *
   * @param own - The person's list.
   * @param address - The address, as the person typed it.
   * @param over - Aborts when the request is over.
   * @throws {UserError} When it is refused; nothing is changed then.
   */
  readonly add: (
    own: OwnList,
    address: string,
    over: AbortSignal,
  ) => Promise<ProvidersChange>;
  /**
   * Sets the person's key to a service that needs one, once the
   * service has passed its check with it. The service keeps its place.
   *
   * @param own - The person's list.
   * @param name - The service.
   * @param key - The key, as the person typed it.
   * @param over - Aborts when the request is over.
   * @throws {UserError} When it is refused; nothing is changed then.
   */
  readonly setKey: (
    own: OwnList,
    name: string,
    key: string,
    over: AbortSignal,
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
    readonly status: (own: OwnList) => RpcStatus | null;
    readonly checked: (own: OwnList, over: AbortSignal) => Promise<RpcStatus>;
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

/** A change that adds a provider or a key, before its check. */
interface Planned {
  /** The person's list with it. */
  readonly own: OwnList;
  /** The provider that must pass its check first. */
  readonly toCheck: string;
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

  /** A list as its person sees it; `null` for one of unknown standing. */
  const viewFrom = (
    own: OwnList,
    status: RpcStatus | null,
  ): HistoryProvidersView => ({
    providers: composeProviders(own, settings).map((provider) =>
      viewOf(provider, status?.endpoints ?? []),
    ),
    holdRemainingMs: status?.holdRemainingMs ?? 0,
  });
  const view = (own: OwnList): HistoryProvidersView =>
    viewFrom(own, lists.status(own));

  /** Checks a provider of a list that is not in use yet. */
  const check = async (
    own: OwnList,
    name: string,
    over: AbortSignal,
  ): Promise<void> => {
    const { endpoint } = providerNamed(composeProviders(own, settings), name);
    if (endpoint === null) {
      throw new UserError(`${name} needs your key first.`, REFUSED);
    }
    const tooLong = new AbortController();
    const timer = setTimeout(() => {
      tooLong.abort();
    }, deps.checkMs);
    try {
      await lists.check(endpoint, AbortSignal.any([tooLong.signal, over]));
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

  /** What came of a change: the new list, and how it stands. */
  const changed = (own: OwnList): ProvidersChange => ({ own, view: view(own) });

  return {
    view,
    checked: async (own, over) => viewFrom(own, await lists.checked(own, over)),
    add: async (before, text, over) => {
      const { own, toCheck } = plannedAdd(
        composeProviders(before, settings),
        readAddress(text),
        settings,
      );
      await check(own, toCheck, over);
      return changed(own);
    },
    setKey: async (before, name, text, over) => {
      const service = settings.historyEndpoints.find(
        (listed) => listed.name === name && listed.keyPage !== null,
      );
      if (service === undefined) {
        throw new UserError("That provider takes no key.", REFUSED);
      }
      const own = withKey(
        composeProviders(before, settings),
        name,
        readKey(text, service),
      );
      await check(own, name, over);
      return changed(own);
    },
    setOrder: async (own, names) =>
      changed(
        ranked(composeProviders(own, settings), names).map(
          (provider) => provider.own,
        ),
      ),
    remove: async (own, name) =>
      changed(without(composeProviders(own, settings), name)),
  };
}
