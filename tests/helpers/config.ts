/**
 * Test helper: config readers that never see this machine's overrides.
 *
 * Every loader in `lib/config/` takes a {@link ReadConfigText}. Tests
 * pass one of these instead of the real reader. {@link memory} serves
 * files from a map. {@link shipped} reads the real defaults with the
 * overrides held out. So a local override cannot change a result.
 * {@link overriding} puts one override of a test's own on top of those
 * defaults, and {@link rpcSettingsWith} loads `rpc.json` so.
 *
 * @module
 */
import type { ConfigLayer, ReadConfigText } from "../../lib/config/load.ts";
import { readConfigText } from "../../lib/config/read-config.ts";
import {
  loadRpcSettings,
  type RpcSettings,
} from "../../lib/config/rpc-settings.ts";

/** The network the shipped `rpc.json` describes. */
export const MAINNET = "solana-mainnet";

/**
 * Builds a reader over in-memory files, keyed `layer/file`.
 *
 * @param files - File texts by `defaults/x.json` or `overrides/x.json`.
 * @returns A reader that answers `null` for any file not in the map.
 */
export function memory(files: Record<string, string>): ReadConfigText {
  return (layer: ConfigLayer, file: string) =>
    files[`${layer}/${file}`] ?? null;
}

/**
 * The shipped defaults alone, with this machine's overrides held out.
 *
 * @param layer - The layer asked for.
 * @param file - The file's name.
 * @returns The shipped file's text, or `null` for an override.
 */
export function shipped(layer: ConfigLayer, file: string): string | null {
  return layer === "defaults" ? readConfigText(layer, file) : null;
}

/**
 * The shipped defaults, with one override of a test's own.
 *
 * @param file - The file to override.
 * @param override - Its override.
 * @returns The reader.
 */
export function overriding(file: string, override: unknown): ReadConfigText {
  return (layer, name) =>
    layer === "overrides"
      ? name === file
        ? JSON.stringify(override)
        : null
      : shipped(layer, name);
}

/**
 * Loads the shipped network's rpc settings, with one override of
 * `rpc.json`.
 *
 * @param override - The override.
 * @returns The settings.
 */
export function rpcSettingsWith(override: unknown): RpcSettings {
  return loadRpcSettings(MAINNET, overriding("rpc.json", override));
}
