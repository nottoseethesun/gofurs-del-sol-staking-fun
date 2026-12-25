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
  KeptBody,
  PreviewBody,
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
  };
}
