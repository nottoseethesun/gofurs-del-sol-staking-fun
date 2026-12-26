/**
 * Tests of the app's API routes (`app/staking/server/routes.ts`): each
 * path the page knows is answered, each read hands the staking service
 * what the query names, each route about a transaction hands the
 * tracker the id in the path, and whatever the service or the tracker
 * refuses reaches the page as its sentence.
 *
 * The service and the tracker are fakes (`tests/helpers/server-fakes.ts`).
 * The routes are asked through the app's handler, as the page asks
 * them. Request bodies are tested in `server-routes-bodies.test.ts`,
 * the deadlines in `server-routes-deadlines.test.ts`, and the two
 * routes of the kept past in `server-routes-kept.test.ts`.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { apiRoutes } from "../app/staking/server/routes.ts";
import type { Handler } from "../lib/http/node-adapter.ts";
import { createPageHandler } from "../lib/http/page-handler.ts";
import { rpcRoutes } from "../lib/http/rpc-routes.ts";
import { API_PATHS, txPath } from "../lib/staking/api-paths.ts";
import { UserError } from "../lib/user-error.ts";
import {
  LISTEN,
  SHARED_HEADERS,
  errorOf,
  pageChange,
  pageRead,
} from "./helpers/http-requests.ts";
import {
  apiWorld,
  sampleInfo,
  sampleRpcStatus,
  sampleWallet,
  type ApiWorld,
} from "./helpers/server-fakes.ts";

/** What the page is told of an error that was not written for it. */
const GENTLE = "Something went wrong; the server log has details.";

/**
 * Writes a request for each path of the API, as the page sends it.
 * Every path must have one, or this does not compile. The path of the
 * kept past takes two requests: this one hands the kept past over.
 *
 * @param wallet - The wallet the requests name.
 * @returns The requests, by the path's name.
 */
function asThePageAsks(
  wallet: string,
): Record<keyof typeof API_PATHS, Request> {
  const stake = { amount: "1500000", lockupSeconds: 7_776_000 };
  return {
    app: pageRead(API_PATHS.app),
    overview: pageRead(`${API_PATHS.overview}?wallet=${wallet}`),
    preview: pageChange(API_PATHS.preview, stake),
    stake: pageChange(API_PATHS.stake, { ...stake, wallet, nonce: 3 }),
    claim: pageChange(API_PATHS.claim, { wallet, nonce: 3, unwrap: false }),
    unstake: pageChange(API_PATHS.unstake, { wallet, nonce: 3, unwrap: true }),
    transaction: pageRead(`${txPath(API_PATHS.transaction, "tx-1")}?after=0`),
    signed: pageChange(txPath(API_PATHS.signed, "tx-1"), {
      transaction: "AQID",
    }),
    declined: pageChange(txPath(API_PATHS.declined, "tx-1"), {}),
    stats: pageRead(`${API_PATHS.stats}?wallet=${wallet}`),
    calendar: pageRead(
      `${API_PATHS.calendar}?wallet=${wallet}&format=ics&zone=UTC`,
    ),
    history: pageRead(`${API_PATHS.history}?wallet=${wallet}`),
    historyProgress: pageRead(`${API_PATHS.historyProgress}?wallet=${wallet}`),
    kept: pageChange(API_PATHS.kept, { wallet }),
    rpc: pageRead(API_PATHS.rpc),
  };
}

/**
 * Puts the API's routes and the rpc route behind one handler, as the
 * app does.
 *
 * @param world - The fakes the API's routes reach.
 * @returns The handler.
 */
function wholeApi(world: ApiWorld): Handler {
  return createPageHandler({
    listen: LISTEN,
    files: new Map(),
    read: async () => {
      throw new Error("no page file is served here");
    },
    routes: [
      ...apiRoutes(world.deps),
      ...rpcRoutes({ status: sampleRpcStatus }),
    ],
    log: () => {},
  });
}

/**
 * Asks the routes a list of reads, one after another.
 *
 * @param world - The routes, over fakes.
 * @param paths - Each read's path, with its query.
 * @returns Each answer's status, in order.
 */
async function statusesOf(
  world: ApiWorld,
  paths: ReadonlyArray<string>,
): Promise<Array<number>> {
  const statuses: Array<number> = [];
  for (const path of paths) {
    statuses.push((await world.handler(pageRead(path))).status);
  }
  return statuses;
}

describe("the API's paths", () => {
  test("every path the page knows is answered, in JSON, with the shared headers", async () => {
    const world = apiWorld();
    const handler = wholeApi(world);
    for (const [name, request] of Object.entries(
      asThePageAsks(sampleWallet()),
    )) {
      const response = await handler(request);
      assert.equal(response.status, 200, name);
      assert.equal(
        response.headers.get("content-type"),
        "application/json; charset=utf-8",
        name,
      );
      for (const [header, value] of SHARED_HEADERS) {
        assert.equal(response.headers.get(header), value, `${name}: ${header}`);
      }
    }
    assert.deepEqual(
      world.calls.map((call) => call.name),
      [
        "overview",
        "preview",
        "prepareStake",
        "prepareClaim",
        "prepareUnstake",
        "wait",
        "signed",
        "declined",
        "stats",
        "calendar",
        "history",
        "historyProgress",
        "handKept",
      ],
    );
  });

  test("a path is answered by its own method alone", async () => {
    const world = apiWorld();
    const wrong = [
      pageRead(API_PATHS.stake),
      pageRead(API_PATHS.preview),
      pageRead(txPath(API_PATHS.signed, "tx-1")),
      pageChange(API_PATHS.overview, {}),
      pageChange(API_PATHS.app, {}),
      pageChange(txPath(API_PATHS.transaction, "tx-1"), {}),
    ];
    for (const request of wrong) {
      const response = await world.handler(request);
      assert.equal(response.status, 404, `${request.method} ${request.url}`);
      assert.equal(await errorOf(response), "Not found.");
    }
    assert.deepEqual(world.calls, []);
  });
});

describe("what the page needs once", () => {
  test("is given whole: names, the network, the explorer, the token's mark, the buy link, the refresh times, the lock-up presets and how much of the past a browser keeps", async () => {
    const world = apiWorld();
    const response = await world.handler(pageRead(API_PATHS.app));
    assert.equal(response.status, 200);
    const info: unknown = await response.json();
    assert.deepEqual(info, sampleInfo());
    assert.deepEqual(Object.keys(info).sort(), [
      "buy",
      "explorer",
      "keptPast",
      "lockupPresetDays",
      "name",
      "network",
      "previewDelayMs",
      "refreshMs",
      "statsRefreshMs",
      "tokenMark",
      "tokenText",
      "version",
      "walletChain",
      "wrappedSolMint",
    ]);
    assert.deepEqual(world.calls, [], "nothing is read from the network");
  });
});

describe("the reads", () => {
  test("the overview reads the pool alone, or with the wallet the query names, and afresh when asked", async () => {
    const world = apiWorld();
    const wallet = sampleWallet();
    const first = await world.handler(pageRead(API_PATHS.overview));
    assert.equal(first.status, 200);
    assert.deepEqual(await first.json(), world.views.overview);
    assert.deepEqual(
      await statusesOf(world, [
        `${API_PATHS.overview}?wallet=`,
        `${API_PATHS.overview}?wallet=${wallet}`,
        `${API_PATHS.overview}?wallet=${wallet}&fresh=1`,
      ]),
      [200, 200, 200],
    );
    assert.deepEqual(world.calls, [
      { name: "overview", args: [null, false] },
      { name: "overview", args: [null, false] },
      { name: "overview", args: [wallet, false] },
      { name: "overview", args: [wallet, true] },
    ]);
  });

  test("the stats are read with the wallet to find, or with none", async () => {
    const world = apiWorld();
    const wallet = sampleWallet();
    const first = await world.handler(pageRead(API_PATHS.stats));
    assert.deepEqual(await first.json(), world.views.stats);
    assert.deepEqual(
      await statusesOf(world, [
        `${API_PATHS.stats}?wallet=${wallet}`,
        `${API_PATHS.stats}?wallet=not%20a%20wallet&fresh=1`,
      ]),
      [200, 200],
    );
    assert.deepEqual(world.calls, [
      { name: "stats", args: ["", false] },
      { name: "stats", args: [wallet, false] },
      { name: "stats", args: ["not a wallet", true] },
    ]);
  });

  test("a wallet's past is read for the wallet the query names, afresh when asked", async () => {
    const world = apiWorld();
    const wallet = sampleWallet();
    const first = await world.handler(
      pageRead(`${API_PATHS.history}?wallet=${wallet}`),
    );
    assert.deepEqual(await first.json(), world.views.history);
    assert.deepEqual(
      await statusesOf(world, [
        `${API_PATHS.history}?wallet=${wallet}&fresh=1`,
        API_PATHS.history,
      ]),
      [200, 200],
    );
    assert.deepEqual(world.calls, [
      { name: "history", args: [wallet, false] },
      { name: "history", args: [wallet, true] },
      { name: "history", args: ["", false] },
    ]);
  });

  test("how far the read of a wallet's past has got is answered at once", async () => {
    const world = apiWorld();
    const wallet = sampleWallet();
    const response = await world.handler(
      pageRead(`${API_PATHS.historyProgress}?wallet=${wallet}`),
    );
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      reading: true,
      numbers: 3,
      transactions: 12,
    });
    assert.deepEqual(world.calls, [
      { name: "historyProgress", args: [wallet] },
    ]);
  });
});

describe("the calendar file", () => {
  test("is written in each format the app has, for the wallet and the time zone named", async () => {
    const world = apiWorld();
    const wallet = sampleWallet();
    const path = `${API_PATHS.calendar}?wallet=${wallet}`;
    const first = await world.handler(
      pageRead(`${path}&format=ics&zone=America%2FChicago`),
    );
    assert.equal(first.status, 200);
    assert.deepEqual(await first.json(), world.views.calendar);
    assert.deepEqual(
      await statusesOf(world, [
        `${path}&format=google-csv`,
        `${path}&format=outlook-csv&zone=${"Z".repeat(64)}`,
      ]),
      [200, 200],
    );
    assert.deepEqual(world.calls, [
      { name: "calendar", args: [wallet, "ics", "America/Chicago"] },
      { name: "calendar", args: [wallet, "google-csv", "UTC"] },
      { name: "calendar", args: [wallet, "outlook-csv", "Z".repeat(64)] },
    ]);
  });

  test("is refused with the formats to choose from, when the format is missing or unknown", async () => {
    const world = apiWorld();
    const path = `${API_PATHS.calendar}?wallet=${sampleWallet()}`;
    for (const query of ["", "&format=", "&format=pdf", "&format=ICS"]) {
      const response = await world.handler(pageRead(`${path}${query}`));
      assert.equal(response.status, 400, query);
      assert.equal(
        await errorOf(response),
        "format must be one of: ics, google-csv, outlook-csv.",
      );
    }
    assert.deepEqual(world.calls, []);
  });

  test("is refused when the time zone's name is longer than any zone's", async () => {
    const world = apiWorld();
    const response = await world.handler(
      pageRead(`${API_PATHS.calendar}?format=ics&zone=${"Z".repeat(65)}`),
    );
    assert.equal(response.status, 400);
    assert.equal(await errorOf(response), "zone must be a time zone's name.");
    assert.deepEqual(world.calls, []);
  });
});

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
      await statusesOf(world, [path, `${path}?after=`]),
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
      await statusesOf(world, [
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
      await statusesOf(world, paths),
      paths.map(() => 404),
    );
    const change = await world.handler(pageChange("/api/tx/a.b/signed", {}));
    assert.equal(change.status, 404);
    assert.deepEqual(world.calls, []);
  });
});

describe("what the service or the tracker refuses", () => {
  test("reaches the page as its own sentence and status", async () => {
    const world = apiWorld({
      service: {
        overview: async () => {
          throw new UserError("That is not a Solana wallet address.", 400);
        },
        historyProgress: () => {
          throw new UserError("That is not a Solana wallet address.", 400);
        },
      },
      tracker: {
        signed: () => {
          throw new UserError("This transaction is not waiting to be signed.");
        },
        wait: async () => {
          throw new UserError("The app has no such transaction.", 404);
        },
      },
    });
    const asked: ReadonlyArray<readonly [Request, number, string]> = [
      [
        pageRead(`${API_PATHS.overview}?wallet=nobody`),
        400,
        "That is not a Solana wallet address.",
      ],
      [
        pageRead(`${API_PATHS.historyProgress}?wallet=nobody`),
        400,
        "That is not a Solana wallet address.",
      ],
      [
        pageChange(txPath(API_PATHS.signed, "tx-9"), { transaction: "AQID" }),
        400,
        "This transaction is not waiting to be signed.",
      ],
      [
        pageRead(txPath(API_PATHS.transaction, "tx-404")),
        404,
        "The app has no such transaction.",
      ],
    ];
    for (const [request, status, sentence] of asked) {
      const response = await world.handler(request);
      assert.equal(response.status, status, request.url);
      assert.equal(await errorOf(response), sentence);
    }
    assert.deepEqual(world.lines, []);
  });

  test("a fault of the service's own reaches the page as one plain sentence, and the log keeps the rest", async () => {
    const world = apiWorld({
      service: {
        stats: async () => {
          throw new Error("rpc at https://rpc.example/?api-key=hidden failed");
        },
      },
    });
    const response = await world.handler(pageRead(API_PATHS.stats));
    assert.equal(response.status, 500);
    const text = await response.text();
    assert.equal(text, JSON.stringify({ error: GENTLE }));
    assert.equal(text.includes("rpc.example"), false);
    assert.equal(world.lines.length, 1);
    assert.match(world.lines[0] ?? "", /api-key=hidden failed/);
  });
});
