/**
 * Tests of the API's routes about one transaction
 * (`app/staking/server/routes.ts`): the wait for news of it, the signed
 * bytes the wallet gave back, and the word that the person declined.
 * Each hands the tracker the id its path holds. A path whose id could
 * be anything else names no route.
 *
 * The tracker is a fake (`tests/helpers/server-fakes.ts`).
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { API_PATHS, txPath } from "../lib/staking/api-paths.ts";
import {
  errorOf,
  pageChange,
  pageRead,
  statusesOf,
} from "./helpers/http-requests.ts";
import { apiWorld } from "./helpers/server-fakes.ts";

describe("the routes about a transaction", () => {
  test("the wait for news names the transaction and the version the page has, and ends when the request does", async () => {
    const world = apiWorld();
    const request = pageRead(
      `${txPath(API_PATHS.transaction, "tx-9")}?after=3`,
    );
    const response = await world.handler(request);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      ...world.views.transaction,
      id: "tx-9",
      version: 4,
    });
    assert.deepEqual(world.calls, [
      { name: "wait", args: ["tx-9", 3, request.signal] },
    ]);
  });

  test("a wait that names no version is past version 0", async () => {
    const world = apiWorld();
    const path = txPath(API_PATHS.transaction, "tx-9");
    assert.deepEqual(
      await statusesOf(world.handler, [path, `${path}?after=`]),
      [200, 200],
    );
    assert.deepEqual(
      world.calls.map((call) => call.args[1]),
      [0, 0],
    );
  });

  test("a wait past a version that is no whole number is refused, and the tracker is not asked", async () => {
    const world = apiWorld();
    const path = txPath(API_PATHS.transaction, "tx-9");
    for (const after of ["-1", "1.5", "abc", "Infinity", "9007199254740993"]) {
      const response = await world.handler(pageRead(`${path}?after=${after}`));
      assert.equal(response.status, 400, after);
      assert.equal(await errorOf(response), "after must be a whole number.");
    }
    assert.deepEqual(world.calls, []);
  });

  test("a signed transaction reaches the tracker as the bytes its base64 holds", async () => {
    const world = apiWorld();
    const path = txPath(API_PATHS.signed, "tx-9");
    const response = await world.handler(
      pageChange(path, { transaction: "AQID" }),
    );
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      ...world.views.transaction,
      id: "tx-9",
      state: "sending",
    });
    await world.handler(pageChange(path, { transaction: "AQI=" }));
    /*- `AQID` is the bytes 1, 2 and 3 in base64, and `AQI=` is 1 and 2. */
    assert.deepEqual(world.calls, [
      { name: "signed", args: ["tx-9", Uint8Array.of(1, 2, 3)] },
      { name: "signed", args: ["tx-9", Uint8Array.of(1, 2)] },
    ]);
  });

  test("a declined transaction is recorded by its id, whatever the body holds", async () => {
    const world = apiWorld();
    const response = await world.handler(
      pageChange(txPath(API_PATHS.declined, "tx-9"), {}),
    );
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      ...world.views.transaction,
      id: "tx-9",
      state: "declined",
      done: true,
    });
    assert.deepEqual(world.calls, [{ name: "declined", args: ["tx-9"] }]);
  });

  test("an id may be 64 letters, digits and hyphens long, and no longer", async () => {
    const world = apiWorld();
    assert.deepEqual(
      await statusesOf(world.handler, [
        `/api/tx/${"a".repeat(64)}`,
        `/api/tx/${"a".repeat(65)}`,
      ]),
      [200, 404],
    );
    assert.deepEqual(
      world.calls.map((call) => call.args[0]),
      ["a".repeat(64)],
    );
  });

  test("a path whose id holds a dot, a slash or an escape names no route, and the tracker is not asked", async () => {
    const world = apiWorld();
    const paths = [
      "/api/tx/",
      "/api/tx/a.b",
      "/api/tx/a/b",
      "/api/tx/a%2Fb",
      "/api/tx/..%2Fapp",
      "/api/tx/a_b",
      "/api/tx/a%20b",
    ];
    assert.deepEqual(
      await statusesOf(world.handler, paths),
      paths.map(() => 404),
    );
    const change = await world.handler(pageChange("/api/tx/a.b/signed", {}));
    assert.equal(change.status, 404);
    assert.deepEqual(world.calls, []);
  });
});
