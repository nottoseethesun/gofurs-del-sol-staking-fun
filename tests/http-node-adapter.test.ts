/**
 * Tests of serving a handler with Node's HTTP server
 * (`lib/http/node-adapter.ts`): how Node's request becomes a
 * `Request`, how a port is taken before its app is ready, what a
 * request that cannot be answered gets, and how the server closes.
 *
 * `toRequest` is tested on requests made in code, with no socket. The
 * rest is tested end to end: a server listens on a free port of
 * 127.0.0.1 and is asked with `fetch`, or byte for byte through a
 * socket where `fetch` would not send the request.
 *
 * @module
 */
import assert from "node:assert/strict";
import { IncomingMessage } from "node:http";
import { Socket, connect } from "node:net";
import { describe, test } from "node:test";
import {
  closeServer,
  reserve,
  serve,
  startClosing,
  toRequest,
  type ClientInfo,
} from "../lib/http/node-adapter.ts";
import { json } from "../lib/http/respond.ts";
import { UserError } from "../lib/user-error.ts";
import {
  portOf,
  rawAnswer,
  rawBody,
  rawHeaders,
  rawRequest,
  rawStatus,
  withServer,
} from "./helpers/http-listening.ts";
import { SHARED_HEADERS } from "./helpers/http-requests.ts";

/** The origin of a server the tests only speak of. */
const BASE = "http://127.0.0.1:5151";

/** Where a test's own server listens: this machine, on a free port. */
const FREE_PORT = { host: "127.0.0.1", port: 0 };

/**
 * Makes one of Node's requests in code, on a socket that is never
 * connected.
 *
 * @param method - The request's method; left unset when `undefined`.
 * @param url - The request's target; left unset when `undefined`.
 * @param rawHeaders - The headers as Node keeps them: a name, then its
 *   value, and so on.
 * @returns Node's request.
 */
function incoming(
  method: string | undefined,
  url: string | undefined,
  rawHeaders: ReadonlyArray<string> = [],
): IncomingMessage {
  const message = new IncomingMessage(new Socket());
  if (method !== undefined) {
    message.method = method;
  }
  if (url !== undefined) {
    message.url = url;
  }
  message.rawHeaders = [...rawHeaders];
  return message;
}

/**
 * Waits for news, but not for long.
 *
 * @param ms - The longest to wait, in milliseconds.
 * @param news - What is waited for.
 * @returns The news; `"late"` when it did not come in time.
 */
async function within(ms: number, news: Promise<string>): Promise<string> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<string>((resolve) => {
    timer = setTimeout(() => {
      resolve("late");
    }, ms);
  });
  try {
    return await Promise.race([news, late]);
  } finally {
    clearTimeout(timer);
  }
}

describe("toRequest", () => {
  test("a request's address is the server's own, with the path and query asked for", () => {
    const request = toRequest(incoming("GET", "/a/b?c=1&d=two"), BASE);
    assert.equal(request.method, "GET");
    assert.equal(request.url, "http://127.0.0.1:5151/a/b?c=1&d=two");
    assert.equal(request.body, null);
  });

  test("the address is never built from the request's Host, which is carried as a header", () => {
    const request = toRequest(
      incoming("GET", "/api/app", ["Host", "evil.example"]),
      BASE,
    );
    assert.equal(request.url, "http://127.0.0.1:5151/api/app");
    assert.equal(request.headers.get("host"), "evil.example");
  });

  test("every header is carried, and one sent twice keeps both values", () => {
    const request = toRequest(
      incoming("GET", "/", ["X-A", "1", "Accept", "text/html", "x-a", "2"]),
      BASE,
    );
    assert.equal(request.headers.get("x-a"), "1, 2");
    assert.equal(request.headers.get("accept"), "text/html");
  });

  test("a header's name with no value after it is left out", () => {
    const request = toRequest(incoming("GET", "/", ["X-A", "1", "X-B"]), BASE);
    assert.deepEqual([...request.headers.keys()], ["x-a"]);
  });

  test("a request with no method and no path reads as a GET of the root", () => {
    const request = toRequest(incoming(undefined, undefined), BASE);
    assert.equal(request.method, "GET");
    assert.equal(request.url, "http://127.0.0.1:5151/");
    assert.equal(request.body, null);
  });

  test("a HEAD has no body, like a GET", () => {
    assert.equal(toRequest(incoming("HEAD", "/x"), BASE).body, null);
  });

  test("a POST's body is carried as it arrives", async () => {
    const message = incoming("POST", "/api/stake", [
      "Content-Type",
      "application/json",
    ]);
    const request = toRequest(message, BASE);
    message.push(Buffer.from('{"nonce":'));
    message.push(Buffer.from("3}"));
    message.push(null);
    assert.equal(request.method, "POST");
    assert.equal(request.headers.get("content-type"), "application/json");
    assert.equal(await request.text(), '{"nonce":3}');
  });

  test("dots in a path are resolved before a handler sees it", () => {
    const climbing = toRequest(incoming("GET", "/../etc/passwd"), BASE);
    assert.equal(new URL(climbing.url).pathname, "/etc/passwd");
    const winding = toRequest(incoming("GET", "/a/./b/../c?d=/../e"), BASE);
    assert.equal(winding.url, "http://127.0.0.1:5151/a/c?d=/../e");
  });

  test("a target that is no path on this server is refused", () => {
    const targets = [
      "//evil.example/app.js",
      "http://evil.example/app.js",
      `${BASE}/app.js`,
      "*",
    ];
    for (const target of targets) {
      assert.throws(
        () => toRequest(incoming("GET", target), BASE),
        {
          name: "TypeError",
          message: "the request names no path on this server",
        },
        target,
      );
    }
  });

  test("the request gives up when the signal it was made with does", () => {
    const gone = new AbortController();
    const request = toRequest(incoming("GET", "/wait"), BASE, gone.signal);
    assert.equal(request.signal.aborted, false);
    gone.abort();
    assert.equal(request.signal.aborted, true);
  });

  test("a method a Request cannot hold, such as TRACE, makes the constructor throw", () => {
    assert.throws(() => toRequest(incoming("TRACE", "/"), BASE), TypeError);
  });
});

describe("a served handler", () => {
  test("is handed each request and who sent it, and its answer is carried back", async () => {
    const clients: Array<ClientInfo | undefined> = [];
    const signals: Array<AbortSignal> = [];
    await withServer(
      () => async (request, client) => {
        clients.push(client);
        signals.push(request.signal);
        const url = new URL(request.url);
        return json(
          201,
          {
            method: request.method,
            path: url.pathname,
            query: url.search,
            header: request.headers.get("x-test"),
            text: await request.text(),
          },
          { "x-answer": "yes" },
        );
      },
      async ({ origin }) => {
        const response = await fetch(`${origin}/a/b?c=1`, {
          method: "POST",
          headers: { "x-test": "yes" },
          body: "hello",
        });
        assert.equal(response.status, 201);
        assert.equal(response.headers.get("x-answer"), "yes");
        assert.equal(
          response.headers.get("content-type"),
          "application/json; charset=utf-8",
        );
        assert.deepEqual(await response.json(), {
          method: "POST",
          path: "/a/b",
          query: "?c=1",
          header: "yes",
          text: "hello",
        });
        assert.deepEqual(clients, [{ address: "127.0.0.1" }]);
        assert.equal(
          signals[0]?.aborted,
          false,
          "an answer that was sent is not a browser that went away",
        );
      },
    );
  });

  test("an answer's bytes arrive as they are", async () => {
    const bytes = Uint8Array.of(0, 255, 137, 80, 78, 71);
    await withServer(
      () => async () =>
        new Response(bytes, { headers: { "content-type": "image/png" } }),
      async ({ origin }) => {
        const response = await fetch(`${origin}/logo`);
        assert.equal(response.headers.get("content-type"), "image/png");
        assert.deepEqual(new Uint8Array(await response.arrayBuffer()), bytes);
      },
    );
  });

  test("a handler that fails is answered 500 in one plain sentence with nothing of the failure, which is logged", async () => {
    await withServer(
      () => async () => {
        throw new Error("unanswerable in /srv/app/lib");
      },
      async ({ origin, lines }) => {
        const response = await fetch(`${origin}/x?y=1`);
        assert.equal(response.status, 500);
        assert.equal(
          await response.text(),
          '{"error":"Something went wrong; the server log has details."}',
        );
        assert.deepEqual(lines, [
          "[http] could not answer GET /x?y=1: Error: unanswerable in /srv/app/lib",
        ]);
      },
    );
  });

  test("a request a Request cannot hold is answered 400 and logged, and the server lives on", async () => {
    await withServer(
      () => async () => json(200, { ok: true }),
      async ({ listen, origin, lines }) => {
        const host = `127.0.0.1:${listen.port}`;
        const answer = await rawAnswer(
          listen.port,
          rawRequest("TRACE", "/", host),
        );
        assert.equal(rawStatus(answer), 400);
        assert.equal(
          rawBody(answer),
          '{"error":"That request could not be read."}',
        );
        assert.equal(lines.length, 1);
        assert.ok(
          lines[0]?.startsWith("[http] refused TRACE /: TypeError"),
          lines[0],
        );
        const after = await fetch(`${origin}/`);
        assert.equal(after.status, 200);
        assert.deepEqual(await after.json(), { ok: true });
      },
    );
  });

  test("an answer the server writes by itself still forbids sniffing, framing and caching", async () => {
    await withServer(
      () => async () => {
        throw new Error("unanswerable");
      },
      async ({ listen, origin }) => {
        const failed = await fetch(`${origin}/`);
        assert.equal(failed.status, 500);
        const refused = await rawAnswer(
          listen.port,
          rawRequest("TRACE", "/", `127.0.0.1:${listen.port}`),
        );
        assert.equal(rawStatus(refused), 400);
        for (const headers of [failed.headers, rawHeaders(refused)]) {
          for (const [name, value] of SHARED_HEADERS) {
            assert.equal(headers.get(name), value, name);
          }
        }
      },
    );
  });

  test("hears it when the browser goes away before the answer", async () => {
    let arrived = (): void => {};
    const arriving = new Promise<void>((resolve) => {
      arrived = resolve;
    });
    let heard = (): void => {};
    const hearing = new Promise<string>((resolve) => {
      heard = () => {
        resolve("heard");
      };
    });
    await withServer(
      () => async (request) => {
        request.signal.addEventListener("abort", heard);
        arrived();
        await hearing;
        return json(200, {});
      },
      async ({ listen }) => {
        const socket = connect(listen.port, "127.0.0.1");
        socket.write(
          `GET /wait HTTP/1.1\r\nHost: 127.0.0.1:${listen.port}\r\n\r\n`,
        );
        await arriving;
        socket.destroy();
        assert.equal(await within(2_000, hearing), "heard");
      },
    );
  });
});

describe("a port", () => {
  test("is taken on the address the server is given, and no other", async () => {
    const taken = await reserve(FREE_PORT, () => {});
    try {
      const address = taken.server.address();
      assert.ok(address !== null && typeof address !== "string");
      assert.equal(address.address, "127.0.0.1");
      assert.equal(address.family, "IPv4");
    } finally {
      await closeServer(taken.server);
    }
  });

  test("taken first answers that the app is starting, until the app is ready", async () => {
    const taken = await reserve(FREE_PORT, () => {});
    try {
      const url = `http://127.0.0.1:${portOf(taken.server)}/api/app`;
      const early = await fetch(url);
      assert.equal(early.status, 503);
      assert.deepEqual(await early.json(), {
        error: "This app is still starting: try again in a moment.",
      });
      taken.serve(async () => json(200, { ready: true }));
      const later = await fetch(url);
      assert.equal(later.status, 200);
      assert.deepEqual(await later.json(), { ready: true });
    } finally {
      await closeServer(taken.server);
    }
  });

  test("in use is refused in one line that names the address, before anything is served", async () => {
    await withServer(
      () => async () => json(200, { first: true }),
      async ({ listen, origin }) => {
        let served = false;
        const second = serve(
          async () => {
            served = true;
            return json(200, { second: true });
          },
          listen,
          () => {},
        );
        await assert.rejects(second, (error) => {
          assert.ok(error instanceof UserError, String(error));
          assert.equal(error.status, 500);
          const start = `Cannot listen on http://127.0.0.1:${listen.port}: `;
          assert.ok(error.message.startsWith(start), error.message);
          assert.match(error.message, /EADDRINUSE/);
          assert.equal(error.message.includes("\n"), false);
          return true;
        });
        const answer = await fetch(`${origin}/`);
        assert.deepEqual(await answer.json(), { first: true });
        assert.equal(served, false);
      },
    );
  });

  test("on ::1 answers a request sent to that address, when the server is set to listen there", async (t) => {
    const taken = await reserve({ host: "::1", port: 0 }, () => {}).catch(
      () => null,
    );
    if (taken === null) {
      t.skip("this machine has no ::1 address to listen on");
      return;
    }
    try {
      taken.serve(async () => json(200, { ok: true }));
      const answer = await fetch(`http://[::1]:${portOf(taken.server)}/`);
      assert.equal(answer.status, 200);
    } finally {
      await closeServer(taken.server);
    }
  });
});

describe("closeServer", () => {
  test("answers the request in flight, and takes no new one", async () => {
    let release = (): void => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let arrived = (): void => {};
    const arriving = new Promise<void>((resolve) => {
      arrived = resolve;
    });
    const server = await serve(
      async () => {
        arrived();
        await held;
        return json(200, { done: true });
      },
      FREE_PORT,
      () => {},
    );
    const port = portOf(server);
    const inFlight = rawAnswer(
      port,
      rawRequest("GET", "/slow", `127.0.0.1:${port}`),
    );
    await arriving;
    let closed = false;
    const closing = closeServer(server).then(() => {
      closed = true;
    });
    try {
      await assert.rejects(fetch(`http://127.0.0.1:${port}/new`));
      assert.equal(closed, false);
    } finally {
      release();
    }
    const answer = await inFlight;
    assert.equal(rawStatus(answer), 200);
    assert.equal(rawBody(answer), '{"done":true}');
    await closing;
    assert.equal(closed, true);
  });

  test("refuses a server that is not listening", async () => {
    const server = await serve(
      async () => json(200, {}),
      FREE_PORT,
      () => {},
    );
    await closeServer(server);
    await assert.rejects(closeServer(server), /not running/i);
  });
});

describe("startClosing", () => {
  test("stops the server listening at once, before its wait is asked for", async () => {
    const server = await serve(
      async () => json(200, {}),
      FREE_PORT,
      () => {},
    );
    const port = portOf(server);
    const closed = startClosing(server);
    assert.equal(server.listening, false);
    await assert.rejects(fetch(`http://127.0.0.1:${port}/new`));
    await closed();
  });

  test("makes the answer to a request in flight the last on its connection, which closes with it", async () => {
    let release = (): void => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let arrived = (): void => {};
    const arriving = new Promise<void>((resolve) => {
      arrived = resolve;
    });
    const server = await serve(
      async () => {
        arrived();
        await held;
        return json(200, { done: true });
      },
      FREE_PORT,
      () => {},
    );
    /*- Left to itself, the server would keep this connection for an
        hour after its answer. A close that waited for that would run
        into the test's one-minute limit. */
    server.keepAliveTimeout = 3_600_000;
    const port = portOf(server);
    /*- The request asks for no close, as a browser's does not. So the
        whole answer is read only if the server ends the connection. */
    const inFlight = rawAnswer(
      port,
      `GET /slow HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\n\r\n`,
    );
    await arriving;
    const closed = startClosing(server);
    release();
    const answer = await inFlight;
    assert.equal(rawStatus(answer), 200);
    assert.equal(rawHeaders(answer).get("connection"), "close");
    assert.equal(rawBody(answer), '{"done":true}');
    await closed();
  });

  test("hands back a wait that throws for a server that was not listening", async () => {
    const server = await serve(
      async () => json(200, {}),
      FREE_PORT,
      () => {},
    );
    await closeServer(server);
    const closed = startClosing(server);
    await assert.rejects(closed(), /not running/i);
  });
});

describe("an answer's connection", () => {
  test("is kept for the next request while the server listens", async () => {
    await withServer(
      () => async () => json(200, { ok: true }),
      async ({ origin }) => {
        const response = await fetch(`${origin}/`);
        assert.equal(response.headers.get("connection"), "keep-alive");
        assert.deepEqual(await response.json(), { ok: true });
      },
    );
  });
});
