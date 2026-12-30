/**
 * The routes of the Settings menu's two lists: the rpc endpoints, under
 * Network Connection, and the providers of the chain's past, under
 * History Providers.
 *
 * A person can rank the endpoints as they like, and the list of
 * providers is their own. Their browser keeps both. So each request
 * brings them along, and the answer to a change of the providers holds
 * the new list for the browser to keep. The server writes none of it
 * down. It holds a list of providers for the request that brings it, and
 * no longer (`lib/chain/past-lists.ts`). Of the orders, which are names
 * from `rpc.json` alone, it holds those that were used last
 * (`lib/chain/chain-orders.ts`).
 *
 * As every route of the app, each reads the request, calls what does
 * the work, and answers in JSON. A change that is refused reaches the
 * client as a sentence it can show, and has changed nothing. An
 * endpoint is told by its name alone, since its address can hold a key.
 *
 * @module
 */
import type { ChainOrders } from "../../../lib/chain/chain-orders.ts";
import type { OwnProvider } from "../../../lib/config/own-settings.ts";
import { readJsonObject } from "../../../lib/http/body.ts";
import { untilOver } from "../../../lib/http/deadline.ts";
import { idPath } from "../../../lib/http/id-path.ts";
import type { Route } from "../../../lib/http/page-handler.ts";
import { json } from "../../../lib/http/respond.ts";
import type { HistoryProviders } from "../../../lib/rpc/history-providers.ts";
import { API_PATHS, type OwnBody } from "../../../lib/staking/api-paths.ts";
import {
  WITH_OWN_BYTES,
  type ApiBodies,
} from "../../../lib/staking/api-schema.ts";

/** What the routes use. */
export interface SettingsRouteDeps {
  /** The rpc endpoints, in any order, and how each stands. */
  readonly orders: Pick<ChainOrders, "status">;
  /** The providers of the chain's past, and the changes of a list. */
  readonly providers: HistoryProviders;
  /** Checks each request's body. */
  readonly bodies: Pick<
    ApiBodies,
    | "endpoints"
    | "providers"
    | "addProvider"
    | "providerKey"
    | "providerOrder"
    | "provider"
  >;
  /** How long the check of a whole list may take, in milliseconds. */
  readonly checkDeadlineMs: number;
}

/** What the client is told when a list's check took too long. */
export const SLOW_CHECK =
  "The history providers took too long to answer. Try again in a moment.";

/**
 * The person's own list, as a request brought it along.
 *
 * @param body - The request's body, checked.
 * @returns The list; empty when the person set none.
 */
function listOf(body: OwnBody): ReadonlyArray<OwnProvider> {
  return body.own?.historyProviders ?? [];
}

/**
 * Builds the routes.
 *
 * @param deps - The providers, and the body checkers.
 * @returns The routes, for `createPageHandler`.
 */
export function settingsRoutes(deps: SettingsRouteDeps): ReadonlyArray<Route> {
  const { orders, providers, bodies } = deps;
  /*- Checks a request's body, and answers with what the work on it
      gives. */
  const post = <Body>(
    path: string,
    check: (body: unknown) => Body,
    work: (body: Body, request: Request) => Promise<unknown>,
  ): Route => ({
    method: "POST",
    path: idPath(path),
    handle: async (request) => {
      const body = check(await readJsonObject(request, WITH_OWN_BYTES));
      return json(200, await work(body, request));
    },
  });
  return [
    post(API_PATHS.rpc, bodies.endpoints, async (body) =>
      orders.status(body.own?.rpcOrder ?? []),
    ),
    post(API_PATHS.providers, bodies.providers, async (body, request) =>
      body.check === true
        ? untilOver(request, deps.checkDeadlineMs, SLOW_CHECK, async (over) =>
            providers.checked(listOf(body), over),
          )
        : providers.view(listOf(body)),
    ),
    post(API_PATHS.addProvider, bodies.addProvider, async (body, { signal }) =>
      providers.add(listOf(body), body.address, signal),
    ),
    post(API_PATHS.providerKey, bodies.providerKey, async (body, { signal }) =>
      providers.setKey(listOf(body), body.name, body.key, signal),
    ),
    post(API_PATHS.orderProviders, bodies.providerOrder, async (body) =>
      providers.setOrder(listOf(body), body.names),
    ),
    post(API_PATHS.removeProvider, bodies.provider, async (body) =>
      providers.remove(listOf(body), body.name),
    ),
  ];
}
