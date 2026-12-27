/**
 * The settings about the staking pool and its Stats section:
 * `config/defaults/staking.json` and `config/defaults/stats.json`, each
 * with this machine's override merged, checked and typed.
 *
 * `staking.json` names the staking program, the pool's account and the
 * token the pool must take. Every other account is read from the pool
 * itself (`lib/staking/pool-reader.ts`). So the file holds no address
 * the chain can tell the app. It also says how each mint is shown, and
 * whose holdings count as burned.
 *
 * @module
 */
import type { SchemaObject } from "ajv/dist/2020.js";
import type { ReadConfigText } from "./load.ts";
import {
  ADDRESS,
  ADDRESS_SLOT,
  ADDRESS_URL_TEMPLATE,
  HTTPS_URL,
  NAME,
  SIGNATURE,
  invalidValue,
  loadChecked,
  strictObject,
  whole,
} from "./schema.ts";

/** How one mint is shown. */
export interface TokenLabel {
  /** Its ticker, such as `GOFURS`. */
  readonly symbol: string;
  /** Its full name. */
  readonly name: string;
}

/** A link the page offers. */
export interface PageLink {
  /** What the link says. */
  readonly label: string;
  /** Where it goes. */
  readonly url: string;
}

/** The staking pool the app serves. */
export interface StakingSettings {
  /** The `chains.json` key of the pool's network. */
  readonly network: string;
  /** The staking program's address. */
  readonly program: string;
  /** The pool's account. */
  readonly stakePool: string;
  /** The mint the pool must take. */
  readonly mint: string;
  /** The mint whose rewards can be unwrapped to SOL. */
  readonly wrappedSolMint: string;
  /**
   * The pool's first two transactions, by signature, oldest first. A
   * provider of the chain's past that holds the first holds the whole
   * past of the pool.
   */
  readonly firstTransactions: readonly [string, string];
  /** Where the token can be bought, with the mint filled in. */
  readonly buy: PageLink;
  /** A page about the token's pool on a decentralized exchange. */
  readonly liquidityPool: PageLink;
  /** How each mint is shown, by its address. */
  readonly tokens: ReadonlyMap<string, TokenLabel>;
  /** Owners whose holdings of the token count as burned. */
  readonly burnAddresses: ReadonlyArray<string>;
  /** How many stake slots are looked up for a wallet. */
  readonly receiptSlots: number;
  /** Names for well-known holders, by address. */
  readonly holderLabels: ReadonlyMap<string, string>;
}

/** The heat maps' sizes. */
export interface HeatmapSettings {
  /** How many holders the heat maps show. */
  readonly top: number;
  /** How many holders above, and below, a searched wallet are shown. */
  readonly neighbors: number;
}

/** The Stats section's settings. */
export interface StatsSettings {
  /** How long the figures are kept before they are read again, in ms. */
  readonly cacheMs: number;
  readonly heatmap: HeatmapSettings;
  /** How many of the largest stakers are charted. */
  readonly topStakers: number;
  /** How many of the largest stakers are listed, each with its size. */
  readonly stakerList: number;
  /** The upper ends of the lock-up groups, in days, rising. */
  readonly lockupBucketDays: ReadonlyArray<number>;
}

/** The most stake slots one read can cover, beside the pool's accounts. */
export const MAX_RECEIPT_SLOTS = 80;

/** What a link says. */
const LINK_LABEL: SchemaObject = {
  type: "string",
  minLength: 1,
  maxLength: 40,
};

/**
 * Builds the schema of a map from an address to a value.
 *
 * @param value - The schema of each value.
 * @returns The map's schema.
 */
function byAddress(value: SchemaObject): SchemaObject {
  return {
    type: "object",
    propertyNames: { type: "string", format: "solana-address" },
    additionalProperties: value,
  };
}

/**
 * `staking.json`'s schema.
 *
 * @returns The schema.
 */
export function stakingFileSchema(): SchemaObject {
  return strictObject({
    network: NAME,
    program: ADDRESS,
    stakePool: ADDRESS,
    mint: ADDRESS,
    wrappedSolMint: ADDRESS,
    firstTransactions: {
      type: "array",
      items: SIGNATURE,
      minItems: 2,
      maxItems: 2,
      uniqueItems: true,
    },
    buy: strictObject({ label: LINK_LABEL, url: ADDRESS_URL_TEMPLATE }),
    liquidityPool: strictObject({ label: LINK_LABEL, url: HTTPS_URL }),
    tokens: byAddress(
      strictObject({
        symbol: { type: "string", minLength: 1, maxLength: 12 },
        name: { type: "string", minLength: 1, maxLength: 60 },
      }),
    ),
    burnAddresses: {
      type: "array",
      items: ADDRESS,
      maxItems: 5,
      uniqueItems: true,
    },
    receiptSlots: whole(1, MAX_RECEIPT_SLOTS),
    holderLabels: byAddress({ type: "string", minLength: 1, maxLength: 80 }),
  });
}

/**
 * `stats.json`'s schema.
 *
 * @returns The schema.
 */
export function statsFileSchema(): SchemaObject {
  return strictObject({
    cacheSeconds: whole(10, 86_400),
    heatmap: strictObject({
      top: whole(10, 400),
      neighbors: whole(5, 200),
    }),
    topStakers: whole(3, 25),
    stakerList: whole(10, 500),
    lockupBucketDays: {
      type: "array",
      items: whole(1, 100_000),
      minItems: 1,
      maxItems: 8,
      uniqueItems: true,
    },
  });
}

/** `staking.json`, as the file gives it. */
interface StakingFile {
  readonly network: string;
  readonly program: string;
  readonly stakePool: string;
  readonly mint: string;
  readonly wrappedSolMint: string;
  readonly firstTransactions: readonly [string, string];
  readonly buy: PageLink;
  readonly liquidityPool: PageLink;
  readonly tokens: Readonly<Record<string, TokenLabel>>;
  readonly burnAddresses: ReadonlyArray<string>;
  readonly receiptSlots: number;
  readonly holderLabels: Readonly<Record<string, string>>;
}

/** `stats.json`, as the file gives it. */
interface StatsFile {
  readonly cacheSeconds: number;
  readonly heatmap: HeatmapSettings;
  readonly topStakers: number;
  readonly stakerList: number;
  readonly lockupBucketDays: ReadonlyArray<number>;
}

/**
 * Loads the staking pool's settings.
 *
 * @param read - Reads a config file's text.
 * @returns The settings.
 * @throws {ConfigError} When `staking.json` breaks its schema.
 */
export function loadStakingSettings(read: ReadConfigText): StakingSettings {
  const file = loadChecked<StakingFile>(
    "staking.json",
    stakingFileSchema(),
    read,
  );
  return {
    network: file.network,
    program: file.program,
    stakePool: file.stakePool,
    mint: file.mint,
    wrappedSolMint: file.wrappedSolMint,
    firstTransactions: file.firstTransactions,
    buy: {
      label: file.buy.label,
      url: file.buy.url.replace(ADDRESS_SLOT, file.mint),
    },
    liquidityPool: file.liquidityPool,
    tokens: new Map(Object.entries(file.tokens)),
    burnAddresses: file.burnAddresses,
    receiptSlots: file.receiptSlots,
    holderLabels: new Map(Object.entries(file.holderLabels)),
  };
}

/**
 * Loads the Stats section's settings.
 *
 * @param read - Reads a config file's text.
 * @returns The settings.
 * @throws {ConfigError} When `stats.json` breaks its schema, or its
 *   lock-up groups do not rise.
 */
export function loadStatsSettings(read: ReadConfigText): StatsSettings {
  const file = loadChecked<StatsFile>("stats.json", statsFileSchema(), read);
  file.lockupBucketDays.forEach((days, index) => {
    const before = file.lockupBucketDays[index - 1];
    if (before !== undefined && days <= before) {
      throw invalidValue(
        "stats.json",
        `lockupBucketDays[${index}]`,
        `must be more than lockupBucketDays[${index - 1}] (${before})`,
      );
    }
  });
  return {
    cacheMs: file.cacheSeconds * 1_000,
    heatmap: file.heatmap,
    topStakers: file.topStakers,
    stakerList: file.stakerList,
    lockupBucketDays: file.lockupBucketDays,
  };
}
