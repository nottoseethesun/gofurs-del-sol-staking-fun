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
 * the deadlines in `server-routes-deadlines.test.ts`, the routes about
 * a transaction in `server-routes-transactions.test.ts`, the two routes
 * of the kept past in `server-routes-kept.test.ts`, and the routes of
 * the Settings menu in `server-settings-routes.test.ts`.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { apiRoutes } from "../app/staking/server/routes.ts";
import { settingsRoutes } from "../app/staking/server/settings-routes.ts";
import type { Handler } from "../lib/http/node-adapter.ts";
import { createPageHandler } from "../lib/http/page-handler.ts";
import { rpcRoutes } from "../lib/http/rpc-routes.ts";
import { API_PATHS, txPath } from "../lib/staking/api-paths.ts";
import { UserError } from "../lib/user-error.ts";
import { noLog } from "./helpers/base-log.ts";
import {
  LISTEN,
  SHARED_HEADERS,
  errorOf,
  pageChange,
  pageRead,
  statusesOf,
} from "./helpers/http-requests.ts";
import {
  apiWorld,
  sampleInfo,
  sampleRpcStatus,
  sampleWallet,
  type ApiWorld,
} from "./helpers/server-fakes.ts";
import { settingsWorld } from "./helpers/server-settings.ts";

/** What the page is told of an error that was not written for it. */
const GENTLE =
  "Something went wrong in the app. Its error log says what: the User " +
  "Manual, under Troubleshooting, says where that is.";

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
    providers: pageRead(API_PATHS.providers),
    addProvider: pageChange(API_PATHS.addProvider, {
      address: "https://rpc.mine.example",
    }),
    providerKey: pageChange(API_PATHS.providerKey, {
      name: "The Keyed One",
      key: "a-made-up-key",
    }),
    firstProvider: pageChange(API_PATHS.firstProvider, { name: "One" }),
    removeProvider: pageChange(API_PATHS.removeProvider, { name: "One" }),
    priceFrequency: pageRead(API_PATHS.priceFrequency),
    updates: pageRead(API_PATHS.updates),
  };
}

/**
 * Puts the API's routes, the rpc route and the routes of the Settings
 * menu behind one handler, as the app does.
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
      ...settingsRoutes(settingsWorld().deps),
    ],
    log: noLog(),
  });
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
        "updates",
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
      await statusesOf(world.handler, [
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
      await statusesOf(world.handler, [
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
      await statusesOf(world.handler, [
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

describe("the check for a newer release", () => {
  test("is answered with what it found: the version that runs, the latest one, and the page that offers it", async () => {
    const world = apiWorld();
    const response = await world.handler(pageRead(API_PATHS.updates));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      running: "1.2.3",
      latest: "1.3.0",
      newer: true,
      page: "https://releases.example/latest",
    });
    assert.deepEqual(world.calls, [{ name: "updates", args: [] }]);
  });

  test("that could not be made reaches the page as its sentence, and the log once", async () => {
    const sentence = "GitHub could not be asked for the latest release.";
    const world = apiWorld({
      updates: {
        check: async () => {
          throw new UserError(sentence, 502);
        },
      },
    });
    const response = await world.handler(pageRead(API_PATHS.updates));
    assert.equal(response.status, 502);
    assert.equal(await errorOf(response), sentence);
    assert.deepEqual(world.lines, [
      `[http] GET ${API_PATHS.updates}: answered 502: ${sentence}`,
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
      await statusesOf(world.handler, [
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

describe("what the service or the tracker refuses", () => {
  test("reaches the page as its own sentence and status, and the log has the same", async () => {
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
    assert.deepEqual(
      world.lines,
      asked.map(
        ([{ method, url }, status, sentence]) =>
          `[http] ${method} ${new URL(url).pathname}: answered ${status}: ` +
          sentence,
      ),
    );
  });

  test("a fault of the service's own reaches the page as one plain sentence, and the log keeps the rest", async () => {
    const world = apiWorld({
      service: {
        stats: async () => {
          throw new Error("cannot open /srv/app/pool.bin");
        },
      },
    });
    const response = await world.handler(pageRead(API_PATHS.stats));
    assert.equal(response.status, 500);
    const text = await response.text();
    assert.equal(text, JSON.stringify({ error: GENTLE }));
    assert.equal(text.includes("pool.bin"), false);
    assert.deepEqual(world.lines, [
      `[http] GET ${API_PATHS.stats}: an internal error: cannot open ` +
        "/srv/app/pool.bin",
    ]);
  });
});
