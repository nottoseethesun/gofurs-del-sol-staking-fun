/**
 * Tests of the app's rpc route (`lib/http/rpc-routes.ts`): a read of
 * the address the page's Settings menu asks answers with the rpc
 * decider's status, as it stands at that moment.
 *
 * The decider is a fake that gives a status of the test's own.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { Handler } from "../lib/http/node-adapter.ts";
import { createPageHandler } from "../lib/http/page-handler.ts";
import { rpcRoutes } from "../lib/http/rpc-routes.ts";
import type { RpcStatus } from "../lib/rpc/rpc-decider.ts";
import { API_PATHS } from "../lib/staking/api-paths.ts";
import { noLog } from "./helpers/base-log.ts";
import {
  LISTEN,
  SHARED_HEADERS,
  errorOf,
  pageChange,
  pageRead,
} from "./helpers/http-requests.ts";
import { sampleRpcStatus } from "./helpers/server-fakes.ts";

/**
 * Puts the rpc route behind the app's handler.
 *
 * @param status - Gives the decider's status.
 * @returns The handler.
 */
function handlerOver(status: () => RpcStatus): Handler {
  return createPageHandler({
    listen: LISTEN,
    files: new Map(),
    read: async () => {
      throw new Error("no page file is served here");
    },
    routes: rpcRoutes({ status }),
    log: noLog(),
  });
}

describe("the rpc route", () => {
  test("is at the address the page asks for the endpoints by", () => {
    assert.equal(API_PATHS.rpc, "/api/rpc-endpoints");
    const routes = rpcRoutes({ status: sampleRpcStatus });
    assert.equal(routes.length, 1);
    assert.equal(routes[0]?.method, "GET");
    assert.equal(routes[0]?.path.test(API_PATHS.rpc), true);
  });

  test("answers with the decider's status, endpoints in the decider's order", async () => {
    const response = await handlerOver(sampleRpcStatus)(
      pageRead(API_PATHS.rpc),
    );
    assert.equal(response.status, 200);
    assert.equal(
      response.headers.get("content-type"),
      "application/json; charset=utf-8",
    );
    for (const [name, value] of SHARED_HEADERS) {
      assert.equal(response.headers.get(name), value, name);
    }
    assert.deepEqual(await response.json(), {
      network: "testnet",
      current: "first",
      holdRemainingMs: 0,
      endpoints: [
        { name: "first", primary: true, state: "in use", why: null },
        { name: "second", primary: false, state: "standby", why: null },
      ],
    });
  });

  test("asks the decider afresh for each request", async () => {
    const failedOver: RpcStatus = {
      network: "testnet",
      current: "second",
      holdRemainingMs: 1_500,
      endpoints: [
        { name: "first", primary: true, state: "down", why: "no answer" },
        { name: "second", primary: false, state: "in use", why: null },
      ],
    };
    const statuses = [sampleRpcStatus(), failedOver];
    let asked = 0;
    const handler = handlerOver(() => {
      const status = statuses[asked] ?? failedOver;
      asked += 1;
      return status;
    });
    const before = await handler(pageRead(API_PATHS.rpc));
    assert.deepEqual(await before.json(), sampleRpcStatus());
    const after = await handler(pageRead(API_PATHS.rpc));
    assert.deepEqual(await after.json(), failedOver);
    assert.equal(asked, 2);
  });

  test("answers a read of that one address, and nothing else", async () => {
    let asked = 0;
    const handler = handlerOver(() => {
      asked += 1;
      return sampleRpcStatus();
    });
    const others = [
      pageRead("/api/rpc-endpoints/"),
      pageRead("/api/rpc-endpoints2"),
      pageRead("/api/rpc"),
      pageRead("/x/api/rpc-endpoints"),
      pageChange(API_PATHS.rpc, {}),
    ];
    for (const request of others) {
      const response = await handler(request);
      assert.equal(response.status, 404, request.url);
      assert.equal(await errorOf(response), "Not found.");
    }
    assert.equal(asked, 0);
  });
});
