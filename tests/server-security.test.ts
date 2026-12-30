/**
 * Tests of the app's server as a whole, one security rule at a time
 * (`docs/claude/CLAUDE-SECURITY.md`, "The app"): who may talk to it,
 * the methods it answers, where a change may come from, the headers
 * every answer carries, and what an error tells the page.
 *
 * The server is the app's, put together over fakes and a small page
 * (`tests/helpers/server-app.ts`), on a free port of 127.0.0.1. A
 * request whose `Host`, `Origin`, action header or method matters is
 * written to a socket byte for byte, so that it arrives exactly as a
 * hostile sender could write it.
 *
 * Each rule is also tested where it is written: `http-guard.test.ts`,
 * `http-body.test.ts` (the size limit, which a test here leaves to
 * it), `http-respond.test.ts` and `http-page-handler.test.ts`. The
 * policy each page is served under is in `server-pages.test.ts`.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { apiRoutes } from "../app/staking/server/routes.ts";
import { settingsRoutes } from "../app/staking/server/settings-routes.ts";
import { ConfigError } from "../lib/config/load.ts";
import { loadServerSettings } from "../lib/config/settings.ts";
import { API_PATHS, txPath } from "../lib/staking/api-paths.ts";
import { UserError } from "../lib/user-error.ts";
import { overriding } from "./helpers/config.ts";
import {
  rawAnswer,
  rawBody,
  rawHeaders,
  rawMessage,
  rawRequest,
  rawStatus,
} from "./helpers/http-listening.ts";
import { SHARED_HEADERS, errorOf } from "./helpers/http-requests.ts";
import { SMALL_PAGE, withApp, type TestApp } from "./helpers/server-app.ts";
import { sampleWallet } from "./helpers/server-fakes.ts";

/** One header of a request: its name, and its value. */
type Header = readonly [string, string];

/** What the page is told of an error that was not written for it. */
const GENTLE =
  "Something went wrong in the app. Its error log says what: the User " +
  "Manual, under Troubleshooting, says where that is.";

/** What a change is told when it did not come from the app's page. */
const NOT_THE_APP = "That request did not come from the app itself.";

/**
 * Each path of the API that takes a POST: a change, or a read whose
 * answer goes by what the person set in their browser.
 */
const CHANGES: ReadonlyArray<string> = [
  API_PATHS.overview,
  API_PATHS.stats,
  API_PATHS.activity,
  API_PATHS.history,
  API_PATHS.historyProgress,
  API_PATHS.calendar,
  API_PATHS.preview,
  API_PATHS.stake,
  API_PATHS.claim,
  API_PATHS.unstake,
  txPath(API_PATHS.signed, "tx-1"),
  txPath(API_PATHS.declined, "tx-1"),
  API_PATHS.handKept,
  API_PATHS.rpc,
  API_PATHS.providers,
  API_PATHS.addProvider,
  API_PATHS.providerKey,
  API_PATHS.orderProviders,
  API_PATHS.removeProvider,
];

/**
 * Stands for a network that never answers.
 *
 * @returns A promise that never settles.
 */
function never<T>(): Promise<T> {
  return new Promise<T>(() => {});
}

/**
 * Says what a browser names the app's server by.
 *
 * @param app - The app's server.
 * @returns Its address and port, as in `Host`.
 */
function hostOf(app: TestApp): string {
  return `127.0.0.1:${app.listen.port}`;
}

/**
 * Writes the headers of a change as the app's own page sends one.
 *
 * @param app - The app's server.
 * @returns The server's `Host`, the page's `Origin`, the action header
 *   and the body's type.
 */
function ownHeaders(app: TestApp): Array<Header> {
  return [
    ["Host", hostOf(app)],
    ["Origin", app.origin],
    ["X-Gofurs", "1"],
    ["Content-Type", "application/json"],
  ];
}

/**
 * Writes a stake's body, as the page sends it.
 *
 * @returns The body, as JSON.
 */
function stakeText(): string {
  return JSON.stringify({
    wallet: sampleWallet(),
    amount: "1500000",
    lockupSeconds: 7_776_000,
    nonce: 3,
  });
}

/**
 * Sends a change to the app's server, byte for byte.
 *
 * @param app - The app's server.
 * @param path - The path.
 * @param headers - Each header to send.
 * @param body - The body, exactly as sent.
 * @returns The whole answer, as text.
 */
async function post(
  app: TestApp,
  path: string,
  headers: ReadonlyArray<Header>,
  body: string,
): Promise<string> {
  return rawAnswer(app.listen.port, rawMessage("POST", path, headers, body));
}

/**
 * Reads the sentence an answer gives for an error.
 *
 * @param answer - The whole answer, as text, whose body is JSON.
 * @returns The sentence; `null` when the body has none.
 */
async function sentenceOf(answer: string): Promise<string | null> {
  return errorOf(new Response(rawBody(answer)));
}

/**
 * Lists the headers of an answer that would grant another origin
 * something.
 *
 * @param answer - The whole answer, as text.
 * @returns The names of its `Access-Control-` headers.
 */
function grants(answer: string): Array<string> {
  const names: Array<string> = [];
  rawHeaders(answer).forEach((_value, name) => {
    if (name.startsWith("access-control-")) {
      names.push(name);
    }
  });
  return names;
}

describe("who may talk to the server", () => {
  test("the settings take this machine's own address alone, and say which addresses those are", () => {
    for (const host of ["0.0.0.0", "192.168.1.20", "::", "example.com", ""]) {
      assert.throws(
        () => loadServerSettings(overriding("server.json", { host })),
        (error: unknown) => {
          assert.ok(error instanceof ConfigError, host);
          assert.match(error.message, /server\.json/, host);
          assert.match(error.message, /"host"/, host);
          assert.match(error.message, /127\.0\.0\.1/, host);
          return true;
        },
      );
    }
    for (const host of ["127.0.0.1", "localhost", "::1"]) {
      const settings = loadServerSettings(
        overriding("server.json", { host, port: 5151 }),
      );
      assert.deepEqual(settings, { host, port: 5151 });
    }
  });

  test("the server's socket is bound to 127.0.0.1, and to no other address", async () => {
    await withApp({}, async ({ server, listen }) => {
      assert.deepEqual(server.address(), {
        address: "127.0.0.1",
        family: "IPv4",
        port: listen.port,
      });
    });
  });

  test("a request that names another host is refused, whatever it asks for", async () => {
    await withApp({}, async (app) => {
      const { port } = app.listen;
      const hosts = [
        "evil.example",
        `evil.example:${port}`,
        `127.0.0.1.evil.example:${port}`,
        "127.0.0.1",
        "127.0.0.1:1",
        "localhost",
      ];
      for (const host of hosts) {
        for (const target of ["/", "/app.js", API_PATHS.app]) {
          const answer = await rawAnswer(port, rawRequest("GET", target, host));
          assert.equal(rawStatus(answer), 421, `${host} ${target}`);
          assert.equal(
            await sentenceOf(answer),
            "This server answers only on this machine.",
          );
        }
      }
      assert.deepEqual(app.world.calls, []);
    });
  });

  test("a page whose domain was re-pointed at this machine changes nothing, though it sends its own Origin and the action header", async () => {
    await withApp({}, async (app) => {
      const { port } = app.listen;
      const rebound: ReadonlyArray<Header> = [
        ["Host", `evil.example:${port}`],
        ["Origin", `http://evil.example:${port}`],
        ["X-Gofurs", "1"],
        ["Content-Type", "application/json"],
      ];
      for (const path of CHANGES) {
        const answer = await post(app, path, rebound, stakeText());
        assert.equal(rawStatus(answer), 421, path);
      }
      assert.deepEqual(app.world.calls, []);
    });
  });

  test("a request that names this server, by its address or as localhost, is answered", async () => {
    await withApp({}, async (app) => {
      const { port } = app.listen;
      for (const host of [`127.0.0.1:${port}`, `localhost:${port}`]) {
        const request = rawRequest("GET", "/disclosure.html", host);
        const answer = await rawAnswer(port, request);
        assert.equal(rawStatus(answer), 200, host);
        assert.equal(rawBody(answer), SMALL_PAGE["disclosure.html"], host);
      }
    });
  });
});

describe("the methods the server answers", () => {
  test("any method but GET and POST is refused with 405 and told the two, even when the app's own page asks", async () => {
    await withApp({}, async (app) => {
      const refusal = JSON.stringify({
        error: "This server does not answer that method.",
      });
      const methods = ["PUT", "DELETE", "PATCH", "OPTIONS", "HEAD", "PROPFIND"];
      for (const method of methods) {
        for (const target of ["/", API_PATHS.app, API_PATHS.stake]) {
          const answer = await rawAnswer(
            app.listen.port,
            rawMessage(method, target, ownHeaders(app)),
          );
          const what = `${method} ${target}`;
          assert.equal(rawStatus(answer), 405, what);
          assert.equal(rawHeaders(answer).get("allow"), "GET, POST", what);
          /*- The answer to a HEAD is sent without its body. */
          assert.equal(rawBody(answer), method === "HEAD" ? "" : refusal, what);
        }
      }
      assert.deepEqual(app.world.calls, []);
    });
  });

  test("a TRACE is refused too, in one plain sentence, and is sent nothing of the page", async () => {
    await withApp({}, async (app) => {
      const answer = await rawAnswer(
        app.listen.port,
        rawRequest("TRACE", "/", hostOf(app)),
      );
      assert.equal(rawStatus(answer), 400);
      assert.equal(
        rawBody(answer),
        '{"error":"That request could not be read."}',
      );
    });
  });

  test("a request for anything but a path on this server is refused, and is sent nothing of the page", async () => {
    await withApp({}, async (app) => {
      const host = hostOf(app);
      const targets = [
        "//evil.example/app.js",
        "http://evil.example/app.js",
        `http://${host}/app.js`,
        "*",
      ];
      for (const target of targets) {
        const answer = await rawAnswer(
          app.listen.port,
          rawRequest("GET", target, host),
        );
        assert.equal(rawStatus(answer), 400, target);
        assert.equal(
          rawBody(answer),
          '{"error":"That request could not be read."}',
          target,
        );
      }
      assert.deepEqual(app.world.calls, []);
    });
  });
});

describe("a change", () => {
  test("is taken from the app's own page: its Origin, and the X-Gofurs header set to 1", async () => {
    await withApp({}, async (app) => {
      const { port } = app.listen;
      for (const name of ["127.0.0.1", "localhost"]) {
        const answer = await post(
          app,
          API_PATHS.stake,
          [
            ["Host", `${name}:${port}`],
            ["Origin", `http://${name}:${port}`],
            ["X-Gofurs", "1"],
            ["Content-Type", "application/json"],
          ],
          stakeText(),
        );
        assert.equal(rawStatus(answer), 200, name);
      }
      assert.deepEqual(
        app.world.calls.map((call) => call.name),
        ["prepareStake", "prepareStake"],
      );
    });
  });

  test("is refused when its Origin is missing, another site's, or this server's under another scheme or port", async () => {
    await withApp({}, async (app) => {
      const { port } = app.listen;
      const origins: ReadonlyArray<string | null> = [
        null,
        "null",
        "http://evil.example",
        `http://evil.example:${port}`,
        `http://127.0.0.1:${port}.evil.example`,
        `https://127.0.0.1:${port}`,
        "http://127.0.0.1",
        "http://127.0.0.1:1",
      ];
      for (const origin of origins) {
        const headers: Array<Header> = [
          ["Host", hostOf(app)],
          ["X-Gofurs", "1"],
          ["Content-Type", "application/json"],
        ];
        if (origin !== null) {
          headers.push(["Origin", origin]);
        }
        const answer = await post(app, API_PATHS.stake, headers, stakeText());
        assert.equal(rawStatus(answer), 403, String(origin));
        assert.equal(await sentenceOf(answer), NOT_THE_APP, String(origin));
      }
      assert.deepEqual(app.world.calls, []);
    });
  });

  test("is refused without the X-Gofurs header, and with any value of it but 1", async () => {
    await withApp({}, async (app) => {
      const values: ReadonlyArray<string | null> = [
        null,
        "0",
        "true",
        "yes",
        "11",
      ];
      for (const value of values) {
        const headers: Array<Header> = [
          ["Host", hostOf(app)],
          ["Origin", app.origin],
          ["Content-Type", "application/json"],
        ];
        if (value !== null) {
          headers.push(["X-Gofurs", value]);
        }
        const answer = await post(app, API_PATHS.stake, headers, stakeText());
        assert.equal(rawStatus(answer), 403, String(value));
        assert.equal(await sentenceOf(answer), NOT_THE_APP, String(value));
      }
      assert.deepEqual(app.world.calls, []);
    });
  });

  test("from a form on another site, which can send neither, is refused on every path that takes a POST", async () => {
    await withApp({}, async (app) => {
      const takers = [
        ...apiRoutes(app.world.deps),
        ...settingsRoutes(app.settings.deps),
      ].filter((route) => route.method === "POST");
      assert.equal(takers.length, CHANGES.length, "every such path is asked");
      const form: ReadonlyArray<Header> = [
        ["Host", hostOf(app)],
        ["Origin", "http://evil.example"],
        ["Content-Type", "text/plain"],
      ];
      for (const path of CHANGES) {
        assert.ok(
          takers.some((route) => route.path.test(path)),
          path,
        );
        const answer = await post(app, path, form, stakeText());
        assert.equal(rawStatus(answer), 403, path);
        assert.equal(await sentenceOf(answer), NOT_THE_APP, path);
      }
      assert.deepEqual(app.world.calls, []);
    });
  });

  test("whose body is not an object, or not JSON at all, is refused with a 400 and changes nothing", async () => {
    await withApp({}, async (app) => {
      const refused: ReadonlyArray<readonly [string, string]> = [
        ["[1,2]", 'The request needs "wallet".'],
        ["null", 'The request needs "wallet".'],
        ['"stake it all"', 'The request needs "wallet".'],
        ["not json", "The request is not JSON."],
      ];
      for (const [body, sentence] of refused) {
        const answer = await post(app, API_PATHS.stake, ownHeaders(app), body);
        assert.equal(rawStatus(answer), 400, body);
        assert.equal(await sentenceOf(answer), sentence, body);
      }
      assert.deepEqual(app.world.calls, []);
    });
  });
});

describe("every answer", () => {
  /*- A file whose address has its fingerprint is the one kind that a
      browser may keep: `server-pages.test.ts` has those. */
  test("forbids sniffing, framing and keeping a copy, and sets no cookie, whatever it says", async () => {
    const options = {
      historyDeadlineMs: 2,
      service: {
        history: never,
        stats: async () => {
          throw new Error("a fault of the service's own");
        },
      },
    };
    await withApp(options, async (app) => {
      const host: ReadonlyArray<Header> = [["Host", hostOf(app)]];
      const own = ownHeaders(app);
      const ofWallet = JSON.stringify({ wallet: sampleWallet() });
      const asked: ReadonlyArray<readonly [number, string]> = [
        [200, rawMessage("GET", "/", host)],
        [200, rawMessage("GET", "/favicon.ico", host)],
        [200, rawMessage("GET", API_PATHS.app, host)],
        [200, rawMessage("POST", API_PATHS.stake, own, stakeText())],
        [400, rawMessage("POST", API_PATHS.stake, own, "{}")],
        [403, rawMessage("POST", API_PATHS.stake, host, stakeText())],
        [404, rawMessage("GET", "/nothing-here", host)],
        [404, rawMessage("GET", "/token-logo.png", host)],
        [405, rawMessage("DELETE", "/", host)],
        [421, rawMessage("GET", "/", [["Host", "evil.example"]])],
        [500, rawMessage("POST", API_PATHS.stats, own, "{}")],
        [503, rawMessage("POST", API_PATHS.history, own, ofWallet)],
      ];
      for (const [status, raw] of asked) {
        const answer = await rawAnswer(app.listen.port, raw);
        const what = `${status} to ${raw.slice(0, raw.indexOf("\r\n"))}`;
        assert.equal(rawStatus(answer), status, what);
        const headers = rawHeaders(answer);
        for (const [name, value] of SHARED_HEADERS) {
          assert.equal(headers.get(name), value, `${what}: ${name}`);
        }
        assert.equal(headers.get("set-cookie"), null, what);
      }
    });
  });

  test("grants a page of another origin nothing: its preflight is refused, and no answer carries a CORS header", async () => {
    await withApp({}, async (app) => {
      const { port } = app.listen;
      const other: ReadonlyArray<Header> = [
        ["Host", hostOf(app)],
        ["Origin", "http://evil.example"],
      ];
      const preflight = await rawAnswer(
        port,
        rawMessage("OPTIONS", API_PATHS.stake, [
          ...other,
          ["Access-Control-Request-Method", "POST"],
          ["Access-Control-Request-Headers", "content-type, x-gofurs"],
        ]),
      );
      assert.equal(rawStatus(preflight), 405);
      assert.deepEqual(grants(preflight), []);
      const read = await rawAnswer(
        port,
        rawMessage("GET", API_PATHS.app, other),
      );
      assert.equal(rawStatus(read), 200);
      assert.deepEqual(grants(read), []);
      const change = await post(app, API_PATHS.stake, other, stakeText());
      assert.equal(rawStatus(change), 403);
      assert.deepEqual(grants(change), []);
    });
  });
});

describe("what an error tells the page", () => {
  test("a refusal written for a person arrives with its own sentence and status", async () => {
    const options = {
      service: {
        overview: async () => {
          throw new UserError("That is not a Solana wallet address.", 400);
        },
      },
      tracker: {
        wait: async () => {
          throw new UserError("The app has no such transaction.", 404);
        },
      },
    };
    await withApp(options, async (app) => {
      const { origin, lines } = app;
      const refused = await post(
        app,
        API_PATHS.overview,
        ownHeaders(app),
        JSON.stringify({ wallet: sampleWallet() }),
      );
      assert.equal(rawStatus(refused), 400);
      assert.equal(
        await sentenceOf(refused),
        "That is not a Solana wallet address.",
      );
      const unknown = await fetch(
        `${origin}${txPath(API_PATHS.transaction, "tx-404")}`,
      );
      assert.equal(unknown.status, 404);
      assert.deepEqual(await unknown.json(), {
        error: "The app has no such transaction.",
      });
      assert.equal(lines.length, 2);
      assert.equal(lines.join().includes(sampleWallet()), false);
    });
  });

  test("any other fault arrives as one plain sentence, with no stack, path or detail, and the log keeps the rest", async () => {
    const options = {
      service: {
        stats: async () => {
          throw new Error("cannot open /home/someone/notes.json");
        },
        historyProgress: async () => {
          throw new TypeError("progress.numbers is not a function");
        },
      },
    };
    await withApp(options, async (app) => {
      const body = JSON.stringify({ wallet: sampleWallet() });
      for (const path of [API_PATHS.stats, API_PATHS.historyProgress]) {
        const answer = await post(app, path, ownHeaders(app), body);
        assert.equal(rawStatus(answer), 500, path);
        assert.equal(
          rawHeaders(answer).get("content-type"),
          "application/json; charset=utf-8",
          path,
        );
        assert.equal(rawBody(answer), JSON.stringify({ error: GENTLE }), path);
      }
      assert.deepEqual(app.lines, [
        `[http] POST ${API_PATHS.stats}: an internal error: cannot open ` +
          "/home/someone/notes.json",
        `[http] POST ${API_PATHS.historyProgress}: an internal error: ` +
          "progress.numbers is not a function",
      ]);
    });
  });
});
