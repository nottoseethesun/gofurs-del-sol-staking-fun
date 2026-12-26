/**
 * The app's API, as the page and the server both know it: each path,
 * and the shape of each request's body.
 *
 * The page builds its requests from these (`app/staking/ui/`). The
 * server checks every body against its schema before it acts on it
 * (`api-schema.ts`). This module imports nothing, so the page's bundle
 * carries none of the server's code.
 *
 * @module
 */

/** Each path of the API. `{id}` stands for a transaction's id. */
export const API_PATHS = {
  /** GET: what the page needs once: names, the network, the explorer. */
  app: "/api/app",
  /** GET: the pool, and the wallet named by `?wallet=`. */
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
  /** GET: the Stats section's figures; `?wallet=` finds a holder. */
  stats: "/api/stats",
  /**
   * GET: a calendar file of a wallet's unlock dates. `?wallet=` names
   * the wallet, `?format=` one of {@link CALENDAR_FORMATS}, and
   * `?zone=` the browser's time zone.
   */
  calendar: "/api/calendar",
  /**
   * GET: the stakes of the wallet named by `?wallet=`, past and
   * present, for the timeline.
   */
  history: "/api/history",
  /** GET: how far the read of that wallet's past has got. */
  historyProgress: "/api/history/progress",
  /**
   * The chain's past as the page's browser keeps it
   * (`lib/staking/kept-past.ts`). POST: hands back what was kept, and
   * answers with the wallet's stakes over time as the app holds them.
   * GET: what is worth keeping now; `?wallet=` names the wallet.
   */
  kept: "/api/kept",
  /** GET: the rpc endpoints, and which one is in use. */
  rpc: "/api/rpc-endpoints",
  /** GET: the providers of the chain's past, in the order they are asked. */
  providers: "/api/history-providers",
  /** POST: adds a provider by its address, in front. */
  addProvider: "/api/history-providers/add",
  /** POST: sets the person's key to a provider that needs one. */
  providerKey: "/api/history-providers/key",
  /** POST: moves a provider to the front. */
  firstProvider: "/api/history-providers/first",
  /** POST: takes out a provider the person added, or a provider's key. */
  removeProvider: "/api/history-providers/remove",
  /**
   * How often the prices in US dollars are asked for. GET: what stands
   * now, and the choices. POST: picks another of them.
   */
  priceFrequency: "/api/price-frequency",
  /** GET: whether a newer release of the app is out. */
  updates: "/api/updates",
} as const;

/** The calendar formats the app writes, as `?format=` names them. */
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

/** A stake being considered. */
export interface PreviewBody {
  /** The wallet, when one is connected. */
  readonly wallet?: string;
  /** The tokens to stake, in the token's smallest unit: digits only. */
  readonly amount: string;
  /** The lock-up, in seconds. */
  readonly lockupSeconds: number;
}

/** A new stake. */
export interface StakeBody {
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
export interface StakeActionBody {
  /** The wallet. */
  readonly wallet: string;
  /** The stake's number among the wallet's stakes. */
  readonly nonce: number;
  /** Whether to turn wrapped SOL rewards into SOL. */
  readonly unwrap: boolean;
}

/** A transaction, as the wallet signed it. */
export interface SignedBody {
  /** The signed transaction, in base64. */
  readonly transaction: string;
}

/** A provider of the chain's past to add. */
export interface AddProviderBody {
  /** Its https address, as the person typed it. It can hold a key. */
  readonly address: string;
}

/** The person's key to a provider that needs one. */
export interface ProviderKeyBody {
  /** The provider's name. */
  readonly name: string;
  /** The key, or an address with the key in it, as the person typed it. */
  readonly key: string;
}

/** A provider in the list. */
export interface ProviderBody {
  /** Its name. */
  readonly name: string;
}

/** How often the prices in US dollars are to be asked for. */
export interface PriceFrequencyBody {
  /** The minutes from one asking to the next: one of the choices. */
  readonly minutes: number;
}

/** What the page hands back of the chain's past, as its browser kept it. */
export interface KeptBody {
  /** The pool's past, as it was kept. It is checked apart. */
  readonly pool?: Readonly<Record<string, unknown>>;
  /** The connected wallet, when there is one. */
  readonly wallet?: string;
  /** That wallet's past, as it was kept. It is checked apart. */
  readonly walletPast?: Readonly<Record<string, unknown>>;
}
