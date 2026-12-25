/**
 * Reads config files from the project's `config/` directory.
 *
 * The one module that touches the disk for configuration. Everything
 * else takes a reader function, such as {@link ReadConfigText}. So
 * tests pass an in-memory map instead. A file name must be a bare
 * `name.json`. So a path never leaves `config/` and its two layers.
 *
 * The defaults always come from the project's own `config/defaults/`.
 * The overrides come from `config/overrides/` beside them, unless the
 * app was started with another folder for them ({@link configReader}).
 * A copy of the app installed from npm is replaced whole by an update,
 * so its overrides belong in a folder outside it.
 *
 * @module
 */
import { readFileSync, readdirSync } from "node:fs";
import { sep } from "node:path";
import { pathToFileURL } from "node:url";
import { isMissing } from "../storage/build-file.ts";
import { ConfigError, type ConfigLayer, type ReadConfigText } from "./load.ts";

/** The repository's `config/` directory. */
const CONFIG_DIR = new URL("../../config/", import.meta.url);

/** A bare config file name: lower case, digits, `-` and `_`, then `.json`. */
const FILE_NAME = /^[a-z0-9_-]+\.json$/;

/**
 * Reads a file's text, or `null` when it does not exist.
 *
 * @param url - The file.
 * @param label - Its path, for messages.
 * @returns The text, or `null`.
 * @throws {ConfigError} When the file exists but cannot be read.
 */
function readText(url: URL, label: string): string | null {
  try {
    return readFileSync(url, "utf8");
  } catch (error) {
    if (isMissing(error)) {
      return null;
    }
    const reason = error instanceof Error ? error.message : String(error);
    throw new ConfigError(`${label} cannot be read: ${reason}`);
  }
}

/**
 * Checks that a name is a bare config file name.
 *
 * @param file - The name.
 * @throws {ConfigError} When it is not a bare `.json` name.
 */
function checkFileName(file: string): void {
  if (!FILE_NAME.test(file)) {
    throw new ConfigError(`not a config file name: ${JSON.stringify(file)}`);
  }
}

/**
 * Reads one layered config file's text.
 *
 * @param layer - `defaults` or `overrides`.
 * @param file - A bare file name, such as `rpc.json`.
 * @returns The file's text, or `null` when it does not exist.
 * @throws {ConfigError} When the name is not a bare `.json` name. Also
 *   when the file exists but cannot be read.
 */
export function readConfigText(
  layer: ConfigLayer,
  file: string,
): string | null {
  return readText(layeredConfigUrl(layer, file), `config/${layer}/${file}`);
}

/**
 * Where a layered config file is.
 *
 * @param layer - `defaults` or `overrides`.
 * @param file - A bare file name, such as `rpc.json`.
 * @returns Its location.
 * @throws {ConfigError} When the name is not a bare `.json` name.
 */
function layeredConfigUrl(layer: ConfigLayer, file: string): URL {
  checkFileName(file);
  return new URL(`${layer}/${file}`, CONFIG_DIR);
}

/**
 * Builds a reader whose overrides come from a folder of the person's
 * choosing.
 *
 * @param overridesDir - The folder that holds the overrides, as a path;
 *   `null` for the project's own `config/overrides/`.
 * @returns The reader.
 */
export function configReader(overridesDir: string | null): ReadConfigText {
  if (overridesDir === null) {
    return readConfigText;
  }
  const folder = pathToFileURL(`${overridesDir}${sep}`);
  return (layer, file) => {
    if (layer === "defaults") {
      return readConfigText(layer, file);
    }
    checkFileName(file);
    return readText(new URL(file, folder), `${overridesDir}${sep}${file}`);
  };
}

/**
 * Lists every JSON file under `config/`, at any depth. Each is listed
 * by its path from `config/`, such as `defaults/rpc.json`. The list is
 * for a check that covers the whole directory (`file-schemas.ts`).
 *
 * @returns The paths, `/`-separated, sorted.
 * @throws When the directory cannot be read.
 */
export function listConfigTree(): ReadonlyArray<string> {
  return readdirSync(CONFIG_DIR, { recursive: true, encoding: "utf8" })
    .map((path) => path.split(sep).join("/"))
    .filter((path) => path.endsWith(".json"))
    .sort();
}
