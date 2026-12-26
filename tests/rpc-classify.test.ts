/**
 * Tests for how one rpc attempt is classified (`lib/rpc/classify.ts`).
 * The rpc decider acts on each verdict. The verdict tells whether the
 * endpoint failed, or the request got its own answer. The tests cover
 * the endpoint's fault, a method it cannot serve, and a rate limit.
 * They also cover the request's own answer, a result, and the caller
 * giving up. Errors are kit's own `SolanaError`s. Envelopes carry codes
 * as kit parses them, as `bigint`s.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  classifyResponse,
  classifyThrown,
  retryAfterMs,
  thrownText,
} from "../lib/rpc/classify.ts";
import { NOT_RPC } from "../lib/rpc/rpc-errors.ts";
import { CLOCK_START } from "./helpers/fake-clock.ts";
import { httpError } from "./helpers/rpc-fakes.ts";

/** What a rate limit's verdict says. */
const LIMITED = "HTTP 429, too many requests for now";

/** A fixed clock. */
const now = (): number => CLOCK_START;

/**
 * A JSON-RPC error envelope, its code a bigint, as kit parses it.
 *
 * @param code - The code.
 * @param message - The message.
 * @returns The envelope.
 */
function envelope(code: number, message = "error"): unknown {
  return { jsonrpc: "2.0", id: 1n, error: { code: BigInt(code), message } };
}

describe("classifyResponse", () => {
  test("a result is ok", () => {
    assert.deepEqual(
      classifyResponse({ jsonrpc: "2.0", id: 1n, result: "ok" }),
      { kind: "ok" },
    );
  });

  test("each code that blames the node is a fault, and says which", () => {
    const meanings: ReadonlyArray<readonly [number, string]> = [
      [-32005, "node unhealthy"],
      [-32016, "node behind: minimum context slot not reached"],
      [-32019, "long-term storage unreachable"],
      [-32603, "internal error"],
    ];
    for (const [code, meaning] of meanings) {
      assert.deepEqual(classifyResponse(envelope(code)), {
        kind: "fault",
        reason: `JSON-RPC ${code}: ${meaning}`,
      });
    }
  });

  test("a code is read whether it came as a bigint or as a number", () => {
    assert.equal(
      classifyResponse({ error: { code: -32005, message: "behind" } }).kind,
      "fault",
    );
    assert.equal(
      classifyResponse({ error: { code: -32005n, message: "behind" } }).kind,
      "fault",
    );
  });

  test("a method the endpoint cannot serve is a capability, not a fault", () => {
    const meanings: ReadonlyArray<readonly [number, string]> = [
      [-32601, "method not served"],
      [-32010, "key excluded from the endpoint's account indexes"],
      [-32011, "transaction history not available"],
    ];
    for (const [code, meaning] of meanings) {
      assert.deepEqual(classifyResponse(envelope(code)), {
        kind: "capability",
        reason: `JSON-RPC ${code}: ${meaning}`,
      });
    }
  });

  test("a gateway's rate limit is told by its code", () => {
    assert.deepEqual(classifyResponse(envelope(-32429)), {
      kind: "rate-limited",
      reason: "JSON-RPC -32429: rate limited",
      retryAfterMs: null,
    });
  });

  test("a rate limit is told by its message, whatever its code", () => {
    for (const message of [
      "Too Many Requests for this key",
      "rate limit exceeded",
      "You hit the RateLimit",
      "rate-limited: slow down",
    ]) {
      assert.deepEqual(
        classifyResponse(envelope(-32000, message)),
        {
          kind: "rate-limited",
          reason: "JSON-RPC -32000: rate limited",
          retryAfterMs: null,
        },
        message,
      );
    }
  });

  test("a code that blames the node stays a fault, whatever its message", () => {
    assert.equal(
      classifyResponse(envelope(-32005, "too many requests")).kind,
      "fault",
    );
    assert.equal(
      classifyResponse(envelope(-32601, "rate limit")).kind,
      "capability",
    );
  });

  test("the request's own errors, and unknown codes, are its answer", () => {
    for (const code of [-32002, -32003, -32602, -32600, -32007, -32099]) {
      assert.deepEqual(classifyResponse(envelope(code)), { kind: "answer" });
    }
  });

  test("an error with no message is judged by its code alone", () => {
    assert.deepEqual(classifyResponse({ error: { code: -32002n } }), {
      kind: "answer",
    });
    assert.deepEqual(
      classifyResponse({ error: { code: -32429n, message: 7 } }),
      {
        kind: "rate-limited",
        reason: "JSON-RPC -32429: rate limited",
        retryAfterMs: null,
      },
    );
  });

  test("a response that holds a result is one, whatever the result is", () => {
    for (const result of [null, 0, "", false, [], { value: null }]) {
      for (const response of [{ result }, { result, error: null }]) {
        assert.deepEqual(
          classifyResponse(response),
          { kind: "ok" },
          JSON.stringify(response),
        );
      }
    }
  });

  test("a response with neither a result nor an error with a code is no rpc service's: a fault", () => {
    const responses: ReadonlyArray<unknown> = [
      null,
      "text",
      7,
      {},
      [],
      { message: "Service temporarily unavailable" },
      { error: null },
      { error: "text" },
      { error: { message: "an error with no code" } },
      { error: { code: "-32005", message: "a code that is no number" } },
    ];
    for (const response of responses) {
      assert.deepEqual(
        classifyResponse(response),
        { kind: "fault", reason: NOT_RPC },
        JSON.stringify(response),
      );
    }
  });
});

describe("classifyThrown", () => {
  test("the caller's own abort outranks everything", () => {
    assert.deepEqual(classifyThrown(httpError(503), true, now), {
      kind: "aborted",
    });
    assert.deepEqual(classifyThrown(httpError(429), true, now), {
      kind: "aborted",
    });
    assert.deepEqual(classifyThrown(new Error("gave up"), true, now), {
      kind: "aborted",
    });
  });

  test("HTTP 5xx and the endpoint's 4xx are faults", () => {
    for (const status of [500, 502, 503, 504, 599]) {
      assert.deepEqual(classifyThrown(httpError(status), false, now), {
        kind: "fault",
        reason: `HTTP ${status}`,
      });
    }
    for (const status of [401, 402, 403, 404, 405, 408, 410, 421]) {
      const error = httpError(status);
      assert.deepEqual(classifyThrown(error, false, now), {
        kind: "fault",
        reason: thrownText(error),
      });
    }
  });

  test("an answer that sends the app on to another address is a fault", () => {
    for (const status of [301, 302, 303, 307, 308]) {
      assert.deepEqual(classifyThrown(httpError(status), false, now), {
        kind: "fault",
        reason: `HTTP ${status}, it sends the app on to another address`,
      });
    }
  });

  test("HTTP 400 and 413 are the request's own answer", () => {
    for (const status of [400, 413]) {
      assert.deepEqual(classifyThrown(httpError(status), false, now), {
        kind: "answer",
      });
    }
  });

  test("HTTP 429 is a rate limit, carrying Retry-After", () => {
    assert.deepEqual(
      classifyThrown(httpError(429, { "Retry-After": "5" }), false, now),
      { kind: "rate-limited", reason: LIMITED, retryAfterMs: 5_000 },
    );
    assert.deepEqual(classifyThrown(httpError(429), false, now), {
      kind: "rate-limited",
      reason: LIMITED,
      retryAfterMs: null,
    });
  });

  test("HTTP 429 reads a Retry-After that is a date, by the clock given", () => {
    const at = new Date(CLOCK_START + 9_000).toUTCString();
    assert.deepEqual(
      classifyThrown(httpError(429, { "retry-after": at }), false, now),
      { kind: "rate-limited", reason: LIMITED, retryAfterMs: 9_000 },
    );
  });

  test("a network error is a fault, naming its cause", () => {
    const error = new TypeError("fetch failed", {
      cause: new Error("connect ECONNREFUSED 127.0.0.1:9"),
    });
    assert.deepEqual(classifyThrown(error, false, now), {
      kind: "fault",
      reason: "fetch failed: connect ECONNREFUSED 127.0.0.1:9",
    });
  });

  test("an error with no cause is a fault with its own message", () => {
    assert.deepEqual(classifyThrown(new Error("socket hang up"), false, now), {
      kind: "fault",
      reason: "socket hang up",
    });
  });

  test("a cause that is no error is named as text", () => {
    const odd = new Error("fetch failed", { cause: "the line dropped" });
    assert.deepEqual(classifyThrown(odd, false, now), {
      kind: "fault",
      reason: "fetch failed: the line dropped",
    });
  });

  test("the attempt's own timeout is a fault", () => {
    const timeout = new DOMException(
      "The operation timed out.",
      "TimeoutError",
    );
    assert.deepEqual(classifyThrown(timeout, false, now), {
      kind: "fault",
      reason: "it did not answer in time",
    });
  });

  test("a body that is not JSON is a fault", () => {
    assert.deepEqual(
      classifyThrown(new SyntaxError("Unexpected token <"), false, now),
      { kind: "fault", reason: "Unexpected token <" },
    );
  });

  test("anything else thrown is a fault, described as text", () => {
    assert.deepEqual(classifyThrown("the line dropped", false, now), {
      kind: "fault",
      reason: "the line dropped",
    });
  });
});

describe("thrownText", () => {
  test("says what an HTTP status means for someone who typed an address or a key", () => {
    const refused = "the key or the address was not accepted";
    const nothing = "no rpc service answers at that address";
    for (const [status, words] of [
      [401, refused],
      [402, "the provider asks for a payment"],
      [403, refused],
      [404, nothing],
      [405, nothing],
      [429, "too many requests for now"],
    ] as const) {
      assert.equal(thrownText(httpError(status)), `HTTP ${status}, ${words}`);
    }
    assert.equal(thrownText(httpError(503)), "HTTP 503");
  });

  test("says that an answer did not come in time, in place of the browser's words for it", () => {
    const timeout = new DOMException(
      "The operation timed out.",
      "TimeoutError",
    );
    assert.equal(thrownText(timeout), "it did not answer in time");
    const other = new DOMException("The operation was aborted.", "AbortError");
    assert.equal(thrownText(other), "The operation was aborted.");
  });

  test("names the cause, which says why, and anything else as text", () => {
    const failed = new TypeError("fetch failed", {
      cause: new Error("getaddrinfo ENOTFOUND rpc.example"),
    });
    assert.equal(
      thrownText(failed),
      "fetch failed: getaddrinfo ENOTFOUND rpc.example",
    );
    assert.equal(thrownText("the line dropped"), "the line dropped");
  });
});

describe("retryAfterMs", () => {
  test("reads seconds", () => {
    assert.equal(retryAfterMs("5", now), 5_000);
    assert.equal(retryAfterMs("0", now), 0);
    assert.equal(retryAfterMs("1.5", now), 1_500);
    assert.equal(retryAfterMs(" 12 ", now), 12_000);
  });

  test("reads an HTTP date", () => {
    assert.equal(
      retryAfterMs(new Date(CLOCK_START + 7_000).toUTCString(), now),
      7_000,
    );
  });

  test("a date that has passed means no wait", () => {
    assert.equal(
      retryAfterMs(new Date(CLOCK_START - 7_000).toUTCString(), now),
      0,
    );
  });

  test("answers null for nothing, a negative, or nonsense", () => {
    for (const value of [null, undefined, "", " ", "-1", "soon", "Infinity"]) {
      assert.equal(retryAfterMs(value, now), null, String(value));
    }
  });
});
