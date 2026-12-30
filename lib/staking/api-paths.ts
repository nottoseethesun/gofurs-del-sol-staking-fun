/**
 * The app's API, as the client and the server both know it: each path,
 * and the shape of each request's body.
 *
 * The client builds its requests from these (`app/staking/ui/`). The
 * server checks every body against its schema before it acts on it
 * (`api-schema.ts`). This module imports only types, so the client's
 * bundle carries none of the server's code.
 *
 * What a person set in the app is kept in their browser alone. So a
 * request whose answer goes by it brings it along ({@link OwnBody}), and
 * is a POST, also where it only reads: the settings can hold a key, and
 * a request's address can end up in a log on the way.
 *
 * A request that the chain's past is read for also brings what the
 * browser kept of that past, and the answer has what it is to keep next
 * (`lib/staking/kept-exchange.ts`).
 *
 * @module
 */
import type { OwnSettings } from "../config/own-settings.ts";

/** Each path of the API. `{id}` stands for a transaction's id. */
export const API_PATHS = {
  /** GET: the running app: its name, its version, and the coin's mark. */
  app: "/api/app",
  /** POST: the pool, and the wallet the body names. */
  overview: "/api/overview",
  /** POST: what a stake being considered would be. */
  preview: "/api/preview",
  /** POST: prepares a new stake. */
  stake: "/api/stake",
  /** POST: prepares a claim of a stake's rewards. */
  claim: "/api/claim",
  /** POST: prepares an unstake. */
  unstake: "/api/unstake",
  /** GET: a transaction's state, once past `?after=`. */
  transaction: "/api/tx/{id}",
  /** POST: the transaction as the wallet signed it. */
  signed: "/api/tx/{id}/signed",
  /** POST: the person declined the transaction in the wallet. */
  declined: "/api/tx/{id}/declined",
  /** POST: the Stats section's figures; a wallet's address finds it. */
  stats: "/api/stats",
  /** POST: the pool's past: its transactions by day, for the map. */
  activity: "/api/activity",
  /** POST: a calendar file of a wallet's unlock dates. */
  calendar: "/api/calendar",
  /** POST: a wallet's stakes, past and present, for the timeline. */
  history: "/api/history",
  /** POST: how far the read of a wallet's past has got. */
  historyProgress: "/api/history/progress",
  /**
   * POST: hands back what the browser kept of a wallet's past
   * (`lib/staking/kept-past.ts`), and answers with the wallet's stakes
   * over time as the app holds them, with nothing read of its past.
   */
  handKept: "/api/kept/hand",
  /** POST: the rpc endpoints, in the order they are asked, and their state. */
  rpc: "/api/rpc-endpoints",
  /** POST: the providers of the chain's past, in the order they are asked. */
  providers: "/api/history-providers",
  /** POST: adds a provider by its address, in front. */
  addProvider: "/api/history-providers/add",
  /** POST: sets the person's key to a provider that needs one. */
  providerKey: "/api/history-providers/key",
  /** POST: puts the providers into another order. */
  orderProviders: "/api/history-providers/order",
  /** POST: takes out a provider the person added, or a provider's key. */
  removeProvider: "/api/history-providers/remove",
  /** GET: whether a newer version of the app is out, and how to get it. */
  updates: "/api/updates",
} as const;

/** The calendar formats the app writes, as a request names them. */
export const CALENDAR_FORMATS = ["ics", "google-csv", "outlook-csv"] as const;

/** One of the calendar formats. */
export type CalendarFormat = (typeof CALENDAR_FORMATS)[number];

/**
 * A transaction's path.
 *
 * @param path - One of the paths with `{id}` in it.
 * @param id - The transaction's id.
 * @returns The path for that transaction.
 */
export function txPath(
  path: (typeof API_PATHS)["transaction" | "signed" | "declined"],
  id: string,
): string {
  return path.replace("{id}", encodeURIComponent(id));
}

/** What a request brings along when its answer goes by it. */
export interface OwnBody {
  /** What the person set in the app; left out when nothing is set. */
  readonly own?: OwnSettings;
}

/** A read of the pool and a wallet. */
export interface OverviewBody extends OwnBody {
  /** The wallet, when one is connected. */
  readonly wallet?: string;
  /** Whether the server is to read the network again. */
  readonly fresh?: boolean;
}

/** A read of the Stats section's figures. */
export interface StatsBody extends OwnBody {
  /** The address to find among the holders, as the person typed it. */
  readonly wallet?: string;
  /** Whether the server is to read the network again. */
  readonly fresh?: boolean;
}

/** A past, as the browser kept it. It is checked apart. */
type Kept = Readonly<Record<string, unknown>>;

/** A read of the pool's past. */
export interface ActivityBody extends OwnBody {
  /** The pool's past, as the browser kept it. */
  readonly pool?: Kept;
  /** Whether the server is to read the network again. */
  readonly fresh?: boolean;
}

/** A read of a wallet's stakes over time. */
export interface HistoryBody extends OwnBody {
  /** The wallet. */
  readonly wallet: string;
  /** The wallet's past, as the browser kept it. */
  readonly walletPast?: Kept;
  /** Whether the server is to read the network again. */
  readonly fresh?: boolean;
}

/** A question about the read of a wallet's past. */
export interface ProgressBody extends OwnBody {
  /** The wallet. */
  readonly wallet: string;
}

/** A calendar file to make. */
export interface CalendarBody extends OwnBody {
  /** The wallet whose stakes the file is of. */
  readonly wallet: string;
  /** The file's format. */
  readonly format: CalendarFormat;
  /** The browser's time zone, such as `Europe/Berlin`. */
  readonly zone: string;
  /** The wallet's past, as the browser kept it. */
  readonly walletPast?: Kept;
}

/** A stake being considered. */
export interface PreviewBody extends OwnBody {
  /** The wallet, when one is connected. */
  readonly wallet?: string;
  /** The tokens to stake, in the token's smallest unit: digits only. */
  readonly amount: string;
  /** The lock-up, in seconds. */
  readonly lockupSeconds: number;
}

/** A new stake. */
export interface StakeBody extends OwnBody {
  /** The wallet. */
  readonly wallet: string;
  /** The tokens to stake, in the token's smallest unit: digits only. */
  readonly amount: string;
  /** The lock-up, in seconds. */
  readonly lockupSeconds: number;
  /** The stake's number: the one the page showed as the wallet's next. */
  readonly nonce: number;
}

/** A claim or an unstake. */
export interface StakeActionBody extends OwnBody {
  /** The wallet. */
  readonly wallet: string;
  /** The stake's number among the wallet's stakes. */
  readonly nonce: number;
  /** Whether to turn wrapped SOL rewards into SOL. */
  readonly unwrap: boolean;
}

/** A transaction, as the wallet signed it. */
export interface SignedBody extends OwnBody {
  /** The signed transaction, in base64. */
  readonly transaction: string;
}

/** A read of how the app's rpc endpoints stand. */
export type EndpointsBody = OwnBody;

/** A read of how the providers of the chain's past stand. */
export interface ProvidersBody extends OwnBody {
  /**
   * Whether those of a list of the person's own are to be checked for the
   * answer.
   */
  readonly check?: boolean;
}

/** A provider of the chain's past to add. */
export interface AddProviderBody extends OwnBody {
  /** Its https address, as the person typed it. It can hold a key. */
  readonly address: string;
}

/** The person's key to a provider that needs one. */
export interface ProviderKeyBody extends OwnBody {
  /** The provider's name. */
  readonly name: string;
  /** The key, or an address with the key in it, as the person typed it. */
  readonly key: string;
}

/** Another order of the providers of the chain's past. */
export interface ProviderOrderBody extends OwnBody {
  /** Their names, in the new order. */
  readonly names: ReadonlyArray<string>;
}

/** A provider in the list. */
export interface ProviderBody extends OwnBody {
  /** Its name. */
  readonly name: string;
}

/** What the client hands back of a wallet's past, as its browser kept it. */
export interface HandKeptBody extends OwnBody {
  /** The wallet. */
  readonly wallet: string;
  /** The wallet's past, as the browser kept it. */
  readonly walletPast?: Kept;
}
