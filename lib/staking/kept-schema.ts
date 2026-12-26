/**
 * The check of what a browser kept of the chain's past, before the app
 * uses any of it.
 *
 * What the page hands back was written by an earlier run of the app,
 * and then sat in the browser's local storage, where the person, the
 * browser or another program on the computer can change it. So it is
 * checked like any request: against a JSON Schema, in strict mode,
 * with every size bounded.
 *
 * A value that does not fit is not an error, and nothing in it is
 * mended. It counts as nothing kept: the app reads the past from the
 * network, and the page then keeps the new reading in its place.
 *
 * @module
 */
import {
  Ajv2020,
  type JSONSchemaType,
  type ValidateFunction,
} from "ajv/dist/2020.js";
import { LAST_MOMENT } from "./kept-join.ts";
import type {
  KeptEdge,
  KeptNumber,
  KeptPool,
  KeptStake,
  KeptWallet,
} from "./kept-past.ts";

/** An address, in base58. */
const ADDRESS = {
  type: "string",
  pattern: "^[1-9A-HJ-NP-Za-km-z]{32,44}$",
} as const;

/** A transaction's signature, in base58. */
const SIGNATURE = {
  type: "string",
  pattern: "^[1-9A-HJ-NP-Za-km-z]{64,88}$",
} as const;

/** A count of tokens, or of seconds: digits only. */
const DIGITS = { type: "string", pattern: "^[0-9]{1,30}$" } as const;

/** A slot: a whole number a JSON number holds exactly. */
const SLOT = {
  type: "integer",
  minimum: 0,
  maximum: Number.MAX_SAFE_INTEGER,
} as const;

/** A moment, in seconds since 1970. */
const SECONDS = {
  type: "integer",
  minimum: 0,
  maximum: 100_000_000_000,
} as const;

/** A moment, in milliseconds since 1970. */
const MILLISECONDS = {
  type: "integer",
  minimum: 0,
  maximum: LAST_MOMENT,
} as const;

/** The most reward vaults a pool has. */
const MOST_VAULTS = 32;

/** The schema of a place in a list of transactions. */
const EDGE_SCHEMA: JSONSchemaType<KeptEdge> = {
  type: "object",
  properties: {
    slot: SLOT,
    signatures: { type: "array", items: SIGNATURE, minItems: 1, maxItems: 64 },
  },
  required: ["slot", "signatures"],
  additionalProperties: false,
};

/** The schema of the pool's past. */
const POOL_SCHEMA: JSONSchemaType<KeptPool> = {
  type: "object",
  properties: {
    genesis: ADDRESS,
    stakePool: ADDRESS,
    at: MILLISECONDS,
    edge: EDGE_SCHEMA,
    opened: SECONDS,
    from: { type: "integer", minimum: 0, maximum: 1_000_000 },
    counts: {
      type: "array",
      items: { type: "integer", minimum: 0, maximum: 100_000_000 },
      maxItems: 40_000,
    },
  },
  required: ["genesis", "stakePool", "at", "edge", "opened", "from", "counts"],
  additionalProperties: false,
};

/** The schema of one stake. */
const STAKE_SCHEMA: JSONSchemaType<KeptStake> = {
  type: "object",
  properties: {
    amount: DIGITS,
    lockup: DIGITS,
    from: SECONDS,
    by: SIGNATURE,
    to: { ...SECONDS, nullable: true },
    end: { ...SIGNATURE, nullable: true },
    paid: { type: "array", items: DIGITS, maxItems: MOST_VAULTS },
    claims: { type: "integer", minimum: 0, maximum: 1_000_000 },
  },
  required: ["amount", "lockup", "from", "by", "paid", "claims"],
  additionalProperties: false,
};

/** The schema of one stake number's past. */
const NUMBER_SCHEMA: JSONSchemaType<KeptNumber> = {
  type: "object",
  properties: {
    number: { type: "integer", minimum: 0, maximum: 10_000 },
    edge: EDGE_SCHEMA,
    stakes: { type: "array", items: STAKE_SCHEMA, maxItems: 10_000 },
  },
  required: ["number", "edge", "stakes"],
  additionalProperties: false,
};

/** The schema of a wallet's past. */
const WALLET_SCHEMA: JSONSchemaType<KeptWallet> = {
  type: "object",
  properties: {
    genesis: ADDRESS,
    stakePool: ADDRESS,
    rewardVaults: { type: "array", items: ADDRESS, maxItems: MOST_VAULTS },
    wallet: ADDRESS,
    at: MILLISECONDS,
    numbers: {
      type: "array",
      items: NUMBER_SCHEMA,
      maxItems: 10_001,
    },
  },
  required: ["genesis", "stakePool", "rewardVaults", "wallet", "at", "numbers"],
  additionalProperties: false,
};

/** Checks what a browser kept of the chain's past. */
export interface KeptChecker {
  /** The pool's past; `null` when the value is not one. */
  readonly pool: (value: unknown) => KeptPool | null;
  /** A wallet's past; `null` when the value is not one. */
  readonly wallet: (value: unknown) => KeptWallet | null;
}

/**
 * Compiles the checks, once.
 *
 * @returns The checker of each kept past.
 */
export function keptChecker(): KeptChecker {
  const ajv = new Ajv2020({ strict: true, allErrors: false });
  const checker =
    <T>(validate: ValidateFunction<T>) =>
    (value: unknown): T | null =>
      validate(value) ? value : null;
  return {
    pool: checker(ajv.compile(POOL_SCHEMA)),
    wallet: checker(ajv.compile(WALLET_SCHEMA)),
  };
}
