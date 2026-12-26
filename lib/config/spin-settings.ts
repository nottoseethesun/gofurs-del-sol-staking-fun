/**
 * How `npm run spec` runs SPIN, from `spin.json`: the most RAM one
 * search may use. A search never uses more than half the machine's RAM
 * either (`scripts/spec/runs.ts`). So the cap matters on a machine with
 * more than twice as much. A machine raises the cap in its own
 * `config/overrides/spin.json`.
 *
 * @module
 */
import type { SchemaObject } from "ajv/dist/2020.js";
import type { ReadConfigText } from "./load.ts";
import { loadChecked, strictObject, whole } from "./schema.ts";

/**
 * `spin.json`: the most RAM one search may use, in GB.
 *
 * @returns The schema.
 */
export function spinFileSchema(): SchemaObject {
  return strictObject({
    memoryCapGb: whole(1, 1024),
  });
}

/** How `npm run spec` runs SPIN. */
export interface SpinSettings {
  /** The most RAM one search may use, in MB. */
  readonly memoryCapMb: number;
}

/**
 * Loads how `npm run spec` runs SPIN, from `spin.json`.
 *
 * @param read - Reads config files; see `read-config.ts`.
 * @returns The validated settings.
 * @throws {ConfigError} When the file is missing or malformed, or breaks
 *   its schema.
 */
export function loadSpinSettings(read: ReadConfigText): SpinSettings {
  const { memoryCapGb } = loadChecked<{ readonly memoryCapGb: number }>(
    "spin.json",
    spinFileSchema(),
    read,
  );
  return { memoryCapMb: memoryCapGb * 1024 };
}
