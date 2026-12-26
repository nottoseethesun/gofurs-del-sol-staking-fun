/**
 * The app's rpc route. The page's Settings menu reads it, to show which
 * rpc endpoint is in use and each one's state. The route answers with
 * the endpoint list as the rpc decider holds it, in failover order.
 *
 * Endpoints are named, never shown by url. A url can hold an api key.
 * No answer ever holds a key.
 *
 * @module
 */
import type { RpcStatus } from "../rpc/rpc-decider.ts";
import type { Route } from "./page-handler.ts";
import { json } from "./respond.ts";

/** The decider's status, as the rpc route reaches it: names only. */
export interface RpcRoutesDeps {
  readonly status: () => RpcStatus;
}

/**
 * The rpc endpoint route.
 *
 * @param rpc - The decider's status.
 * @returns The routes, matched in order.
 */
export function rpcRoutes(rpc: RpcRoutesDeps): ReadonlyArray<Route> {
  return [
    {
      method: "GET",
      path: /^\/api\/rpc-endpoints$/,
      handle: async () => json(200, rpc.status()),
    },
  ];
}
