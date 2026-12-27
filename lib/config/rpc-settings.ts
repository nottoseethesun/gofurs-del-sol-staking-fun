/**
 * The rpc settings: `config/defaults/rpc.json`, with this machine's
 * override merged, checked and typed for the rpc decider
 * (`lib/rpc/rpc-decider.ts`).
 *
 * The file has two kinds of key. The shared ones say how every network
 * is asked: which methods are heavy, which go ahead of the others, when
 * an endpoint is given up on, how a request is paced and retried, and
 * how far an endpoint may trail.
 * Every other key is a network, named as `chains.json` names it. A
 * network lists its endpoints in failover order, and the limits they
 * publish.
 *
 * An endpoint may publish limits of its own, and may name methods it
 * does not serve. A public endpoint often refuses the methods that list
 * accounts, such as `getProgramAccounts`. Naming them here sends such a
 * request straight to an endpoint that serves it.
 *
 * The reads of the chain's past have a list of their own,
 * `historyEndpoints`: few endpoints keep the whole past. An entry with
 * `httpTemplate` is a service that needs the person's own key, which
 * goes where the template says `{key}`. The person sets the key, and the
 * list's order, in the app's Settings (`own-settings.ts`). The file never
 * holds a key.
 *
 * An endpoint's url can carry an api key. Such a url belongs in
 * `config/overrides/rpc.json`, which git ignores, never in the default.
 *
 * @module
 */
import type { SchemaObject } from "ajv/dist/2020.js";
import type { ReadConfigText } from "./load.ts";
import { LONGEST_NAME, MAX_ENDPOINTS } from "./provider-shape.ts";
import {
  ENDPOINT_URL,
  HTTPS_URL,
  KEY_URL_TEMPLATE,
  NAME,
  invalidValue,
  loadChecked,
  orNull,
  strictObject,
  whole,
} from "./schema.ts";

/** A cap: so many requests in so many seconds. */
export interface RateLimit {
  readonly windowSeconds: number;
  readonly maxRequests: number;
}

/** What an endpoint allows. */
export interface RateLimits {
  /** The short-window cap every endpoint publishes. */
  readonly shortBurst: RateLimit;
  /** A long-window cap, or `null` when none is published. */
  readonly sustained: RateLimit | null;
  /** The cap on heavy methods, or `null` when none is published. */
  readonly heavyMethods: RateLimit | null;
  /** The most requests in flight at once, or `null` for no cap. */
  readonly concurrentConnections: number | null;
}

/** One endpoint, as the decider takes it. */
export interface EndpointConfig {
  /** What logs and the page call it, never its URL, which can hold a key. */
  readonly name: string;
  /** Its https URL. */
  readonly url: string;
  /** What it allows: its own limits, or else the network's. */
  readonly limits: RateLimits;
  /** The methods it does not serve; a request for one goes elsewhere. */
  readonly unservedMethods: ReadonlySet<string>;
}

/** One provider of the chain's past, as `rpc.json` lists it. */
export interface HistoryEndpointConfig {
  /** What logs and the page call it. */
  readonly name: string;
  /** Its https URL; with `{key}` in it when the service needs a key. */
  readonly url: string;
  /**
   * The service's own page on its keys; `null` for an endpoint that
   * needs no key.
   */
  readonly keyPage: string | null;
  /** What it allows: its own limits, or else the network's. */
  readonly limits: RateLimits;
}

/** When an endpoint is given up on, and for how long. */
export interface FailoverSettings {
  /** The share of failed requests, in percent, that retires an endpoint. */
  readonly ratePercentage: number;
  /** The window that share is judged over, in minutes. */
  readonly rateDurationMinutes: number;
  /** How long a failover lasts before the first endpoint is tried again. */
  readonly stickyMinutes: number;
  /** How long every request waits when no endpoint is left; 0 for none. */
  readonly allEndpointsDownPauseMinutes: number;
}

/** How one request is sent. */
export interface RequestSettings {
  /** The longest one attempt may take. */
  readonly timeoutMs: number;
  /** The largest answer that is read, in bytes. */
  readonly maxAnswerBytes: number;
  /** The wait before asking again the endpoint that just failed. */
  readonly retryDelayMs: number;
  /** How far under each published limit requests are paced, in percent. */
  readonly pacingMarginPercent: number;
  /** The wait after a 429 that names none, in seconds. */
  readonly retryAfterFallbackSeconds: number;
  /**
   * The longest an endpoint's growing wait after 429s may get. One that
   * asks for a longer wait is out of service until the wait is over.
   */
  readonly maxRateLimitPenaltyMs: number;
}

/** What a healthy endpoint must show. */
export interface HealthSettings {
  /** How far, in slots, it may trail the highest slot seen. */
  readonly maxSlotLag: number;
}

/** One network's rpc settings. */
export interface RpcSettings {
  /** The `chains.json` key of the network. */
  readonly network: string;
  /** The network's endpoints, in failover order. */
  readonly endpoints: ReadonlyArray<EndpointConfig>;
  /**
   * The providers of the chain's past, in failover order. At least one
   * needs no key.
   */
  readonly historyEndpoints: ReadonlyArray<HistoryEndpointConfig>;
  /** What the network's endpoints allow, unless one says otherwise. */
  readonly limits: RateLimits;
  /** The methods counted against the heavy cap. */
  readonly heavyMethods: ReadonlySet<string>;
  /** The methods whose requests go ahead of the others that wait. */
  readonly urgentMethods: ReadonlySet<string>;
  readonly failover: FailoverSettings;
  readonly requests: RequestSettings;
  readonly health: HealthSettings;
}

/**
 * One cap's schema.
 *
 * @returns The schema.
 */
function rateLimitSchema(): SchemaObject {
  return strictObject({
    windowSeconds: whole(1, 86_400),
    maxRequests: whole(1, 1_000_000_000),
  });
}

/**
 * An endpoint's limits: the short burst, and whichever others it publishes.
 *
 * @returns The schema.
 */
function rateLimitsSchema(): SchemaObject {
  return strictObject(
    {
      shortBurst: rateLimitSchema(),
      sustained: orNull(rateLimitSchema()),
      heavyMethods: orNull(rateLimitSchema()),
      concurrentConnections: orNull(whole(1, 1_000)),
    },
    ["sustained", "heavyMethods", "concurrentConnections"],
  );
}

/** A list of rpc method names, each once. */
const METHODS: SchemaObject = {
  type: "array",
  items: NAME,
  maxItems: 100,
  uniqueItems: true,
};

/**
 * The name of an endpoint, or of a provider of the chain's past. What a
 * person set, which their browser keeps, names it too, and holds no
 * longer name.
 */
const ENDPOINT_NAME: SchemaObject = { ...NAME, maxLength: LONGEST_NAME };

/**
 * One endpoint in a network's list.
 *
 * @returns The schema.
 */
function endpointSchema(): SchemaObject {
  return strictObject(
    {
      name: ENDPOINT_NAME,
      http: ENDPOINT_URL,
      rateLimits: rateLimitsSchema(),
      unservedMethods: METHODS,
    },
    ["rateLimits", "unservedMethods"],
  );
}

/**
 * One provider of the chain's past. It has a template and the page on
 * its keys when it needs a key, and a url when it needs none. The
 * schema is chosen by that, so a wrong entry is told what is wrong
 * with it, and not that it fits neither.
 *
 * @returns The schema.
 */
function historyEndpointSchema(): SchemaObject {
  return {
    type: "object",
    if: { properties: { httpTemplate: {} }, required: ["httpTemplate"] },
    then: strictObject(
      {
        name: ENDPOINT_NAME,
        httpTemplate: KEY_URL_TEMPLATE,
        keyPage: HTTPS_URL,
        rateLimits: rateLimitsSchema(),
      },
      ["rateLimits"],
    ),
    else: strictObject(
      {
        name: ENDPOINT_NAME,
        http: ENDPOINT_URL,
        rateLimits: rateLimitsSchema(),
      },
      ["rateLimits"],
    ),
  };
}

/**
 * One network: its endpoints, the providers of its past, and the limits
 * they publish.
 *
 * @returns The schema.
 */
function networkRpcSchema(): SchemaObject {
  const listOf = (items: SchemaObject): SchemaObject => ({
    type: "array",
    items,
    minItems: 1,
    maxItems: MAX_ENDPOINTS,
  });
  return strictObject({
    endpoints: listOf(endpointSchema()),
    historyEndpoints: listOf(historyEndpointSchema()),
    rateLimits: rateLimitsSchema(),
  });
}

/** The keys every network shares. Every other key is a network. */
const SHARED_KEYS = [
  "heavyMethods",
  "urgentMethods",
  "failover",
  "requests",
  "health",
] as const;

/**
 * `rpc.json`'s schema.
 *
 * @returns The schema.
 */
export function rpcFileSchema(): SchemaObject {
  return {
    type: "object",
    properties: {
      heavyMethods: METHODS,
      urgentMethods: METHODS,
      failover: strictObject({
        ratePercentage: whole(1, 100),
        rateDurationMinutes: whole(1, 60),
        stickyMinutes: whole(1, 1_440),
        allEndpointsDownPauseMinutes: whole(0, 2_880),
      }),
      requests: strictObject({
        timeoutMs: whole(1_000, 120_000),
        maxAnswerBytes: whole(1_000_000, 1_000_000_000),
        retryDelayMs: whole(0, 60_000),
        pacingMarginPercent: whole(0, 90),
        retryAfterFallbackSeconds: whole(1, 3_600),
        maxRateLimitPenaltyMs: whole(0, 3_600_000),
      }),
      health: strictObject({ maxSlotLag: whole(1, 1_000) }),
    },
    required: [...SHARED_KEYS],
    additionalProperties: networkRpcSchema(),
  };
}

/** An endpoint's limits, as the file gives them. */
interface RateLimitsFile {
  readonly shortBurst: RateLimit;
  readonly sustained?: RateLimit | null;
  readonly heavyMethods?: RateLimit | null;
  readonly concurrentConnections?: number | null;
}

/** One endpoint, as the file gives it. */
interface EndpointFile {
  readonly name: string;
  readonly http: string;
  readonly rateLimits?: RateLimitsFile;
  readonly unservedMethods?: ReadonlyArray<string>;
}

/** One provider of the chain's past, as the file gives it. */
interface HistoryEndpointFile {
  readonly name: string;
  readonly http?: string;
  readonly httpTemplate?: string;
  readonly keyPage?: string;
  readonly rateLimits?: RateLimitsFile;
}

/** One network, as the file gives it. */
interface NetworkRpcFile {
  readonly endpoints: ReadonlyArray<EndpointFile>;
  readonly historyEndpoints: ReadonlyArray<HistoryEndpointFile>;
  readonly rateLimits: RateLimitsFile;
}

/** The shared keys, as the file gives them. */
interface SharedRpcFile {
  readonly heavyMethods: ReadonlyArray<string>;
  readonly urgentMethods: ReadonlyArray<string>;
  readonly failover: FailoverSettings;
  readonly requests: RequestSettings;
  readonly health: HealthSettings;
}

/**
 * Fills in the caps a file leaves out.
 *
 * @param file - The limits as the file gives them.
 * @returns The limits, with `null` for each cap left out.
 */
function rateLimitsOf(file: RateLimitsFile): RateLimits {
  return {
    shortBurst: file.shortBurst,
    sustained: file.sustained ?? null,
    heavyMethods: file.heavyMethods ?? null,
    concurrentConnections: file.concurrentConnections ?? null,
  };
}

/**
 * Refuses a list that names one endpoint twice, by name or by URL. Logs
 * and the page tell endpoints apart by name.
 *
 * @param entries - The list's endpoints, each with its name and URL.
 * @param list - The list's key, dotted, for the message.
 * @throws {ConfigError} When an entry repeats an earlier one.
 */
function requireDistinct(
  entries: ReadonlyArray<{ readonly name: string; readonly url: string }>,
  list: string,
): void {
  for (const [index, entry] of entries.entries()) {
    const twin = entries.findIndex(
      (other) => other.name === entry.name || other.url === entry.url,
    );
    if (twin < index) {
      throw invalidValue(
        "rpc.json",
        `${list}[${index}]`,
        `repeats ${list}[${twin}]'s name or URL`,
      );
    }
  }
}

/**
 * Reads the providers of a network's past.
 *
 * @param entry - The network, as the file gives it.
 * @param network - The network's key, for the message.
 * @param limits - What an endpoint allows that gives no limits.
 * @returns The providers, in failover order.
 * @throws {ConfigError} When one is listed twice, or each needs a key.
 *   The app would then have no past to read until a key is set.
 */
function historyEndpointsOf(
  entry: NetworkRpcFile,
  network: string,
  limits: RateLimits,
): ReadonlyArray<HistoryEndpointConfig> {
  const list = `${network}.historyEndpoints`;
  const read = entry.historyEndpoints.map((listed) => ({
    name: listed.name,
    url: listed.http ?? listed.httpTemplate ?? "",
    keyPage: listed.keyPage ?? null,
    limits:
      listed.rateLimits === undefined
        ? limits
        : rateLimitsOf(listed.rateLimits),
  }));
  requireDistinct(read, list);
  if (read.every(({ keyPage }) => keyPage !== null)) {
    throw invalidValue(
      "rpc.json",
      list,
      "must hold an endpoint that needs no key",
    );
  }
  return read;
}

/**
 * Loads one network's rpc settings.
 *
 * @param network - The network's key, as `chains.json` names it.
 * @param read - Reads a config file's text.
 * @returns The settings.
 * @throws {ConfigError} When the file breaks its schema, lacks the
 *   network, or lists an endpoint twice.
 */
export function loadRpcSettings(
  network: string,
  read: ReadConfigText,
): RpcSettings {
  const root = loadChecked<SharedRpcFile & Readonly<Record<string, unknown>>>(
    "rpc.json",
    rpcFileSchema(),
    read,
  );
  const shared: ReadonlyArray<string> = SHARED_KEYS;
  if (!Object.hasOwn(root, network) || shared.includes(network)) {
    throw invalidValue("rpc.json", network, "is missing");
  }
  /*- The schema checked every key but the shared ones as a network. */
  const entry = root[network] as NetworkRpcFile;
  const limits = rateLimitsOf(entry.rateLimits);
  const endpoints = entry.endpoints.map((listed) => ({
    name: listed.name,
    url: listed.http,
    limits:
      listed.rateLimits === undefined
        ? limits
        : rateLimitsOf(listed.rateLimits),
    unservedMethods: new Set(listed.unservedMethods ?? []),
  }));
  requireDistinct(endpoints, `${network}.endpoints`);
  return {
    network,
    endpoints,
    historyEndpoints: historyEndpointsOf(entry, network, limits),
    limits,
    heavyMethods: new Set(root.heavyMethods),
    urgentMethods: new Set(root.urgentMethods),
    failover: root.failover,
    requests: root.requests,
    health: root.health,
  };
}
