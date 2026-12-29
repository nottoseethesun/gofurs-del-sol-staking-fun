/**
 * Tests of the page's calls to its server (`lib/ui/api.ts`).
 *
 * Every request that changes anything carries the `x-gofurs` header,
 * which the server demands. Every way a call can fail ends as an
 * `ApiError` whose message is a sentence for the person at the page:
 * the server's own sentence when it sent one, and a plain one when
 * the app could not be reached or its answer could not be read. A
 * tab and a server of different versions have a sentence of their own. A
 * call the page ended itself is not a failure, and is handed on as
 * the abort it is. Each call is one small step in the page's log, with
 * no word of what a person may have typed.
 *
 * No request leaves this process. A stand-in takes the place of
 * `fetch` for the length of one call, and answers with a response of
 * the test's own.
 *
 * @module
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, mock, test } from "node:test";
import { UNKNOWN_ADDRESS } from "../lib/http/unknown-address.ts";
import {
  ApiError,
  NOT_ANSWERING,
  OTHER_VERSION,
  getBytes,
  getJson,
  isAbort,
  logFailed,
  postJson,
  readJson,
} from "../lib/ui/api.ts";
import { pageLogged, type PageLine } from "./helpers/page-log.ts";
import {
  pageAnswering,
  pageServed,
  pageSilent,
  pageUnreachable,
  type PageServer,
} from "./helpers/page-requests.ts";

/** What the page says when an answer cannot be read. */
const UNREADABLE =
  /^The app's server sent an answer that could not be read \(status (\d+)\)\. Reload this tab and try again\.$/;

/**
 * Makes a server that answers every request with a text as it is.
 *
 * @param status - The answer's status.
 * @param text - The answer's body.
 * @returns The server.
 */
function saying(status: number, text: string): PageServer {
  return () => Promise.resolve(new Response(text, { status }));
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

/** What the page logged in the test under way. */
let lines: ReadonlyArray<PageLine> = [];

beforeEach(() => {
  lines = pageLogged();
});

afterEach(() => {
  mock.restoreAll();
});

/**
 * Lists what the page logged, without how long each call took.
 *
 * @returns Each line's level and text.
 */
function logged(): Array<readonly [string, string]> {
  return lines.map(({ level, line }) => [
    level,
    line.replace(/, \d+ ms: /, ", <ms>: "),
  ]);
}

describe("ApiError", () => {
  test("is an error with a message for the person and the answer's status", () => {
    const error = new ApiError("The pool takes no new stakes now.", 409);
    assert.ok(error instanceof Error);
    assert.equal(error.name, "ApiError");
    assert.equal(error.message, "The pool takes no new stakes now.");
    assert.equal(error.status, 409);
    assert.equal(error.cause, undefined);
  });

  test("has the error behind it as its cause, where there is one", () => {
    const cause = new TypeError("fetch failed");
    assert.equal(new ApiError(NOT_ANSWERING, 0, { cause }).cause, cause);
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
      [500, "Internal Server Error"],
      [404, ""],
    ];
    for (const [status, text] of cases) {
      const error = await apiErrorOf(readJson(new Response(text, { status })));
      assert.equal(UNREADABLE.exec(error.message)?.[1], String(status));
      assert.equal(error.status, status);
    }
  });

  test("says that the app is not answering when a web server in front of it says so in its own words", async () => {
    for (const [status, text] of [
      [502, ""],
      [503, "Service Unavailable"],
      [504, "<html><title>504 Gateway Time-out</title></html>"],
    ] as const) {
      const error = await apiErrorOf(readJson(new Response(text, { status })));
      assert.equal(error.message, NOT_ANSWERING, String(status));
      assert.equal(error.status, 0);
      assert.ok(error.cause instanceof SyntaxError);
    }
  });

  test("says that the tab and the server are of different versions when the server does not know the address", async () => {
    const refusal = new Response(JSON.stringify({ error: UNKNOWN_ADDRESS }), {
      status: 404,
    });
    const error = await apiErrorOf(readJson(refusal));
    assert.equal(
      error.message,
      "This tab and the app's server are of different versions. If you run the app on this computer, stop it and start it again. Then reload this tab.",
    );
    assert.equal(error.message, OTHER_VERSION);
    assert.equal(error.status, 404);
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
    assert.ok(error.cause instanceof TypeError);
    assert.equal(error.cause.message, "terminated");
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
    await pageServed(pageAnswering(answer), async (sent) => {
      assert.deepEqual(await getJson("/api/info"), answer);
      assert.deepEqual(
        sent.map(({ line, init }) => ({ line, init })),
        [{ line: "GET /api/info", init: {} }],
      );
    });
  });

  test("hands the signal on, so that a newer read can end this one", async () => {
    const controller = new AbortController();
    await pageServed(pageAnswering({}), async (sent) => {
      await getJson("/api/pool", controller.signal);
      assert.equal(sent[0]?.init.signal, controller.signal);
      assert.deepEqual(Object.keys(sent[0]?.init ?? {}), ["signal"]);
    });
  });

  test("never carries the header of a change", async () => {
    await pageServed(pageAnswering({}), async (sent) => {
      await getJson("/api/pool");
      const headers = new Headers(sent[0]?.init.headers);
      assert.equal(headers.has("x-gofurs"), false);
      assert.equal(sent[0]?.init.method, undefined);
    });
  });

  test("gives the server's sentence and status when the server refuses", async () => {
    const refusal = { error: "That wallet address is not a Solana address." };
    await pageServed(pageAnswering(refusal, 400), async () => {
      const error = await apiErrorOf(getJson("/api/wallet/x"));
      assert.equal(error.message, refusal.error);
      assert.equal(error.status, 400);
    });
  });

  test("says that the app is not answering when it cannot be reached, with status 0", async () => {
    await pageServed(pageUnreachable(), async () => {
      const error = await apiErrorOf(getJson("/api/pool"));
      assert.equal(
        error.message,
        "The app's server is not answering. If you run it on this computer, check that the terminal window it runs in is still open, and start the app again if it is not. Then try again.",
      );
      assert.equal(error.message, NOT_ANSWERING);
      assert.equal(error.status, 0);
      assert.ok(error.cause instanceof TypeError);
      assert.equal(error.cause.message, "fetch failed");
    });
  });

  test("says that the answer could not be read when another program answers in the app's place", async () => {
    await pageServed(saying(200, "<html>Welcome</html>"), async () => {
      const error = await apiErrorOf(getJson("/api/pool"));
      assert.equal(UNREADABLE.exec(error.message)?.[1], "200");
    });
  });

  test("hands on the abort, and no failure, when the page ends the read", async () => {
    const controller = new AbortController();
    await pageServed(pageSilent(), async () => {
      const reading = getJson("/api/pool", controller.signal);
      controller.abort();
      const error = await failureOf(reading);
      assert.equal(isAbort(error), true);
      assert.ok(!(error instanceof ApiError));
    });
  });
});

describe("getBytes", () => {
  test("asks the path, with nothing more, and gives the file's bytes", async () => {
    const file = Uint8Array.of(0x89, 0x50, 0, 255, 10);
    const server: PageServer = () => Promise.resolve(new Response(file));
    await pageServed(server, async (sent) => {
      assert.deepEqual(await getBytes("/token-logo.png"), file);
      assert.deepEqual(
        sent.map(({ line, init }) => ({ line, init })),
        [{ line: "GET /token-logo.png", init: {} }],
      );
    });
    assert.deepEqual(logged(), [
      ["debug", "[api] GET /token-logo.png, <ms>: 200"],
    ]);
  });

  test("says that the tab and the server are of different versions when the server has no such file", async () => {
    const refusal = { error: UNKNOWN_ADDRESS };
    await pageServed(pageAnswering(refusal, 404), async () => {
      const error = await apiErrorOf(getBytes("/token-logo.png"));
      assert.equal(error.message, OTHER_VERSION);
      assert.equal(error.status, 404);
    });
  });

  test("says that the app is not answering when it cannot be reached", async () => {
    await pageServed(pageUnreachable(), async () => {
      const error = await apiErrorOf(getBytes("/token-logo.png"));
      assert.equal(error.message, NOT_ANSWERING);
      assert.equal(error.status, 0);
    });
  });

  test("says that the answer could not be read when the file breaks off on the way", async () => {
    const broken = new ReadableStream<Uint8Array>({
      start: (controller) => {
        controller.enqueue(Uint8Array.of(0x89, 0x50));
        controller.error(new TypeError("terminated"));
      },
    });
    const server: PageServer = () => Promise.resolve(new Response(broken));
    await pageServed(server, async () => {
      const error = await apiErrorOf(getBytes("/token-logo.png"));
      assert.equal(UNREADABLE.exec(error.message)?.[1], "200");
    });
  });
});

describe("a call, in the page's log", () => {
  test("is one small step: its method, its path, how long it took, and the status", async () => {
    await pageServed(pageAnswering({}), async () => {
      await getJson("/api/app");
      await postJson("/api/kept", { pool: null });
    });
    assert.deepEqual(logged(), [
      ["debug", "[api] GET /api/app, <ms>: 200"],
      ["debug", "[api] POST /api/kept, <ms>: 200"],
    ]);
  });

  test("is logged without its query, which a person may have typed", async () => {
    await pageServed(pageAnswering({}), async () => {
      await getJson("/api/stats?wallet=a%20seed%20phrase&fresh=1");
    });
    assert.deepEqual(logged(), [["debug", "[api] GET /api/stats, <ms>: 200"]]);
  });

  test("never holds what was sent", async () => {
    await pageServed(pageAnswering({ error: "Refused." }, 400), async () => {
      await failureOf(postJson("/api/history-providers/key", { key: "typed" }));
    });
    assert.deepEqual(logged(), [
      ["debug", "[api] POST /api/history-providers/key, <ms>: 400, Refused."],
    ]);
  });

  test("says why, when the app did not answer", async () => {
    await pageServed(pageUnreachable(), async () => {
      await failureOf(getJson("/api/app"));
    });
    assert.deepEqual(logged(), [
      [
        "debug",
        `[api] GET /api/app, <ms>: ${NOT_ANSWERING.slice(0, -1)}: fetch failed`,
      ],
    ]);
  });

  test("says so, when the page ended it", async () => {
    const controller = new AbortController();
    await pageServed(pageSilent(), async () => {
      const reading = getJson("/api/overview", controller.signal);
      controller.abort();
      await failureOf(reading);
    });
    assert.deepEqual(logged(), [
      ["debug", "[api] GET /api/overview, <ms>: the page ended it"],
    ]);
  });
});

describe("logFailed", () => {
  test("warns of the app's refusal, and of its silence, with no stack", () => {
    logFailed("[tx] not prepared", new ApiError("Nothing to claim.", 409));
    logFailed(
      "[tx] not prepared",
      new ApiError("No answer.", 0, { cause: new TypeError("fetch failed") }),
    );
    assert.deepEqual(logged(), [
      ["warn", "[tx] WARN not prepared: Nothing to claim."],
      ["warn", "[tx] WARN not prepared: No answer: fetch failed"],
    ]);
  });

  test("logs anything else as an error, with its stack: a fault of the page's", () => {
    logFailed("[stats] not drawn", new TypeError("no such field"));
    const [first, second] = (lines[0]?.line ?? "").split("\n");
    assert.equal(lines[0]?.level, "error");
    assert.equal(first, "[stats] ERROR not drawn: no such field");
    assert.equal(second, "    TypeError: no such field");
  });
});

describe("postJson", () => {
  test("sends the value as JSON, by POST, with the header the server demands of a change", async () => {
    const body = { wallet: "made-up-wallet", amount: "1500250000", days: 90 };
    await pageServed(pageAnswering({ id: "tx-1" }), async (sent) => {
      assert.deepEqual(await postJson("/api/stake", body), { id: "tx-1" });
      assert.equal(sent.length, 1);
      assert.equal(sent[0]?.line, "POST /api/stake");
      assert.equal(sent[0]?.init.method, "POST");
      assert.equal(sent[0]?.init.body, JSON.stringify(body));
      const headers = new Headers(sent[0]?.init.headers);
      assert.equal(headers.get("x-gofurs"), "1");
      assert.equal(headers.get("content-type"), "application/json");
    });
  });

  test("carries the header on every change, whatever is sent", async () => {
    await pageServed(pageAnswering({}), async (sent) => {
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
    await pageServed(pageAnswering({}), async (sent) => {
      await postJson("/api/preview", {}, controller.signal);
      await postJson("/api/preview", {});
      assert.equal(sent[0]?.init.signal, controller.signal);
      assert.equal("signal" in (sent[1]?.init ?? {}), false);
    });
  });

  test("gives the server's sentence and status when the server refuses the change", async () => {
    const refusal = { error: "This wallet holds less than that." };
    await pageServed(pageAnswering(refusal, 409), async () => {
      const error = await apiErrorOf(postJson("/api/stake", {}));
      assert.equal(error.message, refusal.error);
      assert.equal(error.status, 409);
    });
  });

  test("says that the app is not answering when it cannot be reached, with status 0", async () => {
    await pageServed(pageUnreachable(), async () => {
      const error = await apiErrorOf(postJson("/api/stake", {}));
      assert.equal(error.message, NOT_ANSWERING);
      assert.equal(error.status, 0);
    });
  });

  test("hands on the abort, and no failure, when the page ends the call", async () => {
    const controller = new AbortController();
    await pageServed(pageSilent(), async () => {
      const sending = postJson("/api/preview", {}, controller.signal);
      controller.abort();
      const error = await failureOf(sending);
      assert.equal(isAbort(error), true);
    });
  });
});
