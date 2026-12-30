/**
 * The app's API: each request the client makes, checked and handed to
 * the staking service (`lib/staking/service.ts`).
 *
 * A route does three things only: read the request, call the service,
 * and answer in JSON. Every refusal the service raises reaches the
 * client as a sentence it can show (`lib/http/respond.ts`).
 *
 * What a person set in the app comes along in the body of each request
 * whose answer goes by it (`lib/staking/api-paths.ts`). It is checked
 * there like the rest, and written down nowhere.
 *
 * A request that needs the network waits for it only so long
 * (`lib/http/deadline.ts`). Past the deadline, the client is told that
 * the network is slow, in a sentence, and asks again by itself. A
 * request that was to prepare a transaction prepares none then.
 *
 * The service is told as soon as a request that needs the chain's past is
 * over, also when its time is up or its browser is gone. A list of
 * providers that the request brought is let go then
 * (`lib/chain/past-lists.ts`).
 *
 * @module
 */
import { getBase64Encoder } from "@solana/kit";
import type { TxTracker } from "../../../lib/chain/tx-tracker.ts";
import { readJsonObject } from "../../../lib/http/body.ts";
import { untilOver, withDeadline } from "../../../lib/http/deadline.ts";
import { idOf, idPath } from "../../../lib/http/id-path.ts";
import type { Route } from "../../../lib/http/page-handler.ts";
import { HttpError, json } from "../../../lib/http/respond.ts";
import { API_PATHS } from "../../../lib/staking/api-paths.ts";
import {
  WITH_OWN_BYTES,
  type ApiBodies,
} from "../../../lib/staking/api-schema.ts";
import type { StakingService } from "../../../lib/staking/service.ts";
import type { ReleaseCheck } from "../../../lib/updates/release-check.ts";

/**
 * The running app, as the client asks for it once, when it opens. The
 * settings the client starts with are in its HTML already
 * (`lib/config/client-settings.ts`).
 */
export interface AppInfo {
  /** The app's name. */
  readonly name: string;
  /** The app's version. */
  readonly version: string;
  /**
   * The address of the coin's saved logo; `null` when none is saved
   * (`lib/token-logo/saved-logo.ts`).
   */
  readonly coinLogo: string | null;
  /** The address of the staking token's saved logo; `null` likewise. */
  readonly stakingLogo: string | null;
}

/** What the routes use. */
export interface RouteDeps {
  /** The running app. */
  readonly info: AppInfo;
  /** The staking service. */
  readonly service: StakingService;
  /** The record of the app's transactions. */
  readonly tracker: TxTracker;
  /** The check for a newer version of the app. */
  readonly updates: ReleaseCheck;
  /** Checks each request's body. */
  readonly bodies: ApiBodies;
  /** How long a request waits for the network, in milliseconds. */
  readonly readDeadlineMs: number;
  /** How long a read of the chain's past may take, in milliseconds. */
  readonly historyDeadlineMs: number;
  /**
   * The most characters a browser keeps of the chain's past, and so the
   * most a request brings of it. All of them are ASCII.
   */
  readonly keptCharacters: number;
}

/** What the client is told when a read waited too long for the network. */
export const SLOW_READ =
  "The network is slow to answer, so this could not be read in time. " +
  "The app keeps trying, and asks again by itself.";

/** What the client is told when a transaction was not prepared in time. */
export const SLOW_PREPARE =
  "The network is slow to answer, so the transaction could not be " +
  "prepared in time. Nothing was signed or sent. Try again in a moment.";

/** What the client is told when a wallet's past took too long to read. */
export const SLOW_HISTORY =
  "This wallet's past stakes took too long to read from the network. " +
  "Try again in a moment.";

/** What the client is told when the pool's past took too long to read. */
export const SLOW_ACTIVITY =
  "The pool's past took too long to read from the network. The app tries " +
  "again by itself.";

/** What the client is told when a path names no transaction. */
const NO_TRANSACTION = "The request names no transaction.";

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
  /*- Answers with what a read of the chain's past gives. It takes longer
      than the others, and has a deadline of its own. */
  const readPast = async <T>(
    request: Request,
    slow: string,
    work: (over: AbortSignal) => Promise<T>,
  ): Promise<Response> =>
    json(200, await untilOver(request, deps.historyDeadlineMs, slow, work));
  /*- Answers with a prepared transaction, or prepares none. */
  const prepare = async (
    work: (gaveUp: AbortSignal) => Promise<unknown>,
  ): Promise<Response> =>
    json(200, await withDeadline(deps.readDeadlineMs, SLOW_PREPARE, work));
  /*- Reads a body that brings the person's settings along. */
  const withOwn = async (request: Request): Promise<unknown> =>
    readJsonObject(request, WITH_OWN_BYTES);
  /*- Reads a body that also brings what the browser kept of the past. */
  const withKept = async (request: Request): Promise<unknown> =>
    readJsonObject(request, deps.keptCharacters + WITH_OWN_BYTES);
  return [
    {
      method: "GET",
      path: idPath(API_PATHS.app),
      handle: async () => json(200, deps.info),
    },
    {
      method: "POST",
      path: idPath(API_PATHS.overview),
      handle: async (request) => {
        const { wallet, fresh, own } = bodies.overview(await withOwn(request));
        return read(async () =>
          service.overview(wallet ?? null, fresh ?? false, own),
        );
      },
    },
    {
      method: "POST",
      path: idPath(API_PATHS.preview),
      handle: async (request) => {
        const body = bodies.preview(await withOwn(request));
        return read(async () =>
          service.preview(
            body.wallet ?? null,
            BigInt(body.amount),
            BigInt(body.lockupSeconds),
            body.own,
          ),
        );
      },
    },
    {
      method: "POST",
      path: idPath(API_PATHS.stake),
      handle: async (request) => {
        const body = bodies.stake(await withOwn(request));
        return prepare(async (gaveUp) =>
          service.prepareStake(
            {
              wallet: body.wallet,
              amount: BigInt(body.amount),
              lockupSeconds: BigInt(body.lockupSeconds),
              nonce: body.nonce,
            },
            gaveUp,
            body.own,
          ),
        );
      },
    },
    {
      method: "POST",
      path: idPath(API_PATHS.claim),
      handle: async (request) => {
        const { own, ...ask } = bodies.action(await withOwn(request));
        return prepare(async (gaveUp) =>
          service.prepareClaim(ask, gaveUp, own),
        );
      },
    },
    {
      method: "POST",
      path: idPath(API_PATHS.unstake),
      handle: async (request) => {
        const { own, ...ask } = bodies.action(await withOwn(request));
        return prepare(async (gaveUp) =>
          service.prepareUnstake(ask, gaveUp, own),
        );
      },
    },
    {
      method: "POST",
      path: idPath(API_PATHS.signed),
      handle: async (request, match) => {
        const body = bodies.signed(await withOwn(request));
        return json(
          200,
          tracker.signed(
            idOf(match, NO_TRANSACTION),
            Uint8Array.from(getBase64Encoder().encode(body.transaction)),
            body.own?.rpcOrder,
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
      method: "POST",
      path: idPath(API_PATHS.stats),
      handle: async (request) => {
        const { wallet, fresh, own } = bodies.stats(await withOwn(request));
        return read(async () =>
          service.stats(wallet ?? "", fresh ?? false, own),
        );
      },
    },
    {
      method: "POST",
      path: idPath(API_PATHS.activity),
      handle: async (request) => {
        const { own, ...asked } = bodies.activity(await withKept(request));
        return readPast(request, SLOW_ACTIVITY, async (over) =>
          service.activity(asked, over, own),
        );
      },
    },
    {
      method: "POST",
      path: idPath(API_PATHS.history),
      handle: async (request) => {
        const { own, ...asked } = bodies.history(await withKept(request));
        return readPast(request, SLOW_HISTORY, async (over) =>
          service.history(asked, over, own),
        );
      },
    },
    {
      method: "POST",
      path: idPath(API_PATHS.historyProgress),
      handle: async (request) => {
        const { wallet, own } = bodies.progress(await withOwn(request));
        return json(
          200,
          await service.historyProgress(wallet, request.signal, own),
        );
      },
    },
    {
      method: "POST",
      path: idPath(API_PATHS.handKept),
      handle: async (request) => {
        const { own, ...asked } = bodies.handKept(await withKept(request));
        return json(
          200,
          await untilOver(
            request,
            deps.readDeadlineMs,
            SLOW_READ,
            async (over) => service.handKept(asked, over, own),
          ),
        );
      },
    },
    {
      method: "POST",
      path: idPath(API_PATHS.calendar),
      /*- The file names the transaction that made each stake, which only
          the wallet's past tells. */
      handle: async (request) => {
        const { own, ...asked } = bodies.calendar(await withKept(request));
        return readPast(request, SLOW_HISTORY, async (over) =>
          service.calendar(asked, over, own),
        );
      },
    },
    {
      method: "GET",
      path: idPath(API_PATHS.updates),
      handle: async () => json(200, await deps.updates.check()),
    },
  ];
}
