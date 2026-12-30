/**
 * Tests for one endpoint's transport (`lib/rpc/endpoint-transport.ts`).
 * The rpc decider sends each attempt through it: one JSON-RPC request,
 * bounded in time and in the size of its answer. The tests cover the
 * request the transport sends, and large integers kept intact. They
 * cover the time limit on an attempt, and the caller's abort. They cover
 * an HTTP error, an answer that sends the app on to another address, one
 * that is no JSON, and one that is too large. They also cover an api key
 * kept out of messages, and out of what Node notes of each request.
 *
 * Each test runs against a JSON-RPC server of its own, on a loopback
 * port the system picks.
 *
 * @module
 */
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { performance } from "node:perf_hooks";
import { text } from "node:stream/consumers";
import { describe, test } from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import { inspect } from "node:util";
import {
  SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR,
  isSolanaError,
} from "@solana/kit";
import {
  createEndpointTransport,
  keepNoAddresses,
  redact,
  type AttemptLimits,
} from "../lib/rpc/endpoint-transport.ts";
import { NOT_RPC } from "../lib/rpc/rpc-errors.ts";

/** One request the test's server received. */
interface Received {
  /** The path it asked for. */
  readonly path: string;
  /** Its body, as text. */
  readonly body: string;
  /** The compression it said it takes. */
  readonly acceptEncoding: string | undefined;
}

/** A Solana JSON-RPC payload. */
const PAYLOAD = { jsonrpc: "2.0", id: 1, method: "getSlot", params: [] };

/** The largest slot a node can name: more than a JSON number holds. */
const LARGEST = 18446744073709551615n;

/** A key made up for these tests, with no real one's look. */
const KEY = "a-made-up-key";

/** What an attempt is kept within, unless a test says otherwise. */
const LIMITS: AttemptLimits = { timeoutMs: 5_000, maxAnswerBytes: 1_000 };

/** What the server answers a request it serves. */
const ANSWER = `{"jsonrpc":"2.0","id":1,"result":{"slot":${LARGEST}}}`;

/**
 * Runs a test against a server of its own. The server answers a
 * request for `/silent` never, `/down` with 503, `/limited` with 429
 * and a `Retry-After`, `/moved/STATUS` by sending on to `/ok`,
 * `/html` with a page that repeats a key, `/empty` with no body,
 * `/endless` with an answer that goes on until the asker hangs up, and
 * any other with {@link ANSWER}. It is closed when the test ends,
 * passed or failed.
 *
 * @param run - The test: given the server's base URL, and what it
 *   received so far.
 */
async function withServer(
  run: (base: string, received: ReadonlyArray<Received>) => Promise<void>,
): Promise<void> {
  const received: Array<Received> = [];
  const server = createServer((request, response) => {
    void text(request).then((body) => {
      received.push({
        path: request.url ?? "",
        body,
        acceptEncoding: request.headers["accept-encoding"],
      });
      if (request.url === "/silent") {
        return;
      }
      if (request.url === "/down") {
        response.writeHead(503, `${KEY} is blocked`).end(`${KEY} is blocked`);
        return;
      }
      const [, moved] = /^\/moved\/(\d+)$/.exec(request.url ?? "") ?? [];
      if (moved !== undefined) {
        response.writeHead(Number(moved), { location: "/ok" }).end();
        return;
      }
      if (request.url === "/html" || request.url === "/empty") {
        response
          .writeHead(200, { "content-type": "text/html" })
          .end(request.url === "/html" ? `<p>${KEY} is blocked</p>` : "");
        return;
      }
      if (request.url === "/endless") {
        const goOn = (): void => {
          response.write(" ".repeat(1_000), (error) => {
            if (error === null || error === undefined) {
              setImmediate(goOn);
            }
          });
        };
        goOn();
        return;
      }
      if (request.url === "/limited") {
        response.writeHead(429, { "retry-after": "3" }).end("slow down");
        return;
      }
      response
        .writeHead(200, { "content-type": "application/json" })
        .end(ANSWER);
    });
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  const { port } = server.address() as AddressInfo;
  try {
    await run(`http://127.0.0.1:${port}`, received);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => {
      server.close(resolve);
    });
  }
}

describe("createEndpointTransport", () => {
  test("posts the payload, and keeps a large integer intact", async () => {
    await withServer(async (base, received) => {
      const attempt = createEndpointTransport(`${base}/ok`, LIMITS);
      const answer = (await attempt(PAYLOAD, undefined)) as {
        readonly result: { readonly slot: bigint };
      };
      assert.equal(answer.result.slot, LARGEST);
      assert.equal(received.length, 1);
      assert.equal(received[0]?.path, "/ok");
      assert.deepEqual(JSON.parse(received[0]?.body ?? "{}"), PAYLOAD);
    });
  });

  test("writes a large integer of the payload as a number", async () => {
    await withServer(async (base, received) => {
      const attempt = createEndpointTransport(`${base}/ok`, LIMITS);
      await attempt(
        { ...PAYLOAD, params: [{ minContextSlot: LARGEST }] },
        undefined,
      );
      assert.ok(
        received[0]?.body.includes(`"minContextSlot":${LARGEST}`),
        received[0]?.body,
      );
    });
  });

  test("asks for a compressed answer", async () => {
    await withServer(async (base, received) => {
      await createEndpointTransport(`${base}/ok`, LIMITS)(PAYLOAD, undefined);
      assert.equal(received[0]?.acceptEncoding, "br,gzip,deflate");
    });
  });

  test("makes one HTTP request for each call, alike or not", async () => {
    await withServer(async (base, received) => {
      const attempt = createEndpointTransport(`${base}/ok`, LIMITS);
      await Promise.all([
        attempt(PAYLOAD, undefined),
        attempt(PAYLOAD, undefined),
      ]);
      assert.equal(received.length, 2);
    });
  });

  test("gives up on an endpoint that never answers, after its time limit", async () => {
    await withServer(async (base) => {
      const attempt = createEndpointTransport(`${base}/silent`, {
        ...LIMITS,
        timeoutMs: 10,
      });
      await assert.rejects(attempt(PAYLOAD, undefined), (error: unknown) => {
        assert.ok(error instanceof Error);
        assert.equal(error.name, "TimeoutError");
        return true;
      });
    });
  });

  test("the time limit holds when the caller gives a signal too", async () => {
    await withServer(async (base) => {
      const attempt = createEndpointTransport(`${base}/silent`, {
        ...LIMITS,
        timeoutMs: 10,
      });
      const caller = new AbortController();
      await assert.rejects(
        attempt(PAYLOAD, caller.signal),
        (error: unknown) => {
          assert.ok(error instanceof Error);
          assert.equal(error.name, "TimeoutError");
          return true;
        },
      );
      assert.equal(caller.signal.aborted, false);
    });
  });

  test("stops at once when the caller aborts", async () => {
    await withServer(async (base) => {
      const attempt = createEndpointTransport(`${base}/silent`, {
        ...LIMITS,
        timeoutMs: 60_000,
      });
      const caller = new AbortController();
      const pending = attempt(PAYLOAD, caller.signal);
      caller.abort(new Error("caller gave up"));
      await assert.rejects(pending, /caller gave up/);
    });
  });

  test("reports an HTTP error with its status", async () => {
    await withServer(async (base) => {
      const attempt = createEndpointTransport(`${base}/down`, LIMITS);
      await assert.rejects(attempt(PAYLOAD, undefined), (error: unknown) => {
        assert.ok(
          isSolanaError(error, SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR),
        );
        assert.equal(error.context.statusCode, 503);
        return true;
      });
    });
  });

  test("tells an HTTP error by its standard name, and not in the endpoint's own words, which can repeat the key", async () => {
    await withServer(async (base) => {
      const attempt = createEndpointTransport(`${base}/down`, LIMITS);
      await assert.rejects(attempt(PAYLOAD, undefined), (error: unknown) => {
        assert.ok(error instanceof Error);
        assert.match(error.message, /503.*Service Unavailable/);
        assert.equal(inspect(error).includes(KEY), false);
        return true;
      });
    });
  });

  test("follows no redirect: the other address is asked nothing", async () => {
    for (const status of [301, 302, 303, 307, 308]) {
      await withServer(async (base, received) => {
        const attempt = createEndpointTransport(
          `${base}/moved/${status}`,
          LIMITS,
        );
        await assert.rejects(attempt(PAYLOAD, undefined), (error: unknown) => {
          assert.ok(
            isSolanaError(error, SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR),
            String(error),
          );
          assert.equal(error.context.statusCode, status);
          return true;
        });
        assert.deepEqual(
          received.map(({ path }) => path),
          [`/moved/${status}`],
        );
      });
    }
  });

  test("says that no rpc service answers where the answer is no JSON, and does not quote it", async () => {
    await withServer(async (base) => {
      for (const path of ["/html", "/empty"]) {
        const attempt = createEndpointTransport(`${base}${path}`, LIMITS);
        await assert.rejects(attempt(PAYLOAD, undefined), (error: unknown) => {
          assert.ok(error instanceof Error);
          assert.equal(error.message, NOT_RPC);
          assert.equal(inspect(error).includes(KEY), false);
          return true;
        });
      }
    });
  });

  test("reads an answer of the most bytes allowed, and gives up on one a byte longer", async () => {
    await withServer(async (base) => {
      const readWithin = (maxAnswerBytes: number): Promise<unknown> =>
        createEndpointTransport(`${base}/ok`, { ...LIMITS, maxAnswerBytes })(
          PAYLOAD,
          undefined,
        );
      await readWithin(ANSWER.length);
      await assert.rejects(readWithin(ANSWER.length - 1), {
        message: "its answer is larger than 0 MB",
      });
    });
  });

  test("stops reading an answer that does not end, and says how large it may be", async () => {
    await withServer(async (base) => {
      const attempt = createEndpointTransport(`${base}/endless`, {
        ...LIMITS,
        maxAnswerBytes: 3_000_000,
      });
      await assert.rejects(attempt(PAYLOAD, undefined), {
        message: "its answer is larger than 3 MB",
      });
    });
  });

  test("reports a rate limit with the wait the endpoint asked for", async () => {
    await withServer(async (base) => {
      const attempt = createEndpointTransport(`${base}/limited`, LIMITS);
      await assert.rejects(attempt(PAYLOAD, undefined), (error: unknown) => {
        assert.ok(
          isSolanaError(error, SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR),
        );
        assert.equal(error.context.statusCode, 429);
        assert.equal(error.context.headers.get("retry-after"), "3");
        return true;
      });
    });
  });
});

describe("keepNoAddresses", () => {
  test("has Node keep no address of a request from then on, nor the key in it", async () => {
    await withServer(async (base) => {
      /*- Makes a request, and counts what Node noted of it. Node does so
          as the answer ends, so it is given a few turns. */
      const notesOf = async (url: string): Promise<number> => {
        await createEndpointTransport(url, LIMITS)(PAYLOAD, undefined);
        for (let turn = 0; turn < 5; turn += 1) {
          await nextTurn();
        }
        return performance.getEntriesByName(url).length;
      };
      assert.equal(await notesOf(`${base}/before?api-key=${KEY}`), 1);
      keepNoAddresses();
      assert.equal(await notesOf(`${base}/after?api-key=${KEY}`), 0);
    });
  });
});

describe("redact", () => {
  /** A URL that carries a key, in its path and in its query. */
  const KEYED = "https://rpc.example/v1/abc123?token=def456";

  test("replaces a keyed URL, and its path and query, with the name", () => {
    assert.equal(
      redact(`failed: ${KEYED}; path /v1/abc123?token=def456`, KEYED, "mine"),
      "failed: mine; path mine",
    );
  });

  test("replaces every place the URL is written", () => {
    assert.equal(
      redact(`${KEYED} refused; retrying ${KEYED}`, KEYED, "mine"),
      "mine refused; retrying mine",
    );
  });

  test("replaces the URL as a parser writes it, too", () => {
    const written = "https://RPC.Example/v1/abc123";
    assert.equal(
      redact("connect https://rpc.example/v1/abc123", written, "mine"),
      "connect mine",
    );
    assert.equal(redact(`connect ${written}`, written, "mine"), "connect mine");
  });

  test("a URL with no path leaves every other slash alone", () => {
    const plain = "https://rpc.example";
    assert.equal(
      redact(`GET / of ${plain} failed: 3/4 done`, plain, "public"),
      "GET / of public failed: 3/4 done",
    );
    assert.equal(
      redact("GET https://rpc.example/ failed", plain, "public"),
      "GET public failed",
    );
  });

  test("replaces the key alone, from the path or from the query, written plainly or encoded", () => {
    const inPath = "https://rpc.example/v2/a-made-up-key";
    assert.equal(
      redact("Invalid API key: a-made-up-key", inPath, "mine"),
      "Invalid API key: mine",
    );
    const inQuery = "https://rpc.example/?api-key=a-made-up%2Bkey&plan=free";
    assert.equal(
      redact("a-made-up+key is not known; a-made-up%2Bkey", inQuery, "mine"),
      "mine is not known; mine",
    );
  });

  test("replaces a key of the path that the endpoint repeats decoded, and passes over a piece that stands for nothing", () => {
    const encoded = "https://rpc.example/v2/a-made%2Fup%2Bkey/%zz";
    assert.equal(
      redact("a-made/up+key is not known", encoded, "mine"),
      "mine is not known",
    );
    assert.equal(
      redact("a-made%2Fup%2Bkey is not known", encoded, "mine"),
      "mine is not known",
    );
  });

  test("leaves a part of the URL too short to be a key alone", () => {
    const url = "https://rpc.example/v1/abc?plan=free";
    assert.equal(
      redact("the free plan of v1 has no abc", url, "mine"),
      "the free plan of v1 has no abc",
    );
  });

  test("leaves a text without the URL alone", () => {
    assert.equal(
      redact("HTTP 503", "https://rpc.example", "public"),
      "HTTP 503",
    );
  });

  test("replaces a URL that cannot be parsed just as it is written", () => {
    assert.equal(
      redact("no such host: not a url", "not a url", "broken"),
      "no such host: broken",
    );
  });
});
