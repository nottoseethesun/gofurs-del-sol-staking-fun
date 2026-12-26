/**
 * Loads one configuration file. It is the shipped default under
 * `config/defaults/`. This machine's override from `config/overrides/`
 * is deep-merged on top.
 *
 * JSON has no comments. So keys starting with `_` carry documentation,
 * and are dropped on load. Objects merge key by key, arrays replace
 * whole, and `null` clears a value. The result is frozen all the way
 * down. So no caller can change it underneath another.
 *
 * A broken override fails loudly instead of falling back to the
 * default. A silent fallback can send traffic somewhere the operator
 * never meant. An example is a public RPC in place of a private one.
 * `settings.ts` then validates the merged result into typed settings.
 * So a wrong value also stops the app or tool at startup, naming its
 * file.
 *
 * See `config/README.md` for the same rules as the person who sets
 * the app up reads them.
 *
 * A caller gets the merged file, frozen, or an error that names the
 * file. The error never quotes the file: an override can hold a key.
 *
 * @module
 */
import { jsonMistake } from "./json-mistake.ts";

/** A parsed JSON value. */
export type Json =
  | null
  | boolean
  | number
  | string
  | ReadonlyArray<Json>
  | { readonly [key: string]: Json };

/** A JSON object: the shape of every config file. */
export type JsonObject = { readonly [key: string]: Json };

/** The two directories a config file can come from. */
export type ConfigLayer = "defaults" | "overrides";

/**
 * Reads one config file's text, or returns `null` when it does not
 * exist. `read-config.ts` reads the real directories; tests pass an
 * in-memory map.
 */
export type ReadConfigText = (
  layer: ConfigLayer,
  file: string,
) => string | null;

/** A config file that is missing, unreadable, malformed or invalid. */
export class ConfigError extends Error {
  override readonly name = "ConfigError";
}

/**
 * Reports whether a JSON value is an object. An array, a primitive or
 * `null` is not one.
 *
 * @param value - Any JSON value.
 * @returns `true` for a plain JSON object.
 */
export function isJsonObject(value: Json | undefined): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Removes every key that starts with `_`, at every depth.
 *
 * @param node - A parsed JSON value.
 * @returns A copy without documentation keys; arrays and primitives
 *   pass through, with arrays' elements stripped too.
 */
export function stripDocKeys(node: Json): Json {
  if (Array.isArray(node)) {
    return node.map(stripDocKeys);
  }
  if (!isJsonObject(node)) {
    return node;
  }
  const out: Record<string, Json> = {};
  for (const [key, value] of Object.entries(node)) {
    if (!key.startsWith("_")) {
      out[key] = stripDocKeys(value);
    }
  }
  return out;
}

/**
 * Merges an override on top of a default.
 *
 * Objects merge key by key, recursively, and the override's keys win.
 * An array or a primitive in the override replaces the default whole.
 * `null` clears it. Neither argument is changed.
 *
 * @param base - The default value.
 * @param over - The override, or `undefined` for none.
 * @returns The merged value.
 */
export function deepMerge(base: Json, over: Json | undefined): Json {
  if (over === undefined) {
    return base;
  }
  if (!isJsonObject(over) || !isJsonObject(base)) {
    return over;
  }
  const out: Record<string, Json> = { ...base };
  for (const [key, value] of Object.entries(over)) {
    out[key] = deepMerge(base[key] ?? null, value);
  }
  return out;
}

/**
 * Freezes a value and everything under it.
 *
 * @param node - A JSON value.
 * @returns The same value, frozen at every depth.
 */
function freezeDeep(node: Json): Json {
  if (typeof node === "object" && node !== null && !Object.isFrozen(node)) {
    Object.freeze(node);
    for (const value of Object.values(node)) {
      freezeDeep(value);
    }
  }
  return node;
}

/**
 * Parses a config file's text.
 *
 * @param label - What a message calls the file: its path, such as
 *   `config/defaults/rpc.json`, or `the override of rpc.json`. An
 *   override is named so because its folder is the person's own
 *   choice, and is not known here.
 * @param text - The file's contents.
 * @returns The parsed object, with documentation keys removed.
 * @throws {ConfigError} When the text is not JSON, or not an object.
 */
function parseObject(label: string, text: string): Json {
  let parsed: Json;
  try {
    parsed = JSON.parse(text) as Json;
  } catch {
    throw new ConfigError(`${label} is not JSON: ${jsonMistake(text)}`);
  }
  if (!isJsonObject(parsed)) {
    throw new ConfigError(`${label} must hold a JSON object`);
  }
  return stripDocKeys(parsed);
}

/**
 * Parses a config file that has no layers, such as `config/app.json`.
 * It is one file, read as it is.
 *
 * @param label - The file's path, for messages.
 * @param text - The file's contents.
 * @returns The parsed object, without documentation keys, frozen.
 * @throws {ConfigError} When the text is not JSON, or not an object.
 */
export function parseConfigObject(label: string, text: string): JsonObject {
  return freezeDeep(parseObject(label, text)) as JsonObject;
}

/**
 * Loads a config file: its default, with any override merged on top.
 *
 * @param file - The file's name, such as `rpc.json`.
 * @param read - Reads a layer's text; see {@link ReadConfigText}.
 * @returns The merged, frozen object.
 * @throws {ConfigError} When the default is missing, or either layer
 *   is malformed.
 */
export function loadConfigFile(file: string, read: ReadConfigText): JsonObject {
  const defaults = read("defaults", file);
  if (defaults === null) {
    throw new ConfigError(`config/defaults/${file} is missing`);
  }
  const base = parseObject(`config/defaults/${file}`, defaults);
  const override = read("overrides", file);
  const merged =
    override === null
      ? base
      : deepMerge(base, parseObject(`the override of ${file}`, override));
  return freezeDeep(merged) as JsonObject;
}
