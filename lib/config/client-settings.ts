/**
 * The settings the client starts with: what the files in `config/` say
 * of the part of the app that runs in the browser.
 *
 * They are built into the client's HTML (`settings-block.ts`). What a
 * person sets in the app's Settings menu is kept in their own browser,
 * and takes precedence (`own-settings.ts`).
 *
 * Whoever opens the app can read them. So each one is picked by name,
 * and a new setting of a file does not get into the client by itself.
 * The addresses of `rpc.json`, for the app's rpc endpoints and for the
 * providers of the chain's past, are never among them: an address in an
 * override can hold a key. The server alone uses those.
 *
 * @module
 */
import {
  loadDonationAddress,
  loadHistorySettings,
  loadPriceSettings,
  type BrowserKeeping,
} from "./feature-settings.ts";
import type { ReadConfigText } from "./load.ts";
import { loadLogoSettings } from "./logo-settings.ts";
import type { PriceChoices } from "./own-settings.ts";
import {
  loadExplorer,
  loadNetwork,
  loadPageSettings,
  type ExplorerSettings,
} from "./settings.ts";
import {
  loadStakingSettings,
  loadStatsSettings,
  type PageLink,
} from "./staking-settings.ts";

/** The settings the client starts with. */
export interface ClientSettings {
  /** What the app calls the network. */
  readonly network: string;
  /** What a browser wallet calls the network. */
  readonly walletChain: string;
  /** The block explorer the app links to. */
  readonly explorer: ExplorerSettings;
  /**
   * The staked token's symbol as text, such as `$gofurs`: what stands
   * in for the coin's logo wherever only text can stand.
   */
  readonly tokenText: string;
  /** Where the token can be bought: the link's label and its address. */
  readonly buy: PageLink;
  /** A page about the token's pool on a decentralized exchange. */
  readonly liquidityPool: PageLink;
  /** The mint whose rewards can be unwrapped to SOL. */
  readonly wrappedSolMint: string;
  /** How often the client reads the pool and the wallet again, in ms. */
  readonly refreshMs: number;
  /** How often it reads the Stats section's figures again, in ms. */
  readonly statsRefreshMs: number;
  /** How long it waits before it asks for a preview, in ms. */
  readonly previewDelayMs: number;
  /** The lock-ups the stake form offers at a press, in days. */
  readonly lockupPresetDays: ReadonlyArray<number>;
  /** How much of the chain's past the browser keeps. */
  readonly keptPast: BrowserKeeping;
  /** How often the prices in US dollars are asked for, and the choices. */
  readonly prices: PriceChoices;
  /** The address that a person can send a gift to. */
  readonly donationAddress: string;
}

/**
 * Loads the settings the client starts with.
 *
 * @param read - Reads a config file's text.
 * @returns The settings.
 * @throws {ConfigError} For the first file that is wrong.
 */
export function loadClientSettings(read: ReadConfigText): ClientSettings {
  const staking = loadStakingSettings(read);
  const network = loadNetwork(staking.network, read);
  const page = loadPageSettings(read);
  const { updateMinutes, updateChoices } = loadPriceSettings(read);
  return {
    network: network.label,
    walletChain: network.walletChain,
    explorer: loadExplorer(staking.network, read),
    tokenText: loadLogoSettings(staking.mint, read).text,
    buy: staking.buy,
    liquidityPool: staking.liquidityPool,
    wrappedSolMint: staking.wrappedSolMint,
    refreshMs: page.refreshMs,
    statsRefreshMs: loadStatsSettings(read).cacheMs,
    previewDelayMs: page.previewDelayMs,
    lockupPresetDays: page.lockupPresetDays,
    keptPast: loadHistorySettings(read).browser,
    prices: {
      updateMinutes,
      updateChoices: updateChoices.toSorted((one, other) => one - other),
    },
    donationAddress: loadDonationAddress(read),
  };
}
