/**
 * The schema of each request body of the app's API
 * (`api-paths.ts`), and the checkers the server's routes use.
 *
 * @module
 */
import {
  Ajv2020,
  type JSONSchemaType,
  type ValidateFunction,
} from "ajv/dist/2020.js";
import { validBody } from "../http/schema-body.ts";
import type {
  AddProviderBody,
  KeptBody,
  PreviewBody,
  PriceFrequencyBody,
  ProviderBody,
  ProviderKeyBody,
  SignedBody,
  StakeActionBody,
  StakeBody,
} from "./api-paths.ts";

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

/** The schema of a stake being considered. */
const PREVIEW_SCHEMA: JSONSchemaType<PreviewBody> = {
  type: "object",
  properties: {
    wallet: { ...WALLET, nullable: true },
    amount: AMOUNT,
    lockupSeconds: LOCKUP,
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
  },
  required: ["transaction"],
  additionalProperties: false,
};

/**
 * The schema of what a browser kept of the chain's past, as the page
 * hands it back. Each kept past is an object here, and is checked
 * apart, against its own schema (`kept-schema.ts`): one that does not
 * fit is passed over, and does not fail the request.
 */
const KEPT_SCHEMA: JSONSchemaType<KeptBody> = {
  type: "object",
  properties: {
    pool: { type: "object", nullable: true, required: [] },
    wallet: { ...WALLET, nullable: true },
    walletPast: { type: "object", nullable: true, required: [] },
  },
  required: [],
  additionalProperties: false,
};

/** A provider's name: a file's, or a host with a port and a number. */
const PROVIDER_NAME = { type: "string", minLength: 1, maxLength: 300 } as const;

/**
 * What a person typed or pasted: an address or a key. It is read apart
 * (`lib/rpc/provider-list.ts`), and refused in words that help.
 */
const TYPED = { type: "string", maxLength: 4_096 } as const;

/** The schema of a provider of the chain's past to add. */
const ADD_PROVIDER_SCHEMA: JSONSchemaType<AddProviderBody> = {
  type: "object",
  properties: { address: TYPED },
  required: ["address"],
  additionalProperties: false,
};

/** The schema of the person's key to a provider. */
const PROVIDER_KEY_SCHEMA: JSONSchemaType<ProviderKeyBody> = {
  type: "object",
  properties: { name: PROVIDER_NAME, key: TYPED },
  required: ["name", "key"],
  additionalProperties: false,
};

/** The schema of a provider in the list. */
const PROVIDER_SCHEMA: JSONSchemaType<ProviderBody> = {
  type: "object",
  properties: { name: PROVIDER_NAME },
  required: ["name"],
  additionalProperties: false,
};

/** The schema of how often the prices are to be asked for. */
const PRICE_FREQUENCY_SCHEMA: JSONSchemaType<PriceFrequencyBody> = {
  type: "object",
  properties: { minutes: { type: "integer", minimum: 1, maximum: 1_440 } },
  required: ["minutes"],
  additionalProperties: false,
};

/** Checks each request's body. */
export interface ApiBodies {
  /** A stake being considered. */
  readonly preview: (body: unknown) => PreviewBody;
  /** A new stake. */
  readonly stake: (body: unknown) => StakeBody;
  /** A claim or an unstake. */
  readonly action: (body: unknown) => StakeActionBody;
  /** A signed transaction. */
  readonly signed: (body: unknown) => SignedBody;
  /** What a browser kept of the chain's past. */
  readonly kept: (body: unknown) => KeptBody;
  /** A provider of the chain's past to add. */
  readonly addProvider: (body: unknown) => AddProviderBody;
  /** The person's key to a provider. */
  readonly providerKey: (body: unknown) => ProviderKeyBody;
  /** A provider in the list. */
  readonly provider: (body: unknown) => ProviderBody;
  /** How often the prices are to be asked for. */
  readonly priceFrequency: (body: unknown) => PriceFrequencyBody;
}

/**
 * Compiles the schemas of the API's bodies.
 *
 * @returns A checker for each body, which returns the body typed, or
 *   throws an `HttpError` that says what is wrong with it.
 */
export function apiBodies(): ApiBodies {
  const ajv = new Ajv2020({ strict: true, allErrors: false, verbose: true });
  const checker =
    <T>(validate: ValidateFunction<T>) =>
    (body: unknown): T =>
      validBody(validate, body);
  return {
    preview: checker(ajv.compile(PREVIEW_SCHEMA)),
    stake: checker(ajv.compile(STAKE_SCHEMA)),
    action: checker(ajv.compile(ACTION_SCHEMA)),
    signed: checker(ajv.compile(SIGNED_SCHEMA)),
    kept: checker(ajv.compile(KEPT_SCHEMA)),
    addProvider: checker(ajv.compile(ADD_PROVIDER_SCHEMA)),
    providerKey: checker(ajv.compile(PROVIDER_KEY_SCHEMA)),
    provider: checker(ajv.compile(PROVIDER_SCHEMA)),
    priceFrequency: checker(ajv.compile(PRICE_FREQUENCY_SCHEMA)),
  };
}
