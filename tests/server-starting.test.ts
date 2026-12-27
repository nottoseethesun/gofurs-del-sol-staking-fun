/**
 * Tests of what the app answers from the moment it has its port until it
 * is ready (`app/staking/server/starting.ts`): the page and its files as
 * always, and a gentle 503 from every address of the API, which names
 * the app. A second start of the app knows the running one by that name
 * (`one-copy.test.ts`).
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { SERVED } from "../app/staking/server/app-files.ts";
import {
  STILL_STARTING,
  startingHandler,
} from "../app/staking/server/starting.ts";
import type { Handler } from "../lib/http/node-adapter.ts";
import { API_PATHS } from "../lib/staking/api-paths.ts";
import { logInto } from "./helpers/base-log.ts";
import { LISTEN, pageChange, pageRead } from "./helpers/http-requests.ts";
import { SMALL_PAGE } from "./helpers/server-app.ts";

/** The app's name. */
const NAME = "The App";

/** What every address of the API answers. */
const ANSWER = { name: NAME, error: STILL_STARTING };

/**
 * Makes what answers while the app starts, over a small page.
 *
 * @param lines - Takes each line it logs.
 * @returns The handler.
 */
function starting(lines: Array<string> = []): Handler {
  return startingHandler(NAME, {
    listen: LISTEN,
    files: SERVED,
    read: async (file) => new TextEncoder().encode(SMALL_PAGE[file] ?? ""),
    log: logInto(lines),
  });
}

describe("the app, while it starts", () => {
  test("serves the page and its files as always", async () => {
    const handler = starting();
    for (const [address, file] of [
      ["/", "index.html"],
      ["/user-manual.html", "user-manual.html"],
      ["/app.js", "app.js"],
      ["/styles.css", "styles.css"],
    ] as const) {
      const response = await handler(pageRead(address));
      assert.equal(response.status, 200, address);
      assert.equal(await response.text(), SMALL_PAGE[file], address);
    }
  });

  test("answers each read of the API with its name, and that it is starting", async () => {
    const handler = starting();
    for (const request of [
      pageRead(API_PATHS.app),
      pageRead(API_PATHS.rpc),
      pageChange(API_PATHS.overview, {}),
      pageChange(API_PATHS.stats, {}),
    ]) {
      const response = await handler(request);
      assert.equal(response.status, 503, request.url);
      assert.deepEqual(await response.json(), ANSWER, request.url);
    }
    assert.match(STILL_STARTING, /goes on by itself once it is ready/);
  });

  test("answers a change the same, and makes none", async () => {
    const response = await starting()(pageChange(API_PATHS.stake, {}));
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), ANSWER);
  });

  test("still refuses a request that is not for this computer's own page", async () => {
    const lines: Array<string> = [];
    const handler = starting(lines);
    const foreign = await handler(
      pageRead(API_PATHS.app, { host: "gofurs.example" }),
    );
    assert.ok(foreign.status >= 400 && foreign.status < 500);
    assert.equal(JSON.stringify(await foreign.json()).includes(NAME), false);
    assert.equal(lines.length, 1);
  });

  test("has no address of its own besides the API's and the page's", async () => {
    const response = await starting()(pageRead("/secret.txt"));
    assert.equal(response.status, 404);
  });
});
