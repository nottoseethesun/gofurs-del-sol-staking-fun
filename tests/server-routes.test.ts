/**
 * Tests of the app's API routes (`app/staking/server/routes.ts`): each
 * path the client knows is answered, each read hands the staking service
 * what its body names, with what the person set, each route about a
 * transaction hands the tracker the id in the path, and whatever the
 * service or the tracker refuses reaches the client as its sentence.
 *
 * The service and the tracker are fakes (`tests/helpers/server-fakes.ts`).
 * The routes are asked through the app's handler, as the client asks
 * them. Request bodies are tested in `server-routes-bodies.test.ts`,
 * the deadlines in `server-routes-deadlines.test.ts`, the routes about
 * a transaction in `server-routes-transactions.test.ts`, what a browser
 * kept of the past, which some requests bring, in
 * `server-routes-kept.test.ts`, and the routes of the history providers
 * in `server-settings-routes.test.ts`.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { apiRoutes } from "../app/staking/server/routes.ts";
import { settingsRoutes } from "../app/staking/server/settings-routes.ts";
import type { Handler } from "../lib/http/node-adapter.ts";
import { createPageHandler } from "../lib/http/page-handler.ts";
import { API_PATHS, txPath } from "../lib/staking/api-paths.ts";
import { UserError } from "../lib/user-error.ts";
import { noLog } from "./helpers/base-log.ts";
import {
  LISTEN,
  SHARED_HEADERS,
  errorOf,
  pageChange,
  pageRead,
} from "./helpers/http-requests.ts";
import {
  apiWorld,
  askedIn,
  sampleInfo,
  sampleOwnSettings,
  sampleWallet,
  type ApiWorld,
} from "./helpers/server-fakes.ts";
import { settingsWorld } from "./helpers/server-settings.ts";

/**
 * Text as long as an address, which the check of a request's body lets
 * through, and which is no address: base58 has no hyphen.
 */
const NO_ADDRESS = "not-a-wallet-but-as-long-as-one-is";

/** What the client is told of an error that was not written for it. */
const GENTLE =
  "Something went wrong in the app. Its error log says what: the User " +
  "Manual, under Troubleshooting, says where that is.";

/**
 * Asks a path several times, each time with another body.
 *
 * @param handler - The handler.
 * @param path - The path.
 * @param bodies - Each request's body.
 * @returns Each answer's status, in order.
 */
async function statusesFor(
  handler: Handler,
  path: string,
  bodies: ReadonlyArray<unknown>,
): Promise<ReadonlyArray<number>> {
  const statuses: Array<number> = [];
  for (const body of bodies) {
    statuses.push((await handler(pageChange(path, body))).status);
  }
  return statuses;
}

/**
 * Writes a request for each path of the API, as the client sends it.
 * Every path must have one, or this does not compile.
 *
 * @param wallet - The wallet the requests name.
 * @returns The requests, by the path's name.
 */
function asTheClientAsks(
  wallet: string,
): Record<keyof typeof API_PATHS, Request> {
  const stake = { amount: "1500000", lockupSeconds: 7_776_000 };
  return {
    app: pageRead(API_PATHS.app),
    overview: pageChange(API_PATHS.overview, { wallet, fresh: false }),
    preview: pageChange(API_PATHS.preview, stake),
    stake: pageChange(API_PATHS.stake, { ...stake, wallet, nonce: 3 }),
    claim: pageChange(API_PATHS.claim, { wallet, nonce: 3, unwrap: false }),
    unstake: pageChange(API_PATHS.unstake, { wallet, nonce: 3, unwrap: true }),
    transaction: pageRead(`${txPath(API_PATHS.transaction, "tx-1")}?after=0`),
    signed: pageChange(txPath(API_PATHS.signed, "tx-1"), {
      transaction: "AQID",
    }),
    declined: pageChange(txPath(API_PATHS.declined, "tx-1"), {}),
    stats: pageChange(API_PATHS.stats, { wallet, fresh: false }),
    activity: pageChange(API_PATHS.activity, { fresh: false }),
    calendar: pageChange(API_PATHS.calendar, {
      wallet,
      format: "ics",
      zone: "UTC",
    }),
    history: pageChange(API_PATHS.history, { wallet, fresh: false }),
    historyProgress: pageChange(API_PATHS.historyProgress, { wallet }),
    handKept: pageChange(API_PATHS.handKept, { wallet }),
    rpc: pageChange(API_PATHS.rpc, {}),
    providers: pageChange(API_PATHS.providers, {}),
    addProvider: pageChange(API_PATHS.addProvider, {
      address: "https://rpc.mine.example",
    }),
    providerKey: pageChange(API_PATHS.providerKey, {
      name: "The Keyed One",
      key: "a-made-up-key",
    }),
    orderProviders: pageChange(API_PATHS.orderProviders, { names: ["One"] }),
    removeProvider: pageChange(API_PATHS.removeProvider, { name: "One" }),
    updates: pageRead(API_PATHS.updates),
  };
}

/**
 * Puts the API's routes and those of the Settings menu behind one
 * handler, as the app does.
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
    routes: [...apiRoutes(world.deps), ...settingsRoutes(settingsWorld().deps)],
    log: noLog(),
  });
}

describe("the API's paths", () => {
  test("every path the client knows is answered, in JSON, with the shared headers", async () => {
    const world = apiWorld();
    const handler = wholeApi(world);
    for (const [name, request] of Object.entries(
      asTheClientAsks(sampleWallet()),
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
        "activity",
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
      pageRead(API_PATHS.overview),
      pageRead(API_PATHS.stats),
      pageRead(API_PATHS.activity),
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

describe("the running app", () => {
  test("says its name, its version and where it has the logos, and none of its settings", async () => {
    const world = apiWorld();
    const response = await world.handler(pageRead(API_PATHS.app));
    assert.equal(response.status, 200);
    const info: unknown = await response.json();
    assert.deepEqual(info, sampleInfo());
    assert.deepEqual(Object.keys(info).sort(), [
      "coinLogo",
      "name",
      "stakingLogo",
      "version",
    ]);
    assert.deepEqual(world.calls, [], "nothing is read from the network");
  });
});

describe("the reads", () => {
  test("the overview reads the pool alone, or with the wallet the body names, and afresh when asked", async () => {
    const world = apiWorld();
    const wallet = sampleWallet();
    const first = await world.handler(pageChange(API_PATHS.overview, {}));
    assert.equal(first.status, 200);
    assert.deepEqual(await first.json(), world.views.overview);
    assert.deepEqual(
      await statusesFor(world.handler, API_PATHS.overview, [
        { fresh: false },
        { wallet, fresh: false },
        { wallet, fresh: true },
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

  test("the stats are read with the wallet to find, as the person typed it, or with none", async () => {
    const world = apiWorld();
    const wallet = sampleWallet();
    const first = await world.handler(pageChange(API_PATHS.stats, {}));
    assert.deepEqual(await first.json(), world.views.stats);
    assert.deepEqual(
      await statusesFor(world.handler, API_PATHS.stats, [
        { wallet: "", fresh: false },
        { wallet, fresh: false },
        { wallet: "not a wallet", fresh: true },
      ]),
      [200, 200, 200],
    );
    assert.deepEqual(world.calls, [
      { name: "stats", args: ["", false] },
      { name: "stats", args: ["", false] },
      { name: "stats", args: [wallet, false] },
      { name: "stats", args: ["not a wallet", true] },
    ]);
  });

  test("a wallet's past is read for the wallet the body names, afresh when asked", async () => {
    const world = apiWorld();
    const wallet = sampleWallet();
    const first = await world.handler(
      pageChange(API_PATHS.history, { wallet }),
    );
    assert.deepEqual(await first.json(), world.views.history);
    assert.deepEqual(
      await statusesFor(world.handler, API_PATHS.history, [
        { wallet, fresh: true },
      ]),
      [200],
    );
    assert.deepEqual(askedIn(world.calls), [
      { name: "history", args: [{ wallet }] },
      { name: "history", args: [{ wallet, fresh: true }] },
    ]);
  });

  test("the pool's past is read afresh when asked", async () => {
    const world = apiWorld();
    const first = await world.handler(pageChange(API_PATHS.activity, {}));
    assert.equal(first.status, 200);
    assert.deepEqual(await first.json(), world.views.activity);
    assert.deepEqual(
      await statusesFor(world.handler, API_PATHS.activity, [{ fresh: true }]),
      [200],
    );
    assert.deepEqual(askedIn(world.calls), [
      { name: "activity", args: [{}] },
      { name: "activity", args: [{ fresh: true }] },
    ]);
  });

  test("what the person set goes to the service with each read that goes by it, and nothing of it is logged", async () => {
    const world = apiWorld();
    const wallet = sampleWallet();
    const own = sampleOwnSettings();
    const file = { wallet, format: "ics", zone: "UTC" };
    const reads: ReadonlyArray<
      readonly [path: string, body: object, args: ReadonlyArray<unknown>]
    > = [
      [API_PATHS.overview, { wallet }, [wallet, false, own]],
      [API_PATHS.stats, { wallet }, [wallet, false, own]],
      [API_PATHS.activity, {}, [{}, own]],
      [API_PATHS.history, { wallet }, [{ wallet }, own]],
      [API_PATHS.historyProgress, { wallet }, [wallet, own]],
      [API_PATHS.handKept, { wallet }, [{ wallet }, own]],
      [API_PATHS.calendar, file, [file, own]],
    ];
    for (const [path, body] of reads) {
      const response = await world.handler(pageChange(path, { ...body, own }));
      assert.equal(response.status, 200, path);
      assert.equal((await response.text()).includes("made-up-key"), false);
    }
    assert.deepEqual(
      askedIn(world.calls).map(({ args }) => args),
      reads.map(([, , args]) => args),
    );
    assert.equal(world.lines.join().includes("made-up-key"), false);
  });

  test("how far the read of a wallet's past has got is answered at once", async () => {
    const world = apiWorld();
    const wallet = sampleWallet();
    const response = await world.handler(
      pageChange(API_PATHS.historyProgress, { wallet }),
    );
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      reading: true,
      numbers: 3,
      transactions: 12,
    });
    assert.deepEqual(askedIn(world.calls), [
      { name: "historyProgress", args: [wallet] },
    ]);
  });
});

describe("the check for a newer version", () => {
  test("is answered with what it found: the version that runs, the latest one, the page that tells of it, and how to install it", async () => {
    const world = apiWorld();
    const response = await world.handler(pageRead(API_PATHS.updates));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      running: "1.2.3",
      latest: "1.3.0",
      newer: true,
      page: "https://releases.example/latest",
      way: "npm",
      commands: ["npm install the-app@latest"],
      start: "the-app",
    });
    assert.deepEqual(world.calls, [{ name: "updates", args: [] }]);
  });

  test("that could not be made reaches the client as its sentence, and the log once", async () => {
    const sentence = "npm could not be asked for the latest version.";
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
    const first = await world.handler(
      pageChange(API_PATHS.calendar, {
        wallet,
        format: "ics",
        zone: "America/Chicago",
      }),
    );
    assert.equal(first.status, 200);
    assert.deepEqual(await first.json(), world.views.calendar);
    assert.deepEqual(
      await statusesFor(world.handler, API_PATHS.calendar, [
        { wallet, format: "google-csv", zone: "UTC" },
        { wallet, format: "outlook-csv", zone: "Z".repeat(64) },
      ]),
      [200, 200],
    );
    assert.deepEqual(
      askedIn(world.calls).flatMap(({ args }) => args),
      [
        { wallet, format: "ics", zone: "America/Chicago" },
        { wallet, format: "google-csv", zone: "UTC" },
        { wallet, format: "outlook-csv", zone: "Z".repeat(64) },
      ],
    );
  });

  test("is refused when the format is missing or unknown, or the time zone's name longer than any zone's", async () => {
    const world = apiWorld();
    const wallet = sampleWallet();
    const refused: ReadonlyArray<readonly [object, string]> = [
      [{ wallet, zone: "UTC" }, 'The request needs "format".'],
      [{ wallet, format: "ics" }, 'The request needs "zone".'],
      ...["", "pdf", "ICS"].map(
        (format) =>
          [
            { wallet, format, zone: "UTC" },
            '"format" must be equal to one of the allowed values.',
          ] as const,
      ),
      [
        { wallet, format: "ics", zone: "Z".repeat(65) },
        '"zone" must NOT have more than 64 characters.',
      ],
    ];
    for (const [body, sentence] of refused) {
      const response = await world.handler(
        pageChange(API_PATHS.calendar, body),
      );
      assert.equal(response.status, 400, sentence);
      assert.equal(await errorOf(response), sentence);
    }
    assert.deepEqual(world.calls, []);
  });
});

describe("what the service or the tracker refuses", () => {
  test("reaches the client as its own sentence and status, and the log has the same", async () => {
    const world = apiWorld({
      service: {
        overview: async () => {
          throw new UserError("That is not a Solana wallet address.", 400);
        },
        historyProgress: async () => {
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
        pageChange(API_PATHS.overview, { wallet: NO_ADDRESS }),
        400,
        "That is not a Solana wallet address.",
      ],
      [
        pageChange(API_PATHS.historyProgress, { wallet: NO_ADDRESS }),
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

  test("a fault of the service's own reaches the client as one plain sentence, and the log keeps the rest", async () => {
    const world = apiWorld({
      service: {
        stats: async () => {
          throw new Error("cannot open /srv/app/pool.bin");
        },
      },
    });
    const response = await world.handler(pageChange(API_PATHS.stats, {}));
    assert.equal(response.status, 500);
    const text = await response.text();
    assert.equal(text, JSON.stringify({ error: GENTLE }));
    assert.equal(text.includes("pool.bin"), false);
    assert.deepEqual(world.lines, [
      `[http] POST ${API_PATHS.stats}: an internal error: cannot open ` +
        "/srv/app/pool.bin",
    ]);
  });
});
