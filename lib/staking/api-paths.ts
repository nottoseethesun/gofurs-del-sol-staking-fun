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

/** What the page hands back of the chain's past, as its browser kept it. */
export interface KeptBody {
  /** The pool's past, as it was kept. It is checked apart. */
  readonly pool?: Readonly<Record<string, unknown>>;
  /** The connected wallet, when there is one. */
  readonly wallet?: string;
  /** That wallet's past, as it was kept. It is checked apart. */
  readonly walletPast?: Readonly<Record<string, unknown>>;
}
