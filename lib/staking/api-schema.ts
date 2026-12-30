/**
 * The schema of each request body of the app's API
 * (`api-paths.ts`), and the checkers the server's routes use.
 *
 * What a person set in the app comes from their browser's storage, where
 * the person, or another program on the computer, can change it. So the
 * server trusts it no more than the rest of a body.
 *
 * @module
 */
import {
  Ajv2020,
  type JSONSchemaType,
  type SchemaObject,
  type ValidateFunction,
} from "ajv/dist/2020.js";
import {
  MOST_MINUTES,
  OWN_SETTINGS_BYTES,
  type OwnSettings,
} from "../config/own-settings.ts";
import {
  LONGEST_ADDRESS,
  LONGEST_NAME,
  MAX_ENDPOINTS,
  isEndpointUrl,
  isProviderKey,
} from "../config/provider-shape.ts";
import { validBody } from "../http/schema-body.ts";
import {
  CALENDAR_FORMATS,
  type ActivityBody,
  type AddProviderBody,
  type CalendarBody,
  type EndpointsBody,
  type HandKeptBody,
  type HistoryBody,
  type OverviewBody,
  type PreviewBody,
  type ProgressBody,
  type ProviderBody,
  type ProviderKeyBody,
  type ProviderOrderBody,
  type ProvidersBody,
  type SignedBody,
  type StakeActionBody,
  type StakeBody,
  type StatsBody,
} from "./api-paths.ts";

/**
 * The most bytes a request asks for things with: a stake to make, or a
 * transaction as the wallet signed it, which is the longest.
 */
const REQUEST_BYTES = 16 * 1_024;

/**
 * The largest body of a request, in bytes: each can bring a person's
 * settings along.
 */
export const WITH_OWN_BYTES = REQUEST_BYTES + OWN_SETTINGS_BYTES;

/** A wallet's address, before it is checked as one. */
const WALLET = { type: "string", minLength: 32, maxLength: 44 } as const;

/** A token amount in its smallest unit: up to twenty digits. */
const AMOUNT = { type: "string", pattern: "^[0-9]{1,20}$" } as const;

/** A lock-up, in seconds. */
const LOCKUP = {
  type: "integer",
  minimum: 1,
  maximum: 10_000_000_000,
} as const;

/** A stake's number. */
const NONCE = { type: "integer", minimum: 0, maximum: 10_000 } as const;

/** Whether a read is to be made anew. */
const FRESH = { type: "boolean", nullable: true } as const;

/**
 * A past that a browser kept, as the client hands it back. It is an
 * object here, and is checked apart, against its own schema
 * (`kept-schema.ts`): one that does not fit is passed over, and does not
 * fail the request.
 */
const KEPT = { type: "object", required: [] } as const;

/**
 * The name of an rpc endpoint or a provider: a file's, or a host with a
 * port and a number.
 */
const ENDPOINT_NAME = {
  type: "string",
  minLength: 1,
  maxLength: LONGEST_NAME,
} as const;

/** The names of a list's endpoints, in an order. */
const ORDER = {
  type: "array",
  maxItems: MAX_ENDPOINTS,
  items: ENDPOINT_NAME,
  uniqueItems: true,
} as const;

/**
 * What a person typed or pasted: an address or a key. It is read apart
 * (`lib/rpc/provider-list.ts`), and refused in words that help.
 */
const TYPED = { type: "string", maxLength: 4_096 } as const;

/** What the formats of the person's settings mean, for a message. */
const FORMAT_WORDS = {
  "endpoint-url": "an https address",
  "provider-key": "a key to an rpc service",
} as const;

/**
 * The schema of what a person set in the app
 * (`lib/config/own-settings.ts`), as their browser sends it along.
 */
const OWN_SCHEMA: SchemaObject = {
  type: "object",
  properties: {
    usdPriceMinutes: { type: "integer", minimum: 1, maximum: MOST_MINUTES },
    rpcOrder: ORDER,
    historyProviders: {
      type: "array",
      maxItems: MAX_ENDPOINTS,
      items: {
        type: "object",
        properties: {
          name: ENDPOINT_NAME,
          url: {
            type: "string",
            maxLength: LONGEST_ADDRESS,
            format: "endpoint-url",
          },
          key: { type: "string", format: "provider-key" },
        },
        required: ["name"],
        additionalProperties: false,
        /*- An address holds its own key, where it needs one. */
        not: { properties: { url: {}, key: {} }, required: ["url", "key"] },
      },
    },
  },
  additionalProperties: false,
};

/**
 * That schema as a part of another. Ajv's own type for a field that may
 * be left out would have it take `null` too, which this one never does.
 */
const OWN = OWN_SCHEMA as JSONSchemaType<OwnSettings> & {
  readonly nullable: true;
};

/** The schema of a read of the pool and a wallet. */
const OVERVIEW_SCHEMA: JSONSchemaType<OverviewBody> = {
  type: "object",
  properties: { wallet: { ...WALLET, nullable: true }, fresh: FRESH, own: OWN },
  required: [],
  additionalProperties: false,
};

/**
 * The schema of a read of the figures. The wallet is as a person typed
 * it, and a text that is no address is answered in words that help.
 */
const STATS_SCHEMA: JSONSchemaType<StatsBody> = {
  type: "object",
  properties: { wallet: { ...TYPED, nullable: true }, fresh: FRESH, own: OWN },
  required: [],
  additionalProperties: false,
};

/** The schema of a read of the pool's past. */
const ACTIVITY_SCHEMA: JSONSchemaType<ActivityBody> = {
  type: "object",
  properties: { pool: { ...KEPT, nullable: true }, fresh: FRESH, own: OWN },
  required: [],
  additionalProperties: false,
};

/** The schema of a read of a wallet's stakes over time. */
const HISTORY_SCHEMA: JSONSchemaType<HistoryBody> = {
  type: "object",
  properties: {
    wallet: WALLET,
    walletPast: { ...KEPT, nullable: true },
    fresh: FRESH,
    own: OWN,
  },
  required: ["wallet"],
  additionalProperties: false,
};

/** The schema of a question about the read of a wallet's past. */
const PROGRESS_SCHEMA: JSONSchemaType<ProgressBody> = {
  type: "object",
  properties: { wallet: WALLET, own: OWN },
  required: ["wallet"],
  additionalProperties: false,
};

/** The schema of a calendar file to make. */
const CALENDAR_SCHEMA: JSONSchemaType<CalendarBody> = {
  type: "object",
  properties: {
    wallet: WALLET,
    format: { type: "string", enum: CALENDAR_FORMATS },
    zone: { type: "string", maxLength: 64 },
    walletPast: { ...KEPT, nullable: true },
    own: OWN,
  },
  required: ["wallet", "format", "zone"],
  additionalProperties: false,
};

/** The schema of a stake being considered. */
const PREVIEW_SCHEMA: JSONSchemaType<PreviewBody> = {
  type: "object",
  properties: {
    wallet: { ...WALLET, nullable: true },
    amount: AMOUNT,
    lockupSeconds: LOCKUP,
    own: OWN,
  },
  required: ["amount", "lockupSeconds"],
  additionalProperties: false,
};

/** The schema of a new stake. */
const STAKE_SCHEMA: JSONSchemaType<StakeBody> = {
  type: "object",
  properties: {
    wallet: WALLET,
    amount: AMOUNT,
    lockupSeconds: LOCKUP,
    nonce: NONCE,
    own: OWN,
  },
  required: ["wallet", "amount", "lockupSeconds", "nonce"],
  additionalProperties: false,
};

/** The schema of a claim or an unstake. */
const ACTION_SCHEMA: JSONSchemaType<StakeActionBody> = {
  type: "object",
  properties: {
    wallet: WALLET,
    nonce: NONCE,
    unwrap: { type: "boolean" },
    own: OWN,
  },
  required: ["wallet", "nonce", "unwrap"],
  additionalProperties: false,
};

/** The schema of a signed transaction. */
const SIGNED_SCHEMA: JSONSchemaType<SignedBody> = {
  type: "object",
  properties: {
    transaction: {
      type: "string",
      minLength: 4,
      maxLength: 1_700,
      pattern: "^[A-Za-z0-9+/]+={0,2}$",
    },
    own: OWN,
  },
  required: ["transaction"],
  additionalProperties: false,
};

/** The schema of what a browser kept of a wallet's past. */
const HAND_KEPT_SCHEMA: JSONSchemaType<HandKeptBody> = {
  type: "object",
  properties: {
    wallet: WALLET,
    walletPast: { ...KEPT, nullable: true },
    own: OWN,
  },
  required: ["wallet"],
  additionalProperties: false,
};

/** The schema of a read of how the rpc endpoints stand. */
const ENDPOINTS_SCHEMA: JSONSchemaType<EndpointsBody> = {
  type: "object",
  properties: { own: OWN },
  required: [],
  additionalProperties: false,
};

/** The schema of a read of how the providers of the past stand. */
const PROVIDERS_SCHEMA: JSONSchemaType<ProvidersBody> = {
  type: "object",
  properties: { check: { type: "boolean", nullable: true }, own: OWN },
  required: [],
  additionalProperties: false,
};

/** The schema of a provider of the chain's past to add. */
const ADD_PROVIDER_SCHEMA: JSONSchemaType<AddProviderBody> = {
  type: "object",
  properties: { address: TYPED, own: OWN },
  required: ["address"],
  additionalProperties: false,
};

/** The schema of the person's key to a provider. */
const PROVIDER_KEY_SCHEMA: JSONSchemaType<ProviderKeyBody> = {
  type: "object",
  properties: { name: ENDPOINT_NAME, key: TYPED, own: OWN },
  required: ["name", "key"],
  additionalProperties: false,
};

/** The schema of another order of the providers. */
const PROVIDER_ORDER_SCHEMA: JSONSchemaType<ProviderOrderBody> = {
  type: "object",
  properties: { names: ORDER, own: OWN },
  required: ["names"],
  additionalProperties: false,
};

/** The schema of a provider in the list. */
const PROVIDER_SCHEMA: JSONSchemaType<ProviderBody> = {
  type: "object",
  properties: { name: ENDPOINT_NAME, own: OWN },
  required: ["name"],
  additionalProperties: false,
};

/** Checks each request's body. */
export interface ApiBodies {
  /** A read of the pool and a wallet. */
  readonly overview: (body: unknown) => OverviewBody;
  /** A read of the Stats section's figures. */
  readonly stats: (body: unknown) => StatsBody;
  /** A read of the pool's past. */
  readonly activity: (body: unknown) => ActivityBody;
  /** A read of a wallet's stakes over time. */
  readonly history: (body: unknown) => HistoryBody;
  /** A question about the read of a wallet's past. */
  readonly progress: (body: unknown) => ProgressBody;
  /** A calendar file to make. */
  readonly calendar: (body: unknown) => CalendarBody;
  /** A stake being considered. */
  readonly preview: (body: unknown) => PreviewBody;
  /** A new stake. */
  readonly stake: (body: unknown) => StakeBody;
  /** A claim or an unstake. */
  readonly action: (body: unknown) => StakeActionBody;
  /** A signed transaction. */
  readonly signed: (body: unknown) => SignedBody;
  /** What a browser kept of a wallet's past. */
  readonly handKept: (body: unknown) => HandKeptBody;
  /** A read of how the rpc endpoints stand. */
  readonly endpoints: (body: unknown) => EndpointsBody;
  /** A read of how the providers of the chain's past stand. */
  readonly providers: (body: unknown) => ProvidersBody;
  /** A provider of the chain's past to add. */
  readonly addProvider: (body: unknown) => AddProviderBody;
  /** The person's key to a provider. */
  readonly providerKey: (body: unknown) => ProviderKeyBody;
  /** Another order of the providers. */
  readonly providerOrder: (body: unknown) => ProviderOrderBody;
  /** A provider in the list. */
  readonly provider: (body: unknown) => ProviderBody;
}

/**
 * Compiles the schemas of the API's bodies.
 *
 * @returns A checker for each body, which returns the body typed, or
 *   throws an `HttpError` that says what is wrong with it.
 */
export function apiBodies(): ApiBodies {
  const ajv = new Ajv2020({ strict: true, allErrors: false, verbose: true });
  ajv.addFormat("endpoint-url", { type: "string", validate: isEndpointUrl });
  ajv.addFormat("provider-key", { type: "string", validate: isProviderKey });
  const checker =
    <T>(validate: ValidateFunction<T>) =>
    (body: unknown): T =>
      validBody(validate, body, FORMAT_WORDS);
  return {
    overview: checker(ajv.compile(OVERVIEW_SCHEMA)),
    stats: checker(ajv.compile(STATS_SCHEMA)),
    activity: checker(ajv.compile(ACTIVITY_SCHEMA)),
    history: checker(ajv.compile(HISTORY_SCHEMA)),
    progress: checker(ajv.compile(PROGRESS_SCHEMA)),
    calendar: checker(ajv.compile(CALENDAR_SCHEMA)),
    preview: checker(ajv.compile(PREVIEW_SCHEMA)),
    stake: checker(ajv.compile(STAKE_SCHEMA)),
    action: checker(ajv.compile(ACTION_SCHEMA)),
    signed: checker(ajv.compile(SIGNED_SCHEMA)),
    handKept: checker(ajv.compile(HAND_KEPT_SCHEMA)),
    endpoints: checker(ajv.compile(ENDPOINTS_SCHEMA)),
    providers: checker(ajv.compile(PROVIDERS_SCHEMA)),
    addProvider: checker(ajv.compile(ADD_PROVIDER_SCHEMA)),
    providerKey: checker(ajv.compile(PROVIDER_KEY_SCHEMA)),
    providerOrder: checker(ajv.compile(PROVIDER_ORDER_SCHEMA)),
    provider: checker(ajv.compile(PROVIDER_SCHEMA)),
  };
}
