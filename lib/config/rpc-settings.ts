/**
 * The rpc settings: `config/defaults/rpc.json`, with this machine's
 * override merged, checked and typed for the rpc decider
 * (`lib/rpc/rpc-decider.ts`).
 *
 * The file has two kinds of key. The shared ones say how every network
 * is asked: which methods are heavy, when an endpoint is given up on,
 * how a request is paced and retried, and how far an endpoint may trail.
 * Every other key is a network, named as `chains.json` names it. A
 * network lists its endpoints in failover order, and the limits they
 * publish.
 *
 * An endpoint may publish limits of its own, and may name methods it
 * does not serve. A public endpoint often refuses the methods that list
 * accounts, such as `getProgramAccounts`. Naming them here sends such a
 * request straight to an endpoint that serves it.
 *
 * An endpoint's url can carry an api key. Such a url belongs in
 * `config/overrides/rpc.json`, which git ignores, never in the default.
 *
 * @module
 */
import type { SchemaObject } from "ajv/dist/2020.js";
import type { ReadConfigText } from "./load.ts";
import {
  HTTPS_URL,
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
  /** The wait before asking again the endpoint that just failed. */
  readonly retryDelayMs: number;
  /** How far under each published limit requests are paced, in percent. */
  readonly pacingMarginPercent: number;
  /** The wait after a 429 that names none, in seconds. */
  readonly retryAfterFallbackSeconds: number;
  /** The longest an endpoint's growing wait after 429s may get. */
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
  /** The methods counted against the heavy cap. */
  readonly heavyMethods: ReadonlySet<string>;
  readonly failover: FailoverSettings;
  readonly requests: RequestSettings;
  readonly health: HealthSettings;
}

/** The most endpoints one network may list. */
export const MAX_ENDPOINTS = 10;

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
 * One endpoint in a network's list.
 *
 * @returns The schema.
 */
function endpointSchema(): SchemaObject {
  return strictObject(
    {
      name: NAME,
      http: HTTPS_URL,
      rateLimits: rateLimitsSchema(),
      unservedMethods: METHODS,
    },
    ["rateLimits", "unservedMethods"],
  );
}

/**
 * One network: its endpoints, and the limits they publish.
 *
 * @returns The schema.
 */
function networkRpcSchema(): SchemaObject {
  return strictObject({
    endpoints: {
      type: "array",
      items: endpointSchema(),
      minItems: 1,
      maxItems: MAX_ENDPOINTS,
    },
    rateLimits: rateLimitsSchema(),
  });
}

/** The keys every network shares. Every other key is a network. */
const SHARED_KEYS = ["heavyMethods", "failover", "requests", "health"] as const;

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
      failover: strictObject({
        ratePercentage: whole(1, 100),
        rateDurationMinutes: whole(1, 60),
        stickyMinutes: whole(1, 1_440),
        allEndpointsDownPauseMinutes: whole(0, 2_880),
      }),
      requests: strictObject({
        timeoutMs: whole(1_000, 120_000),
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

/** One network, as the file gives it. */
interface NetworkRpcFile {
  readonly endpoints: ReadonlyArray<EndpointFile>;
  readonly rateLimits: RateLimitsFile;
}

/** The shared keys, as the file gives them. */
interface SharedRpcFile {
  readonly heavyMethods: ReadonlyArray<string>;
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
 * @param entries - The network's endpoints.
 * @param network - The network, for the message.
 * @throws {ConfigError} When an entry repeats an earlier one.
 */
function requireDistinct(
  entries: ReadonlyArray<EndpointFile>,
  network: string,
): void {
  for (const [index, entry] of entries.entries()) {
    const twin = entries.findIndex(
      (other) => other.name === entry.name || other.http === entry.http,
    );
    if (twin < index) {
      throw invalidValue(
        "rpc.json",
        `${network}.endpoints[${index}]`,
        `repeats ${network}.endpoints[${twin}]'s name or URL`,
      );
    }
  }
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
  requireDistinct(entry.endpoints, network);
  const limits = rateLimitsOf(entry.rateLimits);
  return {
    network,
    endpoints: entry.endpoints.map((listed) => ({
      name: listed.name,
      url: listed.http,
      limits:
        listed.rateLimits === undefined
          ? limits
          : rateLimitsOf(listed.rateLimits),
      unservedMethods: new Set(listed.unservedMethods ?? []),
    })),
    heavyMethods: new Set(root.heavyMethods),
    failover: root.failover,
    requests: root.requests,
    health: root.health,
  };
}
