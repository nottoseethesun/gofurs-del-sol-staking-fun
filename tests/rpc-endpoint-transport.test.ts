/**
 * Tests for one endpoint's transport (`lib/rpc/endpoint-transport.ts`).
 * The rpc decider sends each attempt through it: one JSON-RPC request,
 * bounded in time. The tests cover the request the transport sends, and
 * large integers kept intact. They cover the time limit on an attempt,
 * and the caller's abort. They also cover an HTTP error, and an api key
 * kept out of messages.
 *
 * Each test runs against a JSON-RPC server of its own, on a loopback
 * port the system picks.
 *
 * @module
 */
import assert from "node:assert/strict";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, test } from "node:test";
import {
  SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR,
  isSolanaError,
} from "@solana/kit";
import {
  createEndpointTransport,
  redact,
} from "../lib/rpc/endpoint-transport.ts";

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

/** What the server answers a request it serves. */
const ANSWER = `{"jsonrpc":"2.0","id":1,"result":{"slot":${LARGEST}}}`;

/**
 * Reads a request's body.
 *
 * @param request - The request.
 * @returns Its text.
 */
async function bodyOf(request: IncomingMessage): Promise<string> {
  const chunks: Array<Buffer> = [];
  for await (const chunk of request) {
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/**
 * Runs a test against a server of its own. The server answers a
 * request for `/silent` never, `/down` with 503, `/limited` with 429
 * and a `Retry-After`, and any other with {@link ANSWER}. It is closed
 * when the test ends, passed or failed.
 *
 * @param run - The test: given the server's base URL, and what it
 *   received so far.
 */
async function withServer(
  run: (base: string, received: ReadonlyArray<Received>) => Promise<void>,
): Promise<void> {
  const received: Array<Received> = [];
  const server = createServer((request, response) => {
    void bodyOf(request).then((body) => {
      received.push({
        path: request.url ?? "",
        body,
        acceptEncoding: request.headers["accept-encoding"],
      });
      if (request.url === "/silent") {
        return;
      }
      if (request.url === "/down") {
        response.writeHead(503).end("down");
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
      const attempt = createEndpointTransport(`${base}/ok`, 5_000);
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
      const attempt = createEndpointTransport(`${base}/ok`, 5_000);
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
      await createEndpointTransport(`${base}/ok`, 5_000)(PAYLOAD, undefined);
      assert.equal(received[0]?.acceptEncoding, "br,gzip,deflate");
    });
  });

  test("makes one HTTP request for each call, alike or not", async () => {
    await withServer(async (base, received) => {
      const attempt = createEndpointTransport(`${base}/ok`, 5_000);
      await Promise.all([
        attempt(PAYLOAD, undefined),
        attempt(PAYLOAD, undefined),
      ]);
      assert.equal(received.length, 2);
    });
  });

  test("gives up on an endpoint that never answers, after its time limit", async () => {
    await withServer(async (base) => {
      const attempt = createEndpointTransport(`${base}/silent`, 10);
      await assert.rejects(attempt(PAYLOAD, undefined), (error: unknown) => {
        assert.ok(error instanceof Error);
        assert.equal(error.name, "TimeoutError");
        return true;
      });
    });
  });

  test("the time limit holds when the caller gives a signal too", async () => {
    await withServer(async (base) => {
      const attempt = createEndpointTransport(`${base}/silent`, 10);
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
      const attempt = createEndpointTransport(`${base}/silent`, 60_000);
      const caller = new AbortController();
      const pending = attempt(PAYLOAD, caller.signal);
      caller.abort(new Error("caller gave up"));
      await assert.rejects(pending, /caller gave up/);
    });
  });

  test("reports an HTTP error with its status", async () => {
    await withServer(async (base) => {
      const attempt = createEndpointTransport(`${base}/down`, 5_000);
      await assert.rejects(attempt(PAYLOAD, undefined), (error: unknown) => {
        assert.ok(
          isSolanaError(error, SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR),
        );
        assert.equal(error.context.statusCode, 503);
        return true;
      });
    });
  });

  test("reports a rate limit with the wait the endpoint asked for", async () => {
    await withServer(async (base) => {
      const attempt = createEndpointTransport(`${base}/limited`, 5_000);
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
