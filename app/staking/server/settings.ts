/**
 * Every setting the app starts with, but those of its logs: read from
 * `config/`, and checked. The client's own settings are among them.
 *
 * The logs' settings are read before all others, since the log says why
 * another is wrong (`index.ts`).
 *
 * @module
 */
import { loadClientSettings } from "../../../lib/config/client-settings.ts";
import {
  loadCalendarSettings,
  loadHistorySettings,
  loadPriceSettings,
  loadUpdateSettings,
} from "../../../lib/config/feature-settings.ts";
import type { ReadConfigText } from "../../../lib/config/load.ts";
import { loadLogoSettings } from "../../../lib/config/logo-settings.ts";
import { loadRpcSettings } from "../../../lib/config/rpc-settings.ts";
import {
  loadNetwork,
  loadPageSettings,
  loadServerSettings,
  loadTxSettings,
} from "../../../lib/config/settings.ts";
import {
  loadStakingSettings,
  loadStatsSettings,
} from "../../../lib/config/staking-settings.ts";
import type { StartOptions } from "./cli.ts";

/** Every setting the app starts with, but those of its logs. */
export type Settings = ReturnType<typeof loadSettings>;

/**
 * Loads every setting but those of the logs.
 *
 * @param options - The command's options.
 * @param read - Reads a config file's text.
 * @returns The settings.
 * @throws {ConfigError} For the first that is wrong.
 */
export function loadSettings(options: StartOptions, read: ReadConfigText) {
  const staking = loadStakingSettings(read);
  const server = loadServerSettings(read);
  return {
    server: { ...server, port: options.port ?? server.port },
    staking,
    network: loadNetwork(staking.network, read),
    rpc: loadRpcSettings(staking.network, read),
    tx: loadTxSettings(read),
    stats: loadStatsSettings(read),
    page: loadPageSettings(read),
    logo: loadLogoSettings(staking.mint, read),
    prices: loadPriceSettings(read),
    calendar: loadCalendarSettings(read),
    history: loadHistorySettings(read),
    updates: loadUpdateSettings(read),
    /*- What the client starts with, which its HTML brings along. */
    client: loadClientSettings(read),
  };
}
