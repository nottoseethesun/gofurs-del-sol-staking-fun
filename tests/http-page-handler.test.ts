/**
 * Tests of the handler that serves an app's page and its API
 * (`lib/http/page-handler.ts`): every request is checked before
 * anything is served or routed, only the listed addresses give a file,
 * a page carries the Content Security Policy, a browser may keep only a
 * file whose address has its fingerprint, the API's routes are tried in
 * order, and whatever a route throws becomes an answer.
 *
 * The handler is called directly, with requests built in code. The
 * page's files are held in memory here. `server-pages.test.ts` serves
 * the app's own map from a folder, through a real server.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { Handler } from "../lib/http/node-adapter.ts";
import {
  createPageHandler,
  type PageFile,
  type Route,
} from "../lib/http/page-handler.ts";
import { HttpError, json } from "../lib/http/respond.ts";
import { UserError } from "../lib/user-error.ts";
import { levelsInto, type KeptLine } from "./helpers/base-log.ts";
import {
  HOST,
  KEPT_HEADERS,
  LISTEN,
  ORIGIN,
  PAGE_POLICY,
  SHARED_HEADERS,
  errorOf,
  pageChange,
  pageRead,
} from "./helpers/http-requests.ts";

/** What the page is told of an error that was not written for it. */
const GENTLE =
  "Something went wrong in the app. Its error log says what: the User " +
  "Manual, under Troubleshooting, says where that is.";

/** A small page's files, by the address each is asked for by. */
const FILES: ReadonlyMap<string, PageFile> = new Map<string, PageFile>([
  ["/", { file: "index.html", type: "text/html; charset=utf-8", page: true }],
  ["/app.js", { file: "main.js", type: "text/javascript; charset=utf-8" }],
  [
    "/app-0123456789abcdef.js",
    { file: "main.js", type: "text/javascript; charset=utf-8", kept: true },
  ],
  ["/logo.png", { file: "logo.png", type: "image/png" }],
  ["/locked.css", { file: "locked.css", type: "text/css; charset=utf-8" }],
]);

/** What the files that can be read hold, by the name each is read by. */
const CONTENTS: Readonly<Record<string, string>> = {
  "index.html": "<!doctype html><title>Page</title>",
  "main.js": "console.log('page');",
};

/** A handler under test, and what it did. */
interface World {
  readonly handler: Handler;
  /** The name of each file the handler read, oldest first. */
  readonly reads: ReadonlyArray<string>;
  /** Each line the handler logged, but the small steps. */
  readonly lines: ReadonlyArray<KeptLine>;
  /** The text of each small step it logged. */
  readonly steps: ReadonlyArray<string>;
}

/**
 * Makes an error as the file system makes one.
 *
 * @param code - The error's code, such as `ENOENT`.
 * @param message - What the error says.
 * @returns The error.
 */
function fileError(code: string, message: string): Error {
  return Object.assign(new Error(message), { code });
}

/**
 * Builds a handler over the small page. Its logo was never saved, and
 * its `locked.css` cannot be opened.
 *
 * @param routes - The API's routes.
 * @returns The handler, and what it did.
 */
function world(routes: ReadonlyArray<Route> = []): World {
  const reads: Array<string> = [];
  const lines: Array<KeptLine> = [];
  const steps: Array<string> = [];
  const handler = createPageHandler({
    listen: LISTEN,
    files: FILES,
    read: async (file) => {
      reads.push(file);
      if (file === "locked.css") {
        throw fileError("EACCES", "permission denied, open /srv/ui/locked.css");
      }
      const text = CONTENTS[file];
      if (text === undefined) {
        throw fileError("ENOENT", `no such file, open /srv/ui/${file}`);
      }
      return new TextEncoder().encode(text);
    },
    routes,
    log: {
      ...levelsInto(lines),
      verbose: (line) => {
        steps.push(line);
      },
    },
  });
  return { handler, reads, lines, steps };
}

/**
 * Checks that an answer carries every shared header.
 *
 * @param response - The answer.
 * @param what - What the answer is to, for a failure's message.
 */
function carriesSharedHeaders(response: Response, what: string): void {
  for (const [name, value] of SHARED_HEADERS) {
    assert.equal(response.headers.get(name), value, `${what}: ${name}`);
  }
}

/**
 * Builds a route that notes it was reached, and answers with its name.
 *
 * @param method - The route's method.
 * @param path - The route's path.
 * @param name - What the route notes and answers.
 * @param reached - Where it notes that it was reached.
 * @returns The route.
 */
function namedRoute(
  method: string,
  path: RegExp,
  name: string,
  reached: Array<string>,
): Route {
  return {
    method,
    path,
    handle: async () => {
      reached.push(name);
      return json(200, { by: name });
    },
  };
}

describe("the page's files", () => {
  test("the page is served with its type, under the Content Security Policy", async () => {
    const { handler, reads } = world();
    const response = await handler(pageRead("/"));
    assert.equal(response.status, 200);
    assert.equal(
      response.headers.get("content-type"),
      "text/html; charset=utf-8",
    );
    assert.equal(response.headers.get("content-security-policy"), PAGE_POLICY);
    carriesSharedHeaders(response, "the page");
    assert.equal(await response.text(), "<!doctype html><title>Page</title>");
    assert.deepEqual(reads, ["index.html"]);
  });

  test("a file of the page is served with its own type, by the name the map gives it", async () => {
    const { handler, reads } = world();
    const response = await handler(pageRead("/app.js?v=2"));
    assert.equal(response.status, 200);
    assert.equal(
      response.headers.get("content-type"),
      "text/javascript; charset=utf-8",
    );
    carriesSharedHeaders(response, "the script");
    assert.equal(await response.text(), "console.log('page');");
    assert.deepEqual(reads, ["main.js"]);
  });

  test("a file whose address has its fingerprint may be kept by the browser, with or without a query", async () => {
    const { handler } = world();
    for (const query of ["", "?x=1"]) {
      const response = await handler(
        pageRead(`/app-0123456789abcdef.js${query}`),
      );
      assert.equal(response.status, 200);
      for (const [name, value] of KEPT_HEADERS) {
        assert.equal(response.headers.get(name), value, name);
      }
      assert.equal(await response.text(), "console.log('page');");
    }
  });

  test("the file under an older fingerprint is a 404, and no newer file in its place", async () => {
    const { handler, reads } = world();
    const response = await handler(pageRead("/app-fedcba9876543210.js"));
    assert.equal(response.status, 404);
    carriesSharedHeaders(response, "the older file");
    assert.equal(await errorOf(response), "Not found.");
    assert.deepEqual(reads, []);
  });

  test("only the listed addresses give a file: any other is a 404, and nothing is read for it", async () => {
    const { handler, reads, lines } = world();
    const unlisted = [
      "/secret.txt",
      "/index.html",
      "/main.js",
      "/app.js/",
      "/APP.JS",
      "//app.js",
      "/app.js%00",
      "/app.js.map",
      "/app.js;.css",
    ];
    for (const path of unlisted) {
      const response = await handler(pageRead(path));
      assert.equal(response.status, 404, path);
      carriesSharedHeaders(response, path);
      assert.equal(await errorOf(response), "Not found.", path);
    }
    assert.deepEqual(reads, []);
    assert.deepEqual(lines, []);
  });

  test("a path that climbs names no listed address, so it is a 404 and nothing is read", async () => {
    const { handler, reads } = world();
    const climbing = [
      "/../secret.txt",
      "/..%2fsecret.txt",
      "/%2e%2e/secret.txt",
      "/..%5csecret.txt",
      "/logo.png/../../etc/passwd",
      "/app.js/..%2f..%2fetc%2fpasswd",
    ];
    for (const path of climbing) {
      const response = await handler(pageRead(path));
      assert.equal(response.status, 404, path);
      assert.equal(await errorOf(response), "Not found.", path);
    }
    assert.deepEqual(reads, []);
  });

  test("a listed file that the build left out is a 404, and no fault", async () => {
    const { handler, reads, lines } = world();
    const response = await handler(pageRead("/logo.png"));
    assert.equal(response.status, 404);
    assert.equal(await errorOf(response), "The app does not have that file.");
    carriesSharedHeaders(response, "the missing logo");
    assert.deepEqual(reads, ["logo.png"]);
    assert.deepEqual(lines, []);
  });

  test("a listed file that cannot be read is a plain 500, and the log keeps why", async () => {
    const { handler, lines } = world();
    const response = await handler(pageRead("/locked.css"));
    assert.equal(response.status, 500);
    const text = await response.text();
    assert.equal(text, JSON.stringify({ error: GENTLE }));
    assert.equal(text.includes("/srv/"), false);
    assert.equal(lines.length, 1);
    assert.match(
      lines[0]?.line ?? "",
      /permission denied, open \/srv\/ui\/locked/,
    );
  });

  test("a file is given to a read alone: a change sent to its address finds no route", async () => {
    const { handler, reads } = world();
    const response = await handler(pageChange("/", {}));
    assert.equal(response.status, 404);
    assert.equal(await errorOf(response), "Not found.");
    assert.deepEqual(reads, []);
  });
});

describe("the API's routes", () => {
  test("are tried in order, and one answers only its own method", async () => {
    const reached: Array<string> = [];
    const { handler } = world([
      namedRoute("POST", /^\/api\/thing$/, "the change", reached),
      namedRoute("GET", /^\/api\/thing$/, "the first read", reached),
      namedRoute("GET", /^\/api\/(thing)$/, "the second read", reached),
    ]);
    const read = await handler(pageRead("/api/thing"));
    assert.deepEqual(await read.json(), { by: "the first read" });
    const change = await handler(pageChange("/api/thing", {}));
    assert.deepEqual(await change.json(), { by: "the change" });
    assert.deepEqual(reached, ["the first read", "the change"]);
  });

  test("a route is handed the request, what its path matched, and the request's address", async () => {
    const { handler } = world([
      {
        method: "GET",
        path: /^\/api\/tx\/([a-z0-9-]+)$/,
        handle: async (request, match, url) =>
          json(200, {
            id: match[1],
            after: url.searchParams.get("after"),
            accept: request.headers.get("accept"),
          }),
      },
    ]);
    const response = await handler(
      pageRead("/api/tx/tx-7?after=3", { accept: "application/json" }),
    );
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      id: "tx-7",
      after: "3",
      accept: "application/json",
    });
  });

  test("a path that no file and no route answers is a 404", async () => {
    const reached: Array<string> = [];
    const { handler } = world([
      namedRoute("GET", /^\/api\/thing$/, "the read", reached),
    ]);
    for (const request of [
      pageRead("/api/other"),
      pageRead("/api/thing/more"),
      pageChange("/api/thing", {}),
    ]) {
      const response = await handler(request);
      assert.equal(response.status, 404);
      assert.equal(await errorOf(response), "Not found.");
      carriesSharedHeaders(response, "a 404");
    }
    assert.deepEqual(reached, []);
  });

  test("a route's refusal reaches the page with its sentence, its status and its headers", async () => {
    const { handler, lines } = world([
      {
        method: "GET",
        path: /^\/api\/wallet$/,
        handle: async () => {
          throw new UserError("That is not a Solana wallet address.", 400);
        },
      },
      {
        method: "GET",
        path: /^\/api\/busy$/,
        handle: async () => {
          throw new HttpError("Try again shortly.", 429, {
            "retry-after": "5",
          });
        },
      },
    ]);
    const wallet = await handler(pageRead("/api/wallet"));
    assert.equal(wallet.status, 400);
    assert.equal(await errorOf(wallet), "That is not a Solana wallet address.");
    const busy = await handler(pageRead("/api/busy"));
    assert.equal(busy.status, 429);
    assert.equal(busy.headers.get("retry-after"), "5");
    carriesSharedHeaders(busy, "a refusal");
    assert.equal(await errorOf(busy), "Try again shortly.");
    assert.deepEqual(lines, [
      {
        level: "warn",
        line:
          "[http] GET /api/wallet: answered 400: That is not a Solana " +
          "wallet address.",
      },
      {
        level: "warn",
        line: "[http] GET /api/busy: answered 429: Try again shortly.",
      },
    ]);
  });

  test("a route's fault reaches the page as one plain sentence, and the log keeps the rest", async () => {
    const fault = new Error("cannot open /srv/app/pool.bin");
    const { handler, lines } = world([
      {
        method: "GET",
        path: /^\/api\/broken$/,
        handle: async () => {
          throw fault;
        },
      },
    ]);
    const response = await handler(pageRead("/api/broken"));
    assert.equal(response.status, 500);
    carriesSharedHeaders(response, "a fault");
    const text = await response.text();
    assert.equal(text, JSON.stringify({ error: GENTLE }));
    for (const leak of ["pool.bin", "/srv/", "    at "]) {
      assert.equal(text.includes(leak), false, leak);
    }
    assert.deepEqual(lines, [
      {
        level: "error",
        line:
          "[http] GET /api/broken: an internal error: cannot open " +
          "/srv/app/pool.bin",
        thrown: fault,
      },
    ]);
  });

  test("the log has a small step for each request, with its answer's status, and no error for a 404", async () => {
    const { handler, steps, lines } = world();
    await handler(pageRead("/"));
    await handler(pageRead("/nowhere"));
    assert.deepEqual(
      steps.map((line) => line.replace(/\d+ ms$/, "N ms")),
      ["[http] GET /: 200 in N ms", "[http] GET /nowhere: 404 in N ms"],
    );
    assert.deepEqual(lines, []);
  });

  test("the log never has what follows a path, where a person may have pasted a private key", async () => {
    const pasted = "5".repeat(88);
    const { handler, steps, lines } = world([
      {
        method: "GET",
        path: /^\/api\/stats$/,
        handle: async () => {
          throw new UserError("That is not a Solana wallet address.", 400);
        },
      },
    ]);
    await handler(pageRead(`/api/stats?wallet=${pasted}`));
    await handler(pageRead(`/nowhere?wallet=${pasted}`));
    assert.equal(lines.length, 1);
    assert.equal(steps.length, 2);
    for (const line of [...lines.map((kept) => kept.line), ...steps]) {
      assert.equal(line.includes(pasted), false, line);
    }
  });
});

describe("the check of who sent a request", () => {
  /**
   * Builds a handler with one route that takes a change, and notes
   * whether the route was reached.
   *
   * @returns The handler, what it did, and where the route notes itself.
   */
  function guarded(): World & { readonly reached: ReadonlyArray<string> } {
    const reached: Array<string> = [];
    const made = world([
      namedRoute("POST", /^\/api\/stake$/, "the stake", reached),
    ]);
    return { ...made, reached };
  }

  test("comes before any file: a Host that is not the server's own gets a 421 and no page", async () => {
    const { handler, reads } = guarded();
    for (const host of ["evil.example", "evil.example:5151", "127.0.0.1"]) {
      const response = await handler(pageRead("/", { host }));
      assert.equal(response.status, 421, host);
      assert.equal(
        await errorOf(response),
        "This server answers only on this machine.",
      );
      carriesSharedHeaders(response, "a 421");
    }
    assert.deepEqual(reads, []);
  });

  test("a method other than GET and POST gets a 405 that names the two, whatever it asks for", async () => {
    const { handler, reads, reached } = guarded();
    for (const method of ["PUT", "DELETE", "PATCH", "OPTIONS", "HEAD"]) {
      for (const path of ["/", "/api/stake", "/nowhere"]) {
        const response = await handler(
          new Request(`${ORIGIN}${path}`, {
            method,
            headers: { host: HOST, origin: ORIGIN, "x-gofurs": "1" },
          }),
        );
        assert.equal(response.status, 405, `${method} ${path}`);
        assert.equal(response.headers.get("allow"), "GET, POST");
        carriesSharedHeaders(response, "a 405");
      }
    }
    assert.deepEqual(reads, []);
    assert.deepEqual(reached, []);
  });

  test("a change reaches its route only from the app's own page", async () => {
    const { handler, reached } = guarded();
    const strangers: ReadonlyArray<Record<string, string>> = [
      { host: HOST, "x-gofurs": "1" },
      { host: HOST, origin: "http://evil.example", "x-gofurs": "1" },
      { host: HOST, origin: "null", "x-gofurs": "1" },
      { host: HOST, origin: ORIGIN },
      { host: HOST, origin: ORIGIN, "x-gofurs": "0" },
    ];
    for (const headers of strangers) {
      const response = await handler(
        new Request(`${ORIGIN}/api/stake`, {
          method: "POST",
          headers,
          body: "{}",
        }),
      );
      assert.equal(response.status, 403, JSON.stringify(headers));
      assert.equal(
        await errorOf(response),
        "That request did not come from the app itself.",
      );
      carriesSharedHeaders(response, "a 403");
    }
    assert.deepEqual(reached, []);
    const own = await handler(pageChange("/api/stake", {}));
    assert.equal(own.status, 200);
    assert.deepEqual(reached, ["the stake"]);
  });

  test("a refusal is a warning in the log, with why; a page that does not exist is none", async () => {
    const { handler, lines } = guarded();
    const refusals = [
      await handler(pageRead("/", { host: "evil.example" })),
      await handler(
        new Request(`${ORIGIN}/`, { method: "PUT", headers: { host: HOST } }),
      ),
      await handler(
        new Request(`${ORIGIN}/api/stake`, {
          method: "POST",
          headers: { host: HOST },
        }),
      ),
      await handler(pageRead("/nowhere")),
    ];
    assert.deepEqual(
      refusals.map((response) => response.status),
      [421, 405, 403, 404],
    );
    assert.deepEqual(lines, [
      {
        level: "warn",
        line:
          "[http] GET /: answered 421: This server answers only on this " +
          "machine.",
      },
      {
        level: "warn",
        line:
          "[http] PUT /: answered 405: This server does not answer that " +
          "method.",
      },
      {
        level: "warn",
        line:
          "[http] POST /api/stake: answered 403: That request did not come " +
          "from the app itself.",
      },
    ]);
  });
});
