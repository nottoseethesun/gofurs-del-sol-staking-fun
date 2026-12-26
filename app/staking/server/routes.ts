/**
 * The app's API: each request the page makes, checked and handed to
 * the staking service (`lib/staking/service.ts`).
 *
 * A route does three things only: read the request, call the service,
 * and answer in JSON. Every refusal the service raises reaches the
 * page as a sentence it can show (`lib/http/respond.ts`).
 *
 * A request that needs the network waits for it only so long
 * (`lib/http/deadline.ts`). Past the deadline, the page is told that
 * the network is slow, in a sentence, and asks again by itself. A
 * request that was to prepare a transaction prepares none then.
 *
 * @module
 */
import { getBase64Encoder } from "@solana/kit";
import type { TxTracker } from "../../../lib/chain/tx-tracker.ts";
import { readJson, readJsonObject } from "../../../lib/http/body.ts";
import { withDeadline } from "../../../lib/http/deadline.ts";
import { idOf, idPath } from "../../../lib/http/id-path.ts";
import type { Route } from "../../../lib/http/page-handler.ts";
import { HttpError, json } from "../../../lib/http/respond.ts";
import {
  API_PATHS,
  CALENDAR_FORMATS,
  type CalendarFormat,
} from "../../../lib/staking/api-paths.ts";
import type { PageLink } from "../../../lib/config/staking-settings.ts";
import type { ApiBodies } from "../../../lib/staking/api-schema.ts";
import type { StakingService } from "../../../lib/staking/service.ts";
import type { ReleaseCheck } from "../../../lib/updates/release-check.ts";

/** What the page needs once, when it opens. */
export interface AppInfo {
  /** The app's name. */
  readonly name: string;
  /** The app's version. */
  readonly version: string;
  /** What the page calls the network. */
  readonly network: string;
  /** What a browser wallet calls the network. */
  readonly walletChain: string;
  /** The block explorer the page links to. */
  readonly explorer: {
    readonly name: string;
    readonly address: string;
    readonly transaction: string;
  };
  /**
   * What stands in front of an amount of the staked token: the address
   * of the coin's saved logo, which begins with a slash, or the
   * token's symbol as text (`lib/token-logo/saved-logo.ts`).
   */
  readonly tokenMark: string;
  /**
   * The token's symbol as text, such as `$gofurs`: what stands in for
   * the logo wherever only text can stand.
   */
  readonly tokenText: string;
  /** Where the token can be bought: the link's label and its address. */
  readonly buy: PageLink;
  /** The mint whose rewards can be unwrapped to SOL. */
  readonly wrappedSolMint: string;
  /** How often the page reads the pool and the wallet again, in ms. */
  readonly refreshMs: number;
  /** How often the page reads the Stats section's figures again, in ms. */
  readonly statsRefreshMs: number;
  /** How long the page waits before it asks for a preview, in ms. */
  readonly previewDelayMs: number;
  /** The lock-ups the stake form offers at a press, in days. */
  readonly lockupPresetDays: ReadonlyArray<number>;
  /** How much of the chain's past the page's browser keeps. */
  readonly keptPast: {
    /** How many wallets' pasts, the most recently seen. */
    readonly wallets: number;
    /** The most characters all of it may take; 0 keeps nothing. */
    readonly characters: number;
  };
}

/** What the routes use. */
export interface RouteDeps {
  /** What the page needs once. */
  readonly info: AppInfo;
  /** The staking service. */
  readonly service: StakingService;
  /** The record of the app's transactions. */
  readonly tracker: TxTracker;
  /** The check for a newer release of the app. */
  readonly updates: ReleaseCheck;
  /** Checks each request's body. */
  readonly bodies: ApiBodies;
  /** How long a request waits for the network, in milliseconds. */
  readonly readDeadlineMs: number;
  /** How long a read of a wallet's past may take, in milliseconds. */
  readonly historyDeadlineMs: number;
  /** The largest body of a hand-over of the kept past, in bytes. */
  readonly keptBodyBytes: number;
}

/** What the page is told when a read waited too long for the network. */
export const SLOW_READ =
  "The network is slow to answer, so this could not be read in time. " +
  "The app keeps trying, and the page asks again by itself.";

/** What the page is told when a transaction could not be prepared in time. */
export const SLOW_PREPARE =
  "The network is slow to answer, so the transaction could not be " +
  "prepared in time. Nothing was signed or sent. Try again in a moment.";

/** What the page is told when a wallet's past took too long to read. */
export const SLOW_HISTORY =
  "This wallet's past stakes took too long to read from the network. " +
  "The app keeps what it has read so far; try again in a moment.";

/** What the page is told when a path names no transaction. */
const NO_TRANSACTION = "The request names no transaction.";

/**
 * A query's wallet; `null` when the query names none.
 *
 * @param url - The request's address.
 * @returns The wallet's text, unchecked.
 */
function walletOf(url: URL): string | null {
  const wallet = url.searchParams.get("wallet");
  return wallet === null || wallet === "" ? null : wallet;
}

/**
 * The version a wait is past.
 *
 * @param url - The request's address.
 * @returns The version; 0 when the query names none.
 */
function afterOf(url: URL): number {
  const after = Number(url.searchParams.get("after") ?? "0");
  if (!Number.isSafeInteger(after) || after < 0) {
    throw new HttpError("after must be a whole number.", 400);
  }
  return after;
}

/** The most characters a time zone's name may have. */
const ZONE_LONGEST = 64;

/**
 * The calendar format a query names.
 *
 * @param url - The request's address.
 * @returns The format.
 */
function formatOf(url: URL): CalendarFormat {
  const asked = url.searchParams.get("format");
  const format = CALENDAR_FORMATS.find((item) => item === asked);
  if (format === undefined) {
    throw new HttpError(
      `format must be one of: ${CALENDAR_FORMATS.join(", ")}.`,
      400,
    );
  }
  return format;
}

/**
 * The time zone a query names.
 *
 * @param url - The request's address.
 * @returns The zone's name, unchecked; `UTC` when the query names none.
 */
function zoneOf(url: URL): string {
  const zone = url.searchParams.get("zone") ?? "UTC";
  if (zone.length > ZONE_LONGEST) {
    throw new HttpError("zone must be a time zone's name.", 400);
  }
  return zone;
}

/**
 * Builds the API's routes.
 *
 * @param deps - The service, the tracker and the body checkers.
 * @returns The routes, for `createPageHandler`.
 */
export function apiRoutes(deps: RouteDeps): ReadonlyArray<Route> {
  const { service, tracker, bodies } = deps;
  /*- Answers with what a read of the network gives, within the deadline. */
  const read = async <T>(work: () => Promise<T>): Promise<Response> =>
    json(200, await withDeadline(deps.readDeadlineMs, SLOW_READ, work));
  /*- Answers with what a wallet's past gives, whose read takes longer
      and has a deadline of its own. */
  const readPast = async <T>(work: () => Promise<T>): Promise<Response> =>
    json(200, await withDeadline(deps.historyDeadlineMs, SLOW_HISTORY, work));
  /*- Answers with a prepared transaction, or prepares none. */
  const prepare = async (
    work: (gaveUp: AbortSignal) => Promise<unknown>,
  ): Promise<Response> =>
    json(200, await withDeadline(deps.readDeadlineMs, SLOW_PREPARE, work));
  return [
    {
      method: "GET",
      path: idPath(API_PATHS.app),
      handle: async () => json(200, deps.info),
    },
    {
      method: "GET",
      path: idPath(API_PATHS.overview),
      handle: async (_request, _match, url) =>
        read(async () =>
          service.overview(
            walletOf(url),
            url.searchParams.get("fresh") === "1",
          ),
        ),
    },
    {
      method: "POST",
      path: idPath(API_PATHS.preview),
      handle: async (request) => {
        const body = bodies.preview(await readJsonObject(request));
        return read(async () =>
          service.preview(
            body.wallet ?? null,
            BigInt(body.amount),
            BigInt(body.lockupSeconds),
          ),
        );
      },
    },
    {
      method: "POST",
      path: idPath(API_PATHS.stake),
      handle: async (request) => {
        const body = bodies.stake(await readJsonObject(request));
        return prepare(async (gaveUp) =>
          service.prepareStake(
            {
              wallet: body.wallet,
              amount: BigInt(body.amount),
              lockupSeconds: BigInt(body.lockupSeconds),
              nonce: body.nonce,
            },
            gaveUp,
          ),
        );
      },
    },
    {
      method: "POST",
      path: idPath(API_PATHS.claim),
      handle: async (request) => {
        const body = bodies.action(await readJsonObject(request));
        return prepare(async (gaveUp) => service.prepareClaim(body, gaveUp));
      },
    },
    {
      method: "POST",
      path: idPath(API_PATHS.unstake),
      handle: async (request) => {
        const body = bodies.action(await readJsonObject(request));
        return prepare(async (gaveUp) => service.prepareUnstake(body, gaveUp));
      },
    },
    {
      method: "POST",
      path: idPath(API_PATHS.signed),
      handle: async (request, match) => {
        const body = bodies.signed(await readJsonObject(request));
        return json(
          200,
          tracker.signed(
            idOf(match, NO_TRANSACTION),
            Uint8Array.from(getBase64Encoder().encode(body.transaction)),
          ),
        );
      },
    },
    {
      method: "POST",
      path: idPath(API_PATHS.declined),
      handle: async (_request, match) =>
        json(200, tracker.declined(idOf(match, NO_TRANSACTION))),
    },
    {
      method: "GET",
      path: idPath(API_PATHS.transaction),
      handle: async (request, match, url) =>
        json(
          200,
          await tracker.wait(
            idOf(match, NO_TRANSACTION),
            afterOf(url),
            request.signal,
          ),
        ),
    },
    {
      method: "GET",
      path: idPath(API_PATHS.stats),
      handle: async (_request, _match, url) =>
        read(async () =>
          service.stats(
            url.searchParams.get("wallet") ?? "",
            url.searchParams.get("fresh") === "1",
          ),
        ),
    },
    {
      method: "GET",
      path: idPath(API_PATHS.history),
      handle: async (_request, _match, url) =>
        readPast(async () =>
          service.history(
            walletOf(url) ?? "",
            url.searchParams.get("fresh") === "1",
          ),
        ),
    },
    {
      method: "GET",
      path: idPath(API_PATHS.historyProgress),
      handle: async (_request, _match, url) =>
        json(200, service.historyProgress(walletOf(url) ?? "")),
    },
    {
      method: "POST",
      path: idPath(API_PATHS.kept),
      handle: async (request) => {
        const body = bodies.kept(await readJson(request, deps.keptBodyBytes));
        return read(async () => service.handKept(body));
      },
    },
    {
      method: "GET",
      path: idPath(API_PATHS.kept),
      handle: async (_request, _match, url) =>
        json(200, service.kept(walletOf(url))),
    },
    {
      method: "GET",
      path: idPath(API_PATHS.calendar),
      /*- The file names the transaction that made each stake, which only
          the wallet's past tells. */
      handle: async (_request, _match, url) =>
        readPast(async () =>
          service.calendar(walletOf(url) ?? "", formatOf(url), zoneOf(url)),
        ),
    },
    {
      method: "GET",
      path: idPath(API_PATHS.updates),
      handle: async () => json(200, await deps.updates.check()),
    },
  ];
}
