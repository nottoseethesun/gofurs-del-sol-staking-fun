/**
 * The app's settings that are not about one staking pool: where its
 * server listens, which network it uses, where the page's explorer
 * links go, and how a transaction is budgeted and followed.
 *
 * Each loader reads one file from `config/defaults/`, with this
 * machine's override merged (`load.ts`), and checks it against the JSON
 * Schema beside it (`schema.ts`). A value the schema refuses stops the
 * app at startup, with a message that names the file and the key.
 *
 * Nothing here is read at load: the app's entry point calls each
 * loader, and hands the settings to the code that needs them.
 *
 * @module
 */
import type { SchemaObject } from "ajv/dist/2020.js";
import type { ReadConfigText } from "./load.ts";
import {
  ADDRESS_URL_TEMPLATE,
  BIND_HOST,
  NAME,
  PORT,
  SIGNATURE_URL_TEMPLATE,
  byName,
  invalidValue,
  loadChecked,
  strictObject,
  whole,
} from "./schema.ts";

/** Where a local server listens. */
export interface ServerSettings {
  readonly host: string;
  readonly port: number;
}

/** One network, as `chains.json` gives it. */
export interface NetworkSettings {
  /** The network's key in every config file. */
  readonly name: string;
  /** What the page calls it. */
  readonly label: string;
  /** The hash that tells it apart from every other network. */
  readonly genesisHash: string;
  /** The blockchain's own name, such as `Solana`. */
  readonly blockchain: string;
  /** What a browser wallet calls it: the Wallet Standard's chain id. */
  readonly walletChain: string;
  /** What GeckoTerminal calls it. */
  readonly geckoTerminalNetwork: string;
}

/** The block explorer the page links to. */
export interface ExplorerSettings {
  /** What the page calls it. */
  readonly name: string;
  /** An account's page, with `{address}` where the address goes. */
  readonly address: string;
  /** A transaction's page, with `{signature}` where its signature goes. */
  readonly transaction: string;
}

/** How the price of a compute unit is chosen. */
export interface PriorityFeeSettings {
  /** Which percentile of the recently paid fees is taken, 0 to 100. */
  readonly percentile: number;
  /** The least paid, in micro-lamports per compute unit. */
  readonly minMicroLamports: number;
  /** The most paid, in micro-lamports per compute unit. */
  readonly maxMicroLamports: number;
}

/** How a transaction is budgeted, sent and followed. */
export interface TxSettings {
  /** Added to the compute units a simulation used, in percent. */
  readonly unitMarginPercent: number;
  /** Added on top, for instructions a wallet adds before it signs. */
  readonly unitHeadroom: number;
  readonly priorityFee: PriorityFeeSettings;
  /** How long a transaction may wait for its signature, in ms. */
  readonly signatureMs: number;
  /** How often a signed transaction is sent again, in milliseconds. */
  readonly resendMs: number;
  /** How often its status is read, in milliseconds. */
  readonly statusMs: number;
  /** How long a call to the network may go unanswered, in milliseconds. */
  readonly answerMs: number;
  /**
   * How many reads must find no trace of a transaction, once it can
   * no longer land, before it is called expired.
   */
  readonly settleChecks: number;
  /** How many blocks a blockhash lasts, when the wallet replaced ours. */
  readonly validBlocks: number;
  /** How long a landed transaction is watched for finality, in ms. */
  readonly finalityMs: number;
  /** How long the page's wait for news is held open, in milliseconds. */
  readonly waitMs: number;
  /** How many transactions the app remembers once they have ended. */
  readonly remembered: number;
}

/**
 * `server.json`'s schema.
 *
 * @returns The schema.
 */
export function serverFileSchema(): SchemaObject {
  return strictObject({
    host: BIND_HOST,
    port: PORT,
  });
}

/** A price service's name for a network: small letters, digits, hyphens. */
const SERVICE_NAME: SchemaObject = {
  type: "string",
  pattern: "^[a-z0-9][a-z0-9-]*$",
  description: "small letters, digits and hyphens",
};

/**
 * `chains.json`'s schema: networks, by name.
 *
 * @returns The schema.
 */
export function chainsFileSchema(): SchemaObject {
  return byName(
    strictObject({
      label: NAME,
      blockchain: NAME,
      genesisHash: { type: "string", format: "solana-address" },
      walletChain: {
        type: "string",
        pattern: "^solana:[a-z]+$",
        description: "a Wallet Standard chain id, such as solana:mainnet",
      },
      geckoTerminalNetwork: SERVICE_NAME,
    }),
  );
}

/**
 * `explorers.json`'s schema: one explorer per network.
 *
 * @returns The schema.
 */
export function explorersFileSchema(): SchemaObject {
  return byName(
    strictObject({
      name: NAME,
      address: ADDRESS_URL_TEMPLATE,
      transaction: SIGNATURE_URL_TEMPLATE,
    }),
  );
}

/**
 * `transactions.json`'s schema.
 *
 * @returns The schema.
 */
export function transactionsFileSchema(): SchemaObject {
  return strictObject({
    unitMarginPercent: whole(0, 100),
    unitHeadroom: whole(0, 200_000),
    priorityFee: strictObject({
      percentile: whole(0, 100),
      minMicroLamports: whole(0, 100_000_000),
      maxMicroLamports: whole(0, 100_000_000),
    }),
    resendSeconds: whole(1, 30),
    statusSeconds: whole(1, 30),
    answerSeconds: whole(1, 120),
    settleChecks: whole(1, 100),
    validBlocks: whole(50, 300),
    finalitySeconds: whole(0, 300),
    signatureMinutes: whole(2, 1_440),
    waitSeconds: whole(1, 60),
    remembered: whole(1, 1_000),
  });
}

/** `transactions.json`, as the file gives it. */
interface TransactionsFile {
  readonly unitMarginPercent: number;
  readonly unitHeadroom: number;
  readonly priorityFee: PriorityFeeSettings;
  readonly resendSeconds: number;
  readonly statusSeconds: number;
  readonly answerSeconds: number;
  readonly settleChecks: number;
  readonly validBlocks: number;
  readonly finalitySeconds: number;
  readonly signatureMinutes: number;
  readonly waitSeconds: number;
  readonly remembered: number;
}

/**
 * Finds one network's entry in a file keyed by network.
 *
 * @param file - The file's name, for the message.
 * @param entries - The file's entries.
 * @param network - The network's key.
 * @returns The entry.
 * @throws {ConfigError} When the file has no such network.
 */
function entryOf<T>(
  file: string,
  entries: Readonly<Record<string, T>>,
  network: string,
): T {
  const entry = Object.hasOwn(entries, network) ? entries[network] : undefined;
  if (entry === undefined) {
    throw invalidValue(file, network, "is missing");
  }
  return entry;
}

/** How the page and the server keep what is shown current. */
export interface PageSettings {
  /** How often the page reads the pool and the wallet again, in ms. */
  readonly refreshMs: number;
  /** How long the server keeps a read of them, in milliseconds. */
  readonly overviewCacheMs: number;
  /** How long the page waits after a keystroke before it asks, in ms. */
  readonly previewDelayMs: number;
  /** How many wallets' reads the server keeps at once. */
  readonly walletsKept: number;
  /**
   * The lock-ups the stake form offers at a press, in days. The form
   * shows those the pool allows, with the pool's shortest and longest.
   */
  readonly lockupPresetDays: ReadonlyArray<number>;
  /** How long a request waits for the network, in milliseconds. */
  readonly readDeadlineMs: number;
  /** How long a read of a wallet's past may take, in milliseconds. */
  readonly historyDeadlineMs: number;
}

/**
 * `page.json`'s schema.
 *
 * @returns The schema.
 */
export function pageFileSchema(): SchemaObject {
  return strictObject({
    refreshSeconds: whole(5, 3_600),
    overviewCacheSeconds: whole(0, 300),
    previewDelayMs: whole(0, 5_000),
    walletsKept: whole(1, 1_000),
    lockupPresetDays: {
      type: "array",
      items: whole(1, 36_500),
      maxItems: 8,
      uniqueItems: true,
    },
    readDeadlineSeconds: whole(5, 600),
    historyDeadlineSeconds: whole(30, 3_600),
  });
}

/**
 * Loads how the page and the server keep what is shown current.
 *
 * @param read - Reads a config file's text.
 * @returns The settings, with every time in milliseconds.
 * @throws {ConfigError} When `page.json` breaks its schema.
 */
export function loadPageSettings(read: ReadConfigText): PageSettings {
  const file = loadChecked<{
    readonly refreshSeconds: number;
    readonly overviewCacheSeconds: number;
    readonly previewDelayMs: number;
    readonly walletsKept: number;
    readonly lockupPresetDays: ReadonlyArray<number>;
    readonly readDeadlineSeconds: number;
    readonly historyDeadlineSeconds: number;
  }>("page.json", pageFileSchema(), read);
  return {
    refreshMs: file.refreshSeconds * 1_000,
    overviewCacheMs: file.overviewCacheSeconds * 1_000,
    previewDelayMs: file.previewDelayMs,
    walletsKept: file.walletsKept,
    lockupPresetDays: file.lockupPresetDays,
    readDeadlineMs: file.readDeadlineSeconds * 1_000,
    historyDeadlineMs: file.historyDeadlineSeconds * 1_000,
  };
}

/**
 * Loads where the app's server listens.
 *
 * @param read - Reads a config file's text.
 * @returns The host and port.
 * @throws {ConfigError} When `server.json` breaks its schema.
 */
export function loadServerSettings(read: ReadConfigText): ServerSettings {
  return loadChecked<ServerSettings>("server.json", serverFileSchema(), read);
}

/**
 * Loads one network.
 *
 * @param network - The network's key, as `staking.json` names it.
 * @param read - Reads a config file's text.
 * @returns The network.
 * @throws {ConfigError} When `chains.json` breaks its schema or lacks
 *   the network.
 */
export function loadNetwork(
  network: string,
  read: ReadConfigText,
): NetworkSettings {
  const chains = loadChecked<
    Readonly<Record<string, Omit<NetworkSettings, "name">>>
  >("chains.json", chainsFileSchema(), read);
  return { name: network, ...entryOf("chains.json", chains, network) };
}

/**
 * Loads the explorer the page links to, for one network.
 *
 * @param network - The network's key.
 * @param read - Reads a config file's text.
 * @returns The explorer.
 * @throws {ConfigError} When `explorers.json` breaks its schema or
 *   lacks the network.
 */
export function loadExplorer(
  network: string,
  read: ReadConfigText,
): ExplorerSettings {
  const explorers = loadChecked<Readonly<Record<string, ExplorerSettings>>>(
    "explorers.json",
    explorersFileSchema(),
    read,
  );
  return entryOf("explorers.json", explorers, network);
}

/**
 * Loads how a transaction is budgeted, sent and followed.
 *
 * @param read - Reads a config file's text.
 * @returns The settings, with every time in milliseconds.
 * @throws {ConfigError} When `transactions.json` breaks its schema, or
 *   its least priority fee is above its most.
 */
export function loadTxSettings(read: ReadConfigText): TxSettings {
  const file = loadChecked<TransactionsFile>(
    "transactions.json",
    transactionsFileSchema(),
    read,
  );
  const { minMicroLamports, maxMicroLamports } = file.priorityFee;
  if (minMicroLamports > maxMicroLamports) {
    throw invalidValue(
      "transactions.json",
      "priorityFee.minMicroLamports",
      `must be at most priorityFee.maxMicroLamports (${maxMicroLamports})`,
    );
  }
  return {
    unitMarginPercent: file.unitMarginPercent,
    unitHeadroom: file.unitHeadroom,
    priorityFee: file.priorityFee,
    resendMs: file.resendSeconds * 1_000,
    statusMs: file.statusSeconds * 1_000,
    answerMs: file.answerSeconds * 1_000,
    settleChecks: file.settleChecks,
    validBlocks: file.validBlocks,
    finalityMs: file.finalitySeconds * 1_000,
    signatureMs: file.signatureMinutes * 60_000,
    waitMs: file.waitSeconds * 1_000,
    remembered: file.remembered,
  };
}
