/**
 * Every file under `config/`, with the JSON Schema that checks it. The
 * build (`scripts/build-page/`) and the tests check the whole directory
 * with it. So a file that breaks its schema is found before the app
 * starts, and so is a file nothing reads.
 *
 * A file in `config/defaults/` must have a schema here. It is checked
 * with this machine's override merged, as the app reads it. A file in
 * `config/overrides/` must override a default. Any other JSON file
 * under `config/` has no reader, and is reported.
 *
 * @module
 */
import type { SchemaObject } from "ajv/dist/2020.js";
import { ConfigError, type ReadConfigText } from "./load.ts";
import { configReader, listConfigTree } from "./read-config.ts";
import { rpcFileSchema } from "./rpc-settings.ts";
import { loadChecked } from "./schema.ts";
import {
  chainsFileSchema,
  explorersFileSchema,
  pageFileSchema,
  serverFileSchema,
  transactionsFileSchema,
} from "./settings.ts";
import {
  calendarFileSchema,
  donationFileSchema,
  historyFileSchema,
  pricesFileSchema,
  updatesFileSchema,
} from "./feature-settings.ts";
import { loggingFileSchema } from "./log-settings.ts";
import { tokenLogoFileSchema } from "./logo-settings.ts";
import { spinFileSchema } from "./spin-settings.ts";
import { stakingFileSchema, statsFileSchema } from "./staking-settings.ts";

/**
 * What builds each default's schema, by file name. A schema is built
 * when it is asked for, and never as a module loads.
 */
export const LAYERED_FILE_SCHEMAS: Readonly<
  Record<string, () => SchemaObject>
> = {
  "calendar.json": calendarFileSchema,
  "chains.json": chainsFileSchema,
  "donation.json": donationFileSchema,
  "explorers.json": explorersFileSchema,
  "history.json": historyFileSchema,
  "logging.json": loggingFileSchema,
  "page.json": pageFileSchema,
  "prices.json": pricesFileSchema,
  "rpc.json": rpcFileSchema,
  "server.json": serverFileSchema,
  "spin.json": spinFileSchema,
  "staking.json": stakingFileSchema,
  "stats.json": statsFileSchema,
  "token-logo.json": tokenLogoFileSchema,
  "transactions.json": transactionsFileSchema,
  "updates.json": updatesFileSchema,
};

/**
 * Checks one file under `config/`.
 *
 * @param path - Its path from `config/`, such as `defaults/rpc.json`.
 * @param files - Every JSON file under `config/`.
 * @param read - Reads a layered file's text.
 * @throws {ConfigError} When the file breaks its schema, has none, or
 *   overrides nothing.
 */
function checkOne(
  path: string,
  files: ReadonlyArray<string>,
  read: ReadConfigText,
): void {
  const parts = path.split("/");
  const [first = "", second = ""] = parts;
  if (parts.length === 2 && first === "defaults") {
    const schema = Object.hasOwn(LAYERED_FILE_SCHEMAS, second)
      ? LAYERED_FILE_SCHEMAS[second]
      : undefined;
    if (schema === undefined) {
      throw new ConfigError(`config/${path} has no JSON Schema`);
    }
    loadChecked(second, schema(), read);
    return;
  }
  if (parts.length === 2 && first === "overrides") {
    if (!files.includes(`defaults/${second}`)) {
      throw new ConfigError(
        `config/${path} overrides no file in config/defaults/, so nothing reads it`,
      );
    }
    return;
  }
  throw new ConfigError(`config/${path} has no JSON Schema`);
}

/**
 * Checks a list of files under `config/`.
 *
 * @param files - Each file's path from `config/`.
 * @param read - Reads a layered file's text.
 * @returns Each problem found, one line each; empty when there is none.
 */
export function checkConfigFiles(
  files: ReadonlyArray<string>,
  read: ReadConfigText,
): ReadonlyArray<string> {
  const problems: Array<string> = [];
  for (const path of files) {
    try {
      checkOne(path, files, read);
    } catch (error) {
      if (!(error instanceof ConfigError)) {
        throw error;
      }
      problems.push(error.message);
    }
  }
  return problems;
}

/**
 * Checks every JSON file under the repository's `config/`.
 *
 * A folder that is named in place of `config/overrides/` is a person's
 * own, and can hold more than settings. So each default is checked with
 * its override from there, and no other file of the folder is reported.
 *
 * @param overrides - The folder the overrides come from, as a path;
 *   `null` for `config/overrides/`.
 * @returns Each problem found, one line each; empty when there is none.
 */
export function checkConfigTree(
  overrides: string | null,
): ReadonlyArray<string> {
  const files = listConfigTree().filter(
    (path) => overrides === null || !path.startsWith("overrides/"),
  );
  return checkConfigFiles(files, configReader(overrides));
}
