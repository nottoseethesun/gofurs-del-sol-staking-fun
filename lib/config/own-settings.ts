/**
 * What a person sets in the app's Settings menu: how often the prices
 * in US dollars are asked for, the order in which the app asks its rpc
 * endpoints, and the providers of the chain's past, with the keys to
 * those that need one.
 *
 * The settings a client starts with are the server's: the files in
 * `config/`, whose values are built into the client
 * (`client-settings.ts`). What the person sets is kept in their own
 * browser (`app/staking/ui/local-settings.ts`), and takes precedence.
 * What is not set there was never set, or was cleared.
 *
 * The server keeps none of it. The client sends it along with each
 * request whose answer goes by it, in the request's body, never in its
 * address: a key must not get into a log on the way. The server checks
 * it there against a JSON Schema of the same shape
 * (`lib/staking/api-schema.ts`).
 *
 * This module runs in the browser too. So it checks by hand what the
 * browser kept, and imports nothing that a browser cannot run.
 *
 * @module
 */
import {
  LONGEST_ADDRESS,
  LONGEST_NAME,
  MAX_ENDPOINTS,
  isEndpointUrl,
  isProviderKey,
} from "./provider-shape.ts";

/** One provider of the chain's past, as a person set it. */
export interface OwnProvider {
  /**
   * Its name: the one `rpc.json` gives it or, for one the person
   * added, the one it was given then.
   */
  readonly name: string;
  /** Its https address, when the person added it. It can hold a key. */
  readonly url?: string;
  /** The person's key, for one of `rpc.json`'s that needs a key. */
  readonly key?: string;
}

/** What is set. What was never set is missing. */
export interface OwnSettings {
  /** How often the prices in US dollars are asked for, in minutes. */
  readonly usdPriceMinutes?: number;
  /** The names of the rpc endpoints, in the person's own order. */
  readonly rpcOrder?: ReadonlyArray<string>;
  /** The providers of the chain's past, in the person's own order. */
  readonly historyProviders?: ReadonlyArray<OwnProvider>;
}

/** How often the prices are asked for, and what a person can pick. */
export interface PriceChoices {
  /** The minutes from one asking to the next, unless a person picks. */
  readonly updateMinutes: number;
  /** The minutes a person can pick from. */
  readonly updateChoices: ReadonlyArray<number>;
}

/** The most minutes from one asking for the prices to the next. */
export const MOST_MINUTES = 1_440;

/**
 * The most bytes the settings take in a request's body: a full list of
 * providers, each with the longest address and the longest name, and a
 * full order of the longest names.
 */
export const OWN_SETTINGS_BYTES = 40 * 1_024;

/**
 * Tells whether a value is an object with no keys but the ones named.
 *
 * @param value - The value.
 * @param keys - The keys it may have.
 * @returns Whether it is.
 */
function isObjectOf(
  value: unknown,
  keys: ReadonlyArray<string>,
): value is Readonly<Record<string, unknown>> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.keys(value).every((key) => keys.includes(key))
  );
}

/**
 * Tells whether a value is the name of an endpoint or a provider.
 *
 * @param value - The value.
 * @returns Whether it is a text, neither empty nor too long.
 */
function isName(value: unknown): value is string {
  return (
    typeof value === "string" && value !== "" && value.length <= LONGEST_NAME
  );
}

/**
 * Tells whether each item of a list stands in it once.
 *
 * @param items - The list.
 * @returns Whether none comes a second time.
 */
function isEachOnce(items: ReadonlyArray<string>): boolean {
  return new Set(items).size === items.length;
}

/**
 * Tells whether a value is an order of the rpc endpoints as a person set
 * it.
 *
 * @param value - The value.
 * @returns Whether it is a list of names: not too long, and none twice.
 */
function isOrder(value: unknown): value is ReadonlyArray<string> {
  return (
    Array.isArray(value) &&
    value.length <= MAX_ENDPOINTS &&
    value.every(isName) &&
    isEachOnce(value)
  );
}

/**
 * Tells whether a value is a provider as a person set one.
 *
 * @param value - The value.
 * @returns Whether it has a name and, at most, an address or a key.
 */
function isOwnProvider(value: unknown): value is OwnProvider {
  if (!isObjectOf(value, ["name", "url", "key"])) {
    return false;
  }
  const { name, url, key } = value;
  const isAddressed =
    url === undefined ||
    (typeof url === "string" &&
      url.length <= LONGEST_ADDRESS &&
      isEndpointUrl(url));
  const isKeyed =
    key === undefined || (typeof key === "string" && isProviderKey(key));
  return (
    isName(name) &&
    isAddressed &&
    isKeyed &&
    !(url !== undefined && key !== undefined)
  );
}

/**
 * Tells whether a value is a list of providers as a person set it.
 *
 * @param value - The value.
 * @returns Whether it is: not too long, and no name in it twice.
 */
function isProviderList(value: unknown): value is ReadonlyArray<OwnProvider> {
  return (
    Array.isArray(value) &&
    value.length <= MAX_ENDPOINTS &&
    value.every(isOwnProvider) &&
    isEachOnce(value.map(({ name }) => name))
  );
}

/**
 * Tells whether a value is a number of minutes the prices may wait.
 *
 * @param value - The value.
 * @returns Whether it is.
 */
function isMinutes(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= MOST_MINUTES
  );
}

/**
 * Reads what a person set, as the browser kept it.
 *
 * @param value - The kept value, parsed.
 * @returns The settings; `null` when the value is not exactly what the
 *   client writes.
 */
export function ownSettingsOf(value: unknown): OwnSettings | null {
  if (!isObjectOf(value, ["usdPriceMinutes", "rpcOrder", "historyProviders"])) {
    return null;
  }
  const { usdPriceMinutes, rpcOrder, historyProviders } = value;
  if (usdPriceMinutes !== undefined && !isMinutes(usdPriceMinutes)) {
    return null;
  }
  if (rpcOrder !== undefined && !isOrder(rpcOrder)) {
    return null;
  }
  if (historyProviders !== undefined && !isProviderList(historyProviders)) {
    return null;
  }
  return {
    ...(usdPriceMinutes === undefined ? {} : { usdPriceMinutes }),
    ...(rpcOrder === undefined ? {} : { rpcOrder }),
    ...(historyProviders === undefined ? {} : { historyProviders }),
  };
}

/**
 * How often the prices are asked for: as the person picked, or as the
 * settings say.
 *
 * @param own - What the person set.
 * @param settings - What the settings say, and the choices. A pick that
 *   is none of them any more counts as none.
 * @returns The minutes from one asking to the next.
 */
export function priceMinutesOf(
  own: OwnSettings,
  settings: PriceChoices,
): number {
  const { usdPriceMinutes } = own;
  return usdPriceMinutes !== undefined &&
    settings.updateChoices.includes(usdPriceMinutes)
    ? usdPriceMinutes
    : settings.updateMinutes;
}
