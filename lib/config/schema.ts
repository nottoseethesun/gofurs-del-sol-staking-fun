/**
 * JSON Schema for the files in `config/`. This module holds the pieces
 * every file's schema is built from. It holds the Ajv that checks a
 * file against its schema. When a file breaks its schema, this module's
 * message stops the app or tool.
 *
 * Every file has a schema, draft 2020-12. Each schema is beside the
 * loader that reads its file. See `settings.ts`, `rpc-settings.ts` and
 * `staking-settings.ts`. A function builds it when it is asked for,
 * such as `serverFileSchema`: no module builds one as it is loaded.
 * Ajv checks the file once its default and override are merged. By
 * then its documentation keys, those starting `_`, are dropped
 * (`load.ts`). An object's schema names every key it takes and refuses
 * any other. So a misspelled key in an override is not ignored. It
 * stops the app or tool. The formats are checked by code: an address
 * by kit's `isAddress`, a signature by its `isSignature`, a url by
 * `URL`.
 *
 * A value a schema refuses stops the app or tool at startup with a
 * {@link ConfigError}. The error names the file and the key, worded for
 * a person:
 * `config rpc.json: "failover.ratePercentage" must be a whole number from 1 to 100`.
 * Each loader checks, after its schema, what a schema cannot say. An
 * example is one value measured against another.
 *
 * @module
 */
import { isAddress, isSignature } from "@solana/kit";
import { Ajv2020, type ErrorObject, type SchemaObject } from "ajv/dist/2020.js";
import {
  ConfigError,
  loadConfigFile,
  type Json,
  type ReadConfigText,
} from "./load.ts";

/** Addresses a server may bind to without being reachable from outside. */
export const BIND_HOSTS: ReadonlySet<string> = new Set([
  "127.0.0.1",
  "::1",
  "localhost",
]);

/** Where an address goes in an explorer's url template. */
export const ADDRESS_SLOT = "{address}";

/** Where a transaction's signature goes in an explorer's url template. */
export const SIGNATURE_SLOT = "{signature}";

/** Where a person's key goes in the url of an rpc service that needs one. */
export const KEY_SLOT = "{key}";

/**
 * Tells whether a string is an https url.
 *
 * @param value - The string.
 * @returns Whether it parses, as https.
 */
function isHttpsUrl(value: string): boolean {
  return URL.canParse(value) && new URL(value).protocol === "https:";
}

/**
 * Tells whether a string is an https url that holds one slot, once.
 *
 * @param value - The string.
 * @param slot - The slot, such as `{address}`.
 * @returns Whether it is such a template.
 */
function isUrlTemplate(value: string, slot: string): boolean {
  return value.split(slot).length === 2 && isHttpsUrl(value.replace(slot, "x"));
}

/** A format of a string in a config file. */
interface Format {
  /** Tells whether a string has the format. */
  readonly check: (value: string) => boolean;
  /** How a message names it. */
  readonly words: string;
  /**
   * Whether the string can hold a person's key. A message then says
   * what is wrong with it, and never repeats it.
   */
  readonly secret?: boolean;
}

/** What a key to an rpc service looks like. */
const PROVIDER_KEY_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

/**
 * Tells whether a text looks like a key to an rpc service: 8 to 64
 * letters, digits, dashes and underscores. A seed phrase does not, and
 * neither does a wallet's secret key, which is longer.
 *
 * @param text - The text.
 * @returns Whether it may be such a key.
 */
export function isProviderKey(text: string): boolean {
  return PROVIDER_KEY_PATTERN.test(text);
}

/** Each format config uses. */
const FORMATS: Readonly<Record<string, Format>> = {
  "solana-address": {
    check: (value) => isAddress(value),
    words: "base58, 32 bytes",
  },
  "solana-signature": {
    check: (value) => isSignature(value),
    words: "a transaction's signature: base58, 64 bytes",
  },
  "https-url": {
    check: (value) => isHttpsUrl(value) && !value.includes("{"),
    words: "an https URL, without a slot",
  },
  "endpoint-url": {
    check: (value) => isHttpsUrl(value) && !value.includes("{"),
    words: "an https URL, without a slot",
    secret: true,
  },
  "provider-key": {
    check: isProviderKey,
    words: "a key of 8 to 64 letters, digits, dashes and underscores",
    secret: true,
  },
  "address-url-template": {
    check: (value) => isUrlTemplate(value, ADDRESS_SLOT),
    words: `an https URL holding ${ADDRESS_SLOT} exactly once`,
  },
  "signature-url-template": {
    check: (value) => isUrlTemplate(value, SIGNATURE_SLOT),
    words: `an https URL holding ${SIGNATURE_SLOT} exactly once`,
  },
  "key-url-template": {
    check: (value) => isUrlTemplate(value, KEY_SLOT),
    words: `an https URL holding ${KEY_SLOT} exactly once`,
  },
};

/** A string with something in it. */
export const NAME: SchemaObject = { type: "string", minLength: 1 };

/** A base58 address, or a hash of the same 32 bytes. */
export const ADDRESS: SchemaObject = {
  type: "string",
  format: "solana-address",
};

/** A transaction's signature, which is also the transaction's name. */
export const SIGNATURE: SchemaObject = {
  type: "string",
  format: "solana-signature",
};

/** An https url, without a slot. */
export const HTTPS_URL: SchemaObject = { type: "string", format: "https-url" };

/** An rpc endpoint's https url. It can hold a key, so no message shows it. */
export const ENDPOINT_URL: SchemaObject = {
  type: "string",
  format: "endpoint-url",
};

/** A person's key to an rpc service. No message shows it. */
export const PROVIDER_KEY: SchemaObject = {
  type: "string",
  format: "provider-key",
};

/** An explorer's page for an address: an https url with `{address}`. */
export const ADDRESS_URL_TEMPLATE: SchemaObject = {
  type: "string",
  format: "address-url-template",
};

/** An explorer's page for a transaction: an https url with `{signature}`. */
export const SIGNATURE_URL_TEMPLATE: SchemaObject = {
  type: "string",
  format: "signature-url-template",
};

/** An rpc service that needs a key: an https url with `{key}`. */
export const KEY_URL_TEMPLATE: SchemaObject = {
  type: "string",
  format: "key-url-template",
};

/** `true` or `false`. */
export const BOOLEAN: SchemaObject = { type: "boolean" };

/** A host a local server binds to. */
export const BIND_HOST: SchemaObject = { enum: [...BIND_HOSTS] };

/**
 * A whole number's schema.
 *
 * @param minimum - The smallest allowed.
 * @param maximum - The largest allowed.
 * @returns The schema.
 */
export function whole(minimum: number, maximum: number): SchemaObject {
  return { type: "integer", minimum, maximum };
}

/** A port. */
export const PORT: SchemaObject = {
  type: "integer",
  minimum: 1,
  maximum: 65_535,
};

/**
 * An object's schema: these keys, each required unless named optional,
 * and no others.
 *
 * @param properties - Each key's schema.
 * @param optional - The keys that may be left out.
 * @returns The schema.
 */
export function strictObject(
  properties: Readonly<Record<string, SchemaObject>>,
  optional: ReadonlyArray<string> = [],
): SchemaObject {
  return {
    type: "object",
    properties,
    required: Object.keys(properties).filter((key) => !optional.includes(key)),
    additionalProperties: false,
  };
}

/**
 * An object keyed by names of the operator's choosing, such as
 * networks. Each value is of one schema.
 *
 * @param value - Each value's schema.
 * @returns The schema.
 */
export function byName(value: SchemaObject): SchemaObject {
  return {
    type: "object",
    propertyNames: { minLength: 1 },
    additionalProperties: value,
  };
}

/**
 * A schema that also takes `null`, which an override uses to clear a
 * default. The schema comes first. So a wrong value is told what it
 * must be. It is not told that it must be null.
 *
 * @param schema - The schema.
 * @returns It, or null.
 */
export function orNull(schema: SchemaObject): SchemaObject {
  return { anyOf: [schema, { type: "null" }] };
}

/**
 * Builds the Ajv that checks config. It is draft 2020-12, and strict.
 * So a schema with a keyword or format Ajv does not know is a bug. The
 * bug is refused when the schema compiles. The Ajv is also verbose, so
 * a message can name the value and its bounds.
 *
 * @returns The instance.
 */
function configAjv(): Ajv2020 {
  const ajv = new Ajv2020({ strict: true, allErrors: false, verbose: true });
  for (const [name, format] of Object.entries(FORMATS)) {
    ajv.addFormat(name, { type: "string", validate: format.check });
  }
  return ajv;
}

/**
 * Turns a JSON pointer into a dotted key, as messages name keys.
 *
 * @param pointer - Such as `/solana-mainnet/endpoints/0/http`.
 * @returns Such as `solana-mainnet.endpoints[0].http`.
 */
function dotted(pointer: string): string {
  return pointer
    .split("/")
    .slice(1)
    .map((part) => part.replaceAll("~1", "/").replaceAll("~0", "~"))
    .reduce(
      (path, part) =>
        /^\d+$/.test(part)
          ? `${path}[${part}]`
          : path === ""
            ? part
            : `${path}.${part}`,
      "",
    );
}

/**
 * Shows a value in a message.
 *
 * @param value - The value.
 * @returns A string as it is; anything else as JSON.
 */
function shown(value: unknown): string {
  return typeof value === "string" ? value : JSON.stringify(value);
}

/**
 * Says what a string's format needs, with the string as it was given,
 * unless that can hold a key.
 *
 * @param format - The format.
 * @param value - The value, as given.
 * @returns Such as `base58, 32 bytes: abc`.
 */
function formatNeeds(format: Format, value: unknown): string {
  return format.secret === true
    ? format.words
    : `${format.words}: ${shown(value)}`;
}

/**
 * Writes a bound as a person reads it, in full: `0.000000001`, never
 * `1e-9`.
 *
 * @param bound - A schema's `minimum` or `maximum`.
 * @returns It, as text.
 */
function plain(bound: unknown): string {
  return typeof bound === "number"
    ? bound.toLocaleString("en-US", {
        maximumFractionDigits: 20,
        useGrouping: false,
      })
    : String(bound);
}

/**
 * Says what a value of a type must be. When the value's schema has a
 * format, that is what the format needs.
 *
 * @param schema - The value's schema.
 * @param value - The value, as given.
 * @returns Such as `a whole number from 1 to 100`.
 */
function kindOf(schema: SchemaObject, value: unknown): string {
  const format =
    typeof schema.format === "string" ? FORMATS[schema.format] : undefined;
  if (format !== undefined) {
    return formatNeeds(format, value);
  }
  if (schema.type === "integer") {
    return `a whole number from ${String(schema.minimum)} to ${String(schema.maximum)}`;
  }
  if (schema.type === "number") {
    return `a number from ${plain(schema.minimum)} to ${plain(schema.maximum)}`;
  }
  if (schema.type === "string") {
    return "a non-empty string";
  }
  if (schema.type === "boolean") {
    return "true or false";
  }
  return schema.type === "array" ? "an array" : "an object";
}

/** How a message names an entry whose name is empty. */
const EMPTY_NAME = "(an empty name)";

/**
 * Says what is wrong in one schema error, and where. It names the key
 * holding the value. Or it names the key itself when its name is what
 * is wrong.
 *
 * @param error - Ajv's error, with its schema and value.
 * @returns The key, dotted, and what is wrong with it.
 */
function describe(error: ErrorObject): {
  readonly path: string;
  readonly detail: string;
} {
  const at = dotted(error.instancePath);
  /*- An entry whose name is empty is still an entry, and is named. */
  const key = error.propertyName === "" ? EMPTY_NAME : error.propertyName;
  const path = key === undefined ? at : at === "" ? key : `${at}.${key}`;
  const params = error.params as Record<string, unknown>;
  const schema = (error.parentSchema ?? {}) as SchemaObject;
  switch (error.keyword) {
    case "required": {
      const key = String(params.missingProperty);
      return {
        path: path === "" ? key : `${path}.${key}`,
        detail: "is missing",
      };
    }
    case "additionalProperties":
      return {
        path,
        detail: `has a key it does not take: ${String(params.additionalProperty)}`,
      };
    case "type":
    case "minimum":
    case "maximum":
    case "minLength":
      return { path, detail: `must be ${kindOf(schema, error.data)}` };
    case "maxLength":
      return {
        path,
        detail: `must be at most ${String(params.limit)} characters`,
      };
    case "uniqueItems": {
      const data = Array.isArray(error.data) ? error.data : [];
      const later = Number(params.j);
      return {
        path: `${path}[${later}]`,
        detail: `repeats ${path}[${String(params.i)}]: ${shown(data[later])}`,
      };
    }
    default:
      return { path, detail: detailOf(error, params, schema) };
  }
}

/**
 * Says how many entries a list may hold, by the bounds its schema sets.
 *
 * @param schema - The list's schema.
 * @returns Such as `from 1 to 10 are allowed`.
 */
function boundsOf(schema: SchemaObject): string {
  const min = typeof schema.minItems === "number" ? schema.minItems : null;
  const max = typeof schema.maxItems === "number" ? schema.maxItems : null;
  if (min !== null && max !== null) {
    return min === max
      ? `${min} are needed`
      : `from ${min} to ${max} are allowed`;
  }
  return max !== null
    ? `at most ${max} are allowed`
    : `at least ${String(min)} ${min === 1 ? "is" : "are"} needed`;
}

/**
 * Says what is wrong in a schema error about a value's content. That is
 * its format, a list's length, an allowed value, or a pattern.
 *
 * @param error - Ajv's error.
 * @param params - The error's parameters.
 * @param schema - The value's schema.
 * @returns What is wrong.
 */
function detailOf(
  error: ErrorObject,
  params: Record<string, unknown>,
  schema: SchemaObject,
): string {
  switch (error.keyword) {
    case "format": {
      const name = String(params.format);
      const format = FORMATS[name] ?? { check: () => true, words: name };
      return `must be ${formatNeeds(format, error.data)}`;
    }
    case "enum":
      return `must be one of: ${(params.allowedValues as ReadonlyArray<unknown>).join(", ")}`;
    case "const":
      return `must be ${JSON.stringify(params.allowedValue)}`;
    case "minItems":
    case "maxItems": {
      const held = Array.isArray(error.data) ? error.data.length : 0;
      return `holds ${held} ${held === 1 ? "entry" : "entries"}; ${boundsOf(schema)}`;
    }
    case "pattern":
      return `must be ${String(schema.description ?? `like ${String(params.pattern)}`)}: ${shown(error.data)}`;
    default:
      return error.message ?? "is not valid";
  }
}

/**
 * Builds the error for a value a loader refuses for what its schema
 * cannot say. The error is for one value measured against another, or a
 * path's length once absolute. It reads as the schema's own refusals
 * do.
 *
 * @param file - The file's name, such as `database.json`.
 * @param path - The key, dotted.
 * @param text - What is wrong with it.
 * @returns An error naming the file and the key.
 */
export function invalidValue(
  file: string,
  path: string,
  text: string,
): ConfigError {
  return new ConfigError(`config ${file}: "${path}" ${text}`);
}

/**
 * Builds the error for a config file that breaks its schema.
 *
 * @param file - The file's name, such as `rpc.json`.
 * @param error - Ajv's first error, if it gave one.
 * @returns An error naming the file and the key.
 */
function configError(
  file: string,
  error: ErrorObject | undefined,
): ConfigError {
  if (error === undefined) {
    return new ConfigError(`config ${file} is not valid`);
  }
  const { path, detail } = describe(error);
  return path === ""
    ? new ConfigError(`config ${file}: the file ${detail}`)
    : invalidValue(file, path, detail);
}

/**
 * Checks a config value against its schema.
 *
 * @param file - The file it came from, for messages.
 * @param schema - Its schema.
 * @param value - The value, parsed.
 * @returns The value, typed.
 * @throws {ConfigError} When it breaks its schema.
 */
export function checked<T>(file: string, schema: SchemaObject, value: Json): T {
  const validate = configAjv().compile<T>(schema);
  if (!validate(value)) {
    throw configError(file, validate.errors?.[0]);
  }
  return value;
}

/**
 * Loads a config file, its default with any override merged on top. It
 * then checks the file against its schema.
 *
 * @param file - The file's name, such as `rpc.json`.
 * @param schema - Its schema.
 * @param read - Reads config files; see `read-config.ts`.
 * @returns The file's object, typed.
 * @throws {ConfigError} When it is missing or malformed, or breaks its
 *   schema.
 */
export function loadChecked<T>(
  file: string,
  schema: SchemaObject,
  read: ReadConfigText,
): T {
  return checked<T>(file, schema, loadConfigFile(file, read));
}
