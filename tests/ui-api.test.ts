/**
 * Tests of the page's calls to its server (`lib/ui/api.ts`).
 *
 * Every request that changes anything carries the `x-gofurs` header,
 * which the server demands. Every way a call can fail ends as an
 * `ApiError` whose message is a sentence for the person at the page:
 * the server's own sentence when it sent one, and a plain one when
 * the app could not be reached or its answer could not be read. A
 * call the page ended itself is not a failure, and is handed on as
 * the abort it is.
 *
 * No request leaves this process. A stand-in takes the place of
 * `fetch` for the length of one call, and answers with a response of
 * the test's own.
 *
 * @module
 */
import assert from "node:assert/strict";
import { afterEach, describe, mock, test } from "node:test";
import {
  ApiError,
  NOT_ANSWERING,
  getJson,
  isAbort,
  postJson,
  readJson,
} from "../lib/ui/api.ts";

/** One request the page sent. */
interface Sent {
  /** The path it went to. */
  readonly path: string;
  /** What `fetch` was told of the request. */
  readonly init: RequestInit;
}

/** What stands in for the server: it answers a request, or fails. */
type Server = (request: Sent) => Promise<Response>;

/** What the page says when an answer cannot be read. */
const UNREADABLE =
  /^The app sent an answer the page could not read \(status (\d+)\)\. Reload the page and try again\.$/;

/**
 * Runs work while a stand-in answers the page's requests.
 *
 * @param server - Answers each request.
 * @param work - The work that sends requests; it is handed the list
 *   of the requests sent so far.
 * @returns What the work returned.
 */
async function served<T>(
  server: Server,
  work: (sent: ReadonlyArray<Sent>) => Promise<T>,
): Promise<T> {
  const sent: Array<Sent> = [];
  const stand: typeof fetch = (input, init = {}) => {
    const request = { path: String(input), init };
    sent.push(request);
    return server(request);
  };
  /*-
   *  TEST-ONLY global swap: the page's `lib/ui/api.ts` calls the
   *  browser's `fetch` itself, as page code does, and takes none from
   *  its caller, so there is no seam for it. Restored pristine in the
   *  `finally` below, immediately after the work that needed it. The
   *  `afterEach` of this file restores it once more, should a test
   *  end on the way.
   */
  const swapped = mock.method(globalThis, "fetch", stand);
  try {
    return await work(sent);
  } finally {
    swapped.mock.restore();
  }
}

/**
 * Makes a server that answers every request with JSON.
 *
 * @param status - The answer's status.
 * @param body - The value the answer holds.
 * @returns The server.
 */
function answering(status: number, body: unknown): Server {
  return () => Promise.resolve(new Response(JSON.stringify(body), { status }));
}

/**
 * Makes a server that answers every request with a text as it is.
 *
 * @param status - The answer's status.
 * @param text - The answer's body.
 * @returns The server.
 */
function saying(status: number, text: string): Server {
  return () => Promise.resolve(new Response(text, { status }));
}

/**
 * Makes a server that cannot be reached.
 *
 * @returns The server: every request to it fails as `fetch` fails.
 */
function unreachable(): Server {
  return () => Promise.reject(new TypeError("fetch failed"));
}

/**
 * Makes a server that never answers, and ends a request when the page
 * ends it.
 *
 * @returns The server.
 */
function silent(): Server {
  return ({ init }) =>
    new Promise<Response>((_resolve, reject) => {
      init.signal?.addEventListener("abort", () => {
        reject(init.signal?.reason);
      });
    });
}

/**
 * Takes the failure of a call that must fail.
 *
 * @param call - The call.
 * @returns What it threw.
 */
async function failureOf(call: Promise<unknown>): Promise<unknown> {
  try {
    await call;
  } catch (error) {
    return error;
  }
  return assert.fail("the call answered, and should have failed");
}

/**
 * Takes the `ApiError` of a call that must fail with one.
 *
 * @param call - The call.
 * @returns The error.
 */
async function apiErrorOf(call: Promise<unknown>): Promise<ApiError> {
  const error = await failureOf(call);
  assert.ok(error instanceof ApiError, `threw ${String(error)}`);
  return error;
}

afterEach(() => {
  mock.restoreAll();
});

describe("ApiError", () => {
  test("is an error with a message for the person and the answer's status", () => {
    const error = new ApiError("The pool takes no new stakes now.", 409);
    assert.ok(error instanceof Error);
    assert.equal(error.name, "ApiError");
    assert.equal(error.message, "The pool takes no new stakes now.");
    assert.equal(error.status, 409);
  });
});

describe("isAbort", () => {
  test("is true for the error of a call the page ended", () => {
    const controller = new AbortController();
    controller.abort();
    assert.equal(isAbort(controller.signal.reason), true);
    assert.equal(isAbort(new DOMException("Ended.", "AbortError")), true);
  });

  test("is false for any other failure", () => {
    const others = [
      new DOMException("Too slow.", "TimeoutError"),
      new TypeError("fetch failed"),
      new ApiError(NOT_ANSWERING, 0),
      new Error("AbortError"),
      "AbortError",
      null,
      undefined,
    ];
    for (const other of others) {
      assert.equal(isAbort(other), false, String(other));
    }
  });
});

describe("readJson", () => {
  test("gives the value a good answer holds", async () => {
    const pool = { staked: "1500000000", flags: [true, null] };
    const response = new Response(JSON.stringify(pool), { status: 200 });
    assert.deepEqual(await readJson(response), pool);
    assert.equal(await readJson(new Response("null", { status: 200 })), null);
    assert.equal(await readJson(new Response("7", { status: 201 })), 7);
  });

  test("gives the server's own sentence, and the status, when the server refuses", async () => {
    for (const status of [400, 403, 404, 409, 500, 503]) {
      const sentence = `Refused with ${status}, in the server's words.`;
      const response = new Response(JSON.stringify({ error: sentence }), {
        status,
      });
      const error = await apiErrorOf(readJson(response));
      assert.equal(error.message, sentence);
      assert.equal(error.status, status);
    }
  });

  test("says the status when a refusal holds no sentence", async () => {
    for (const body of [{}, { error: 5 }, { error: null }, null, [1], "no"]) {
      const response = new Response(JSON.stringify(body), { status: 502 });
      const error = await apiErrorOf(readJson(response));
      assert.equal(error.message, "The app answered with status 502.");
      assert.equal(error.status, 502);
    }
  });

  test("says that the answer could not be read when it is not JSON, with its status", async () => {
    const cases: ReadonlyArray<readonly [number, string]> = [
      [200, "<!doctype html><title>Not the app</title>"],
      [200, ""],
      [200, '{"staked": '],
      [502, "Bad Gateway"],
      [404, ""],
    ];
    for (const [status, text] of cases) {
      const error = await apiErrorOf(readJson(new Response(text, { status })));
      assert.equal(UNREADABLE.exec(error.message)?.[1], String(status));
      assert.equal(error.status, status);
    }
  });

  test("says that the answer could not be read when it breaks off on the way", async () => {
    const broken = new ReadableStream<Uint8Array>({
      start: (controller) => {
        controller.error(new TypeError("terminated"));
      },
    });
    const error = await apiErrorOf(readJson(new Response(broken)));
    assert.match(error.message, UNREADABLE);
    assert.equal(error.status, 200);
  });

  test("hands on the abort when the page ends the call while the answer is read", async () => {
    const abort = new DOMException("The read was ended.", "AbortError");
    const ended = new ReadableStream<Uint8Array>({
      start: (controller) => {
        controller.error(abort);
      },
    });
    assert.equal(await failureOf(readJson(new Response(ended))), abort);
  });
});

describe("getJson", () => {
  test("asks the path, with nothing more, and gives the answer's value", async () => {
    const answer = { network: "Test Network" };
    await served(answering(200, answer), async (sent) => {
      assert.deepEqual(await getJson("/api/info"), answer);
      assert.deepEqual(sent, [{ path: "/api/info", init: {} }]);
    });
  });

  test("hands the signal on, so that a newer read can end this one", async () => {
    const controller = new AbortController();
    await served(answering(200, {}), async (sent) => {
      await getJson("/api/pool", controller.signal);
      assert.equal(sent[0]?.init.signal, controller.signal);
      assert.deepEqual(Object.keys(sent[0]?.init ?? {}), ["signal"]);
    });
  });

  test("never carries the header of a change", async () => {
    await served(answering(200, {}), async (sent) => {
      await getJson("/api/pool");
      const headers = new Headers(sent[0]?.init.headers);
      assert.equal(headers.has("x-gofurs"), false);
      assert.equal(sent[0]?.init.method, undefined);
    });
  });

  test("gives the server's sentence and status when the server refuses", async () => {
    const refusal = { error: "That wallet address is not a Solana address." };
    await served(answering(400, refusal), async () => {
      const error = await apiErrorOf(getJson("/api/wallet/x"));
      assert.equal(error.message, refusal.error);
      assert.equal(error.status, 400);
    });
  });

  test("says that the app is not answering when it cannot be reached, with status 0", async () => {
    await served(unreachable(), async () => {
      const error = await apiErrorOf(getJson("/api/pool"));
      assert.equal(
        error.message,
        "The app on this computer is not answering. Check that it is still running in its terminal window, then try again.",
      );
      assert.equal(error.message, NOT_ANSWERING);
      assert.equal(error.status, 0);
    });
  });

  test("says that the answer could not be read when another program answers in the app's place", async () => {
    await served(saying(200, "<html>Welcome</html>"), async () => {
      const error = await apiErrorOf(getJson("/api/pool"));
      assert.equal(UNREADABLE.exec(error.message)?.[1], "200");
    });
  });

  test("hands on the abort, and no failure, when the page ends the read", async () => {
    const controller = new AbortController();
    await served(silent(), async () => {
      const reading = getJson("/api/pool", controller.signal);
      controller.abort();
      const error = await failureOf(reading);
      assert.equal(isAbort(error), true);
      assert.ok(!(error instanceof ApiError));
    });
  });
});

describe("postJson", () => {
  test("sends the value as JSON, by POST, with the header the server demands of a change", async () => {
    const body = { wallet: "made-up-wallet", amount: "1500250000", days: 90 };
    await served(answering(200, { id: "tx-1" }), async (sent) => {
      assert.deepEqual(await postJson("/api/stake", body), { id: "tx-1" });
      assert.equal(sent.length, 1);
      assert.equal(sent[0]?.path, "/api/stake");
      assert.equal(sent[0]?.init.method, "POST");
      assert.equal(sent[0]?.init.body, JSON.stringify(body));
      const headers = new Headers(sent[0]?.init.headers);
      assert.equal(headers.get("x-gofurs"), "1");
      assert.equal(headers.get("content-type"), "application/json");
    });
  });

  test("carries the header on every change, whatever is sent", async () => {
    await served(answering(200, {}), async (sent) => {
      await postJson("/api/cancel", null);
      await postJson("/api/cancel", {});
      await postJson("/api/cancel", [], new AbortController().signal);
      assert.equal(sent.length, 3);
      for (const { init } of sent) {
        assert.equal(new Headers(init.headers).get("x-gofurs"), "1");
        assert.equal(init.method, "POST");
      }
    });
  });

  test("hands the signal on when it has one, and none when it has not", async () => {
    const controller = new AbortController();
    await served(answering(200, {}), async (sent) => {
      await postJson("/api/preview", {}, controller.signal);
      await postJson("/api/preview", {});
      assert.equal(sent[0]?.init.signal, controller.signal);
      assert.equal("signal" in (sent[1]?.init ?? {}), false);
    });
  });

  test("gives the server's sentence and status when the server refuses the change", async () => {
    const refusal = { error: "This wallet holds less than that." };
    await served(answering(409, refusal), async () => {
      const error = await apiErrorOf(postJson("/api/stake", {}));
      assert.equal(error.message, refusal.error);
      assert.equal(error.status, 409);
    });
  });

  test("says that the app is not answering when it cannot be reached, with status 0", async () => {
    await served(unreachable(), async () => {
      const error = await apiErrorOf(postJson("/api/stake", {}));
      assert.equal(error.message, NOT_ANSWERING);
      assert.equal(error.status, 0);
    });
  });

  test("hands on the abort, and no failure, when the page ends the call", async () => {
    const controller = new AbortController();
    await served(silent(), async () => {
      const sending = postJson("/api/preview", {}, controller.signal);
      controller.abort();
      const error = await failureOf(sending);
      assert.equal(isAbort(error), true);
    });
  });
});
