/**
 * The list of the providers of the chain's past, in the order the app
 * asks them: the ones `rpc.json` lists (`historyEndpoints`), and the
 * ones the person added.
 *
 * What the person set is a list of names, each with the address or the
 * key that goes with it. Their browser keeps it
 * (`lib/config/own-settings.ts`). This module composes the two into the
 * list the app uses, and works out what the browser is to keep after
 * each change. It reads and writes nothing itself.
 *
 * - **The person's order comes first.** A provider of `rpc.json` that
 *   the person's list does not name follows in the file's own order. So
 *   one that a new version of the app brings is there at once, last. A
 *   name of the person's list that `rpc.json` no longer has stands for
 *   nothing, and so does a name that comes a second time. The list ends
 *   at the most providers it may hold. One of `rpc.json`'s that finds no
 *   room is left out until the person removes another.
 * - **A service that needs a key is listed with or without one.** The
 *   app passes over it until the person gives the key.
 * - **A name stays.** One the person added is called by its host, with
 *   a number when the list has that name already. The name is kept with
 *   it, so it never changes with the order.
 *
 * What a person types can hold a key. So no message repeats it.
 *
 * @module
 */
import type { OwnProvider } from "../config/own-settings.ts";
import {
  LONGEST_ADDRESS,
  MAX_ENDPOINTS,
  isProviderKey,
} from "../config/provider-shape.ts";
import type {
  EndpointConfig,
  HistoryEndpointConfig,
  RpcSettings,
} from "../config/rpc-settings.ts";
import { KEY_SLOT } from "../config/schema.ts";
import { UserError } from "../user-error.ts";

/** Where a provider comes from, and whether it needs a key. */
export type ProviderKind =
  /** One of `rpc.json`'s that needs no key. */
  | "open"
  /** One of `rpc.json`'s that needs the person's own key. */
  | "keyed"
  /** One the person added, by its address. */
  | "own";

/** A provider of the chain's past, in its place in the list. */
export interface Provider {
  /** What the page and the log call it. No other has the same name. */
  readonly name: string;
  /** Where it comes from, and whether it needs a key. */
  readonly kind: ProviderKind;
  /** The service's own page on its keys; `null` when it needs none. */
  readonly keyPage: string | null;
  /** How it is asked; `null` while it lacks the key it needs. */
  readonly endpoint: EndpointConfig | null;
  /** How the person's own list holds it. */
  readonly own: OwnProvider;
}

/** What the list is made from: what `rpc.json` says of the past. */
export type ProviderSettings = Pick<RpcSettings, "historyEndpoints" | "limits">;

/** The status of a refusal: what was asked for cannot be done. */
const REFUSED = 422;

/** The longest name of a host, in characters: what the web's names allow. */
const LONGEST_HOST = 253;

/** What an address looks like, for a message. */
const EXAMPLE = "such as https://rpc.example.com/my-key";

/** What is said of a text that cannot be a provider's address. */
const WHOLE_ADDRESS = `Enter the provider's full https address, ${EXAMPLE}.`;

/** What no one should type anywhere in the app. */
const NEVER_A_SECRET =
  "Never type a wallet's secret key or seed phrase anywhere in this app.";

/**
 * Makes the entry of a provider that `rpc.json` lists.
 *
 * @param listed - The provider, as the file gives it.
 * @param key - The person's key to it, if one is set.
 * @returns The provider.
 */
function shippedProvider(
  listed: HistoryEndpointConfig,
  key: string | undefined,
): Provider {
  const { name, url, keyPage, limits } = listed;
  const asked = (address: string): EndpointConfig => ({
    name,
    url: address,
    limits,
    unservedMethods: new Set(),
  });
  if (keyPage === null) {
    return {
      name,
      kind: "open",
      keyPage,
      endpoint: asked(url),
      own: { name },
    };
  }
  return {
    name,
    kind: "keyed",
    keyPage,
    endpoint: key === undefined ? null : asked(url.replace(KEY_SLOT, key)),
    own: key === undefined ? { name } : { name, key },
  };
}

/**
 * Composes the list.
 *
 * @param own - What the person set, in their order.
 * @param settings - The providers `rpc.json` lists, and the limits of
 *   one that publishes none, which one the person added is held to.
 * @returns The providers, in the order they are asked.
 */
export function composeProviders(
  own: ReadonlyArray<OwnProvider>,
  settings: ProviderSettings,
): ReadonlyArray<Provider> {
  const names = own.map(({ name }) => name);
  const once = own.filter(({ name }, at) => names.indexOf(name) === at);
  const set = once.flatMap((entry): ReadonlyArray<Provider> => {
    const { name, url, key } = entry;
    if (url !== undefined) {
      return [
        {
          name,
          kind: "own",
          keyPage: null,
          endpoint: {
            name,
            url,
            limits: settings.limits,
            unservedMethods: new Set(),
          },
          own: { name, url },
        },
      ];
    }
    return settings.historyEndpoints
      .filter((listed) => listed.name === name)
      .map((listed) => shippedProvider(listed, key));
  });
  const named = new Set(set.map(({ name }) => name));
  return [
    ...set,
    ...settings.historyEndpoints
      .filter(({ name }) => !named.has(name))
      .map((listed) => shippedProvider(listed, undefined)),
  ].slice(0, MAX_ENDPOINTS);
}

/**
 * Lists how the providers are asked.
 *
 * @param providers - The list.
 * @returns The endpoints of those that lack nothing, in the same order.
 */
export function endpointsOf(
  providers: ReadonlyArray<Provider>,
): ReadonlyArray<EndpointConfig> {
  return providers.flatMap(({ endpoint }) =>
    endpoint === null ? [] : [endpoint],
  );
}

/**
 * Finds a provider by its name.
 *
 * @param providers - The list.
 * @param name - The name, as the page sent it.
 * @returns The provider.
 * @throws {UserError} When the list has none of that name.
 */
export function providerNamed(
  providers: ReadonlyArray<Provider>,
  name: string,
): Provider {
  const found = providers.find((provider) => provider.name === name);
  if (found === undefined) {
    throw new UserError(
      "The list has no such provider any more. Open it again to see what " +
        "it holds.",
      404,
    );
  }
  return found;
}

/**
 * Reads the address of a provider, as a person typed or pasted it.
 *
 * @param text - What was typed.
 * @returns The address.
 * @throws {UserError} When it is not a full https address.
 */
export function readAddress(text: string): URL {
  const typed = text.trim();
  if (typed === "" || typed.length > LONGEST_ADDRESS) {
    throw new UserError(WHOLE_ADDRESS, REFUSED);
  }
  if (!URL.canParse(typed)) {
    throw new UserError(
      "That is not a web address. Enter the provider's full https address, " +
        `${EXAMPLE}. ${NEVER_A_SECRET}`,
      REFUSED,
    );
  }
  const address = new URL(typed);
  /*- Written out, an address can be longer than it was typed. */
  if (
    address.href.length > LONGEST_ADDRESS ||
    address.hostname.length > LONGEST_HOST
  ) {
    throw new UserError(WHOLE_ADDRESS, REFUSED);
  }
  if (address.protocol !== "https:") {
    throw new UserError(
      "The address must begin with https, so that no one on the way can " +
        "read or change what the provider answers.",
      REFUSED,
    );
  }
  if (/[{}]/.test(typed)) {
    throw new UserError(
      "The address still has a place for your key in it, in curly brackets. " +
        "Put your key there, without the brackets.",
      REFUSED,
    );
  }
  if (address.username !== "" || address.password !== "") {
    throw new UserError(
      "An address with a user name or a password in it cannot be used. " +
        "Ask the provider for an address that carries a key instead.",
      REFUSED,
    );
  }
  return address;
}

/**
 * Finds the key in an address of a service that needs one.
 *
 * @param address - The address.
 * @param template - The service's address, with `{key}` in it.
 * @returns The key; `null` when the address is not the service's.
 */
export function keyInAddress(address: URL, template: string): string | null {
  const [before = "", after = ""] = template.split(KEY_SLOT);
  const { href } = address;
  if (!href.startsWith(before) || !href.endsWith(after)) {
    return null;
  }
  const key = href.slice(before.length, href.length - after.length);
  return isProviderKey(key) ? key : null;
}

/**
 * Reads a key to a service, as a person typed or pasted it: the key
 * alone, or the whole address the service's page shows, with the key
 * in it.
 *
 * @param text - What was typed.
 * @param service - The service, as `rpc.json` lists it.
 * @returns The key.
 * @throws {UserError} When it is neither.
 */
export function readKey(text: string, service: HistoryEndpointConfig): string {
  const typed = text.trim();
  if (isProviderKey(typed)) {
    return typed;
  }
  const key = URL.canParse(typed)
    ? keyInAddress(new URL(typed), service.url)
    : null;
  if (key === null) {
    throw new UserError(
      `That is not a key to ${service.name}. A key is 8 to 64 letters, ` +
        `digits, dashes and underscores. Copy it from ${service.name}'s ` +
        `page, or copy the whole address that page shows. ${NEVER_A_SECRET}`,
      REFUSED,
    );
  }
  return key;
}

/**
 * Moves a provider to the front.
 *
 * @param providers - The list.
 * @param name - The provider's name.
 * @returns The person's list from then on.
 */
export function withFirst(
  providers: ReadonlyArray<Provider>,
  name: string,
): ReadonlyArray<OwnProvider> {
  const { own } = providerNamed(providers, name);
  return [
    own,
    ...providers
      .filter((provider) => provider.name !== name)
      .map((provider) => provider.own),
  ];
}

/**
 * Sets the key of a service, which keeps its place.
 *
 * @param providers - The list.
 * @param name - The service's name.
 * @param key - The key; `null` to take the key it has away.
 * @returns The person's list from then on.
 */
export function withKey(
  providers: ReadonlyArray<Provider>,
  name: string,
  key: string | null,
): ReadonlyArray<OwnProvider> {
  return providers.map((provider) => {
    if (provider.name !== name) {
      return provider.own;
    }
    return key === null ? { name } : { name, key };
  });
}

/**
 * Refuses one provider more when the list is full.
 *
 * @param providers - The list.
 * @throws {UserError} When it is.
 */
export function requireRoom(providers: ReadonlyArray<Provider>): void {
  if (providers.length >= MAX_ENDPOINTS) {
    throw new UserError(
      `The list holds ${MAX_ENDPOINTS} providers at most. Remove one that ` +
        "you added first.",
      REFUSED,
    );
  }
}

/**
 * Makes the entry of a provider that the person adds.
 *
 * @param providers - The list.
 * @param address - The provider's address.
 * @returns The provider, as the person's list is to hold it: its name is
 *   its host, with a number when the list has that name already.
 * @throws {UserError} When the list is full.
 */
export function newProvider(
  providers: ReadonlyArray<Provider>,
  address: URL,
): OwnProvider {
  requireRoom(providers);
  const taken = new Set(providers.map(({ name }) => name));
  let name = address.host;
  for (let copy = 2; taken.has(name); copy += 1) {
    name = `${address.host} (${copy})`;
  }
  return { name, url: address.href };
}

/**
 * Takes a provider the person added out of the list, or takes away the
 * key of a service that needs one.
 *
 * @param providers - The list.
 * @param name - The provider's name.
 * @returns The person's list from then on.
 * @throws {UserError} When the provider came with the app and has no
 *   key to take away.
 */
export function without(
  providers: ReadonlyArray<Provider>,
  name: string,
): ReadonlyArray<OwnProvider> {
  const { kind } = providerNamed(providers, name);
  if (kind === "open") {
    throw new UserError(
      `${name} comes with the app and stays in the list. Use another one ` +
        "first, and the app asks this one only when the others fail.",
      REFUSED,
    );
  }
  return kind === "keyed"
    ? withKey(providers, name, null)
    : providers
        .filter((provider) => provider.name !== name)
        .map((provider) => provider.own);
}
