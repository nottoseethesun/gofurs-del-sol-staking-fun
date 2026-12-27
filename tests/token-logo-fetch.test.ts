/**
 * Tests of the fetch of the coin's logo
 * (`lib/token-logo/fetch-logo.ts`): the configured address is asked
 * for a PNG under a time limit, reading stops at the size limit, and
 * only a PNG image of a sensible size is accepted. Whatever goes
 * wrong, the failure is a `LogoError` that says why and gives no
 * bytes. That is the one failure the build goes on after, with no logo
 * saved.
 *
 * No request leaves this machine: each test passes a fetcher of its
 * own, which answers in code. Each image is a PNG header built in code
 * (`tests/helpers/server-png.ts`).
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  LogoError,
  fetchLogo,
  type Fetcher,
  type LogoFetch,
} from "../lib/token-logo/fetch-logo.ts";
import { PNG_HEADER_BYTES, pngBytes } from "./helpers/server-png.ts";

/** How the tests' logo is fetched, within limits of the tests' own. */
const SETTINGS: LogoFetch = {
  url: "https://logo.example/coin.png",
  timeoutMs: 7_000,
  maxBytes: 100,
  maxPixels: 64,
};

/** Each answer that is no logo: what it is, the answer, what is said. */
const BAD_ANSWERS: ReadonlyArray<readonly [string, () => Response, string]> = [
  [
    "a page that is not found",
    () => new Response("Not Found", { status: 404 }),
    "the address answered with status 404",
  ],
  [
    "a server's own fault",
    () => new Response("", { status: 503 }),
    "the address answered with status 503",
  ],
  [
    "an answer with no content",
    () => new Response(null),
    "the answer has no content",
  ],
  ["an empty file", () => new Response(""), "the answer has no content"],
  [
    "an SVG image",
    () => new Response('<svg xmlns="http://www.w3.org/2000/svg"/>'),
    "it is not a PNG image",
  ],
  [
    "a web page",
    () => new Response("<!doctype html><title>Sign in</title>"),
    "it is not a PNG image",
  ],
  [
    "a PNG cut short",
    () => new Response(pngBytes(48, 32).subarray(0, 20)),
    "it is not a PNG image",
  ],
  [
    "an image with no size",
    () => new Response(pngBytes(0, 64)),
    "its header gives it no size",
  ],
  [
    "an image too wide",
    () => new Response(pngBytes(65, 64)),
    "it is 65 by 64 pixels, and the most allowed is 64 each way",
  ],
  [
    "an image too tall",
    () => new Response(pngBytes(64, 65)),
    "it is 64 by 65 pixels, and the most allowed is 64 each way",
  ],
  [
    "a file one byte over the size limit",
    () => new Response(pngBytes(48, 32, 101 - PNG_HEADER_BYTES)),
    "it is larger than 100 bytes",
  ],
];

/** What a streamed answer's source saw of its reader. */
interface Seen {
  /** How many pieces the reader has taken. */
  sent: number;
  /** Whether the reader said to send no more. */
  canceled: boolean;
}

/**
 * Makes a body that never ends: one piece after another, for as long
 * as its reader asks.
 *
 * @param seen - Where the body notes what its reader did.
 * @returns The body.
 */
function endless(seen: Seen): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      seen.sent += 1;
      controller.enqueue(new Uint8Array(40));
    },
    cancel() {
      seen.canceled = true;
    },
  });
}

/**
 * Fetches the logo, and gives back why the fetch failed.
 *
 * @param fetcher - Answers the request, in code.
 * @param settings - How the logo is fetched; the tests' own when
 *   omitted.
 * @returns The failure's words.
 */
async function failureOf(
  fetcher: Fetcher,
  settings: LogoFetch = SETTINGS,
): Promise<string> {
  try {
    await fetchLogo(settings, fetcher);
  } catch (error) {
    assert.ok(error instanceof LogoError, String(error));
    assert.equal(error.name, "LogoError");
    return error.message;
  }
  return assert.fail("the answer was taken for a logo");
}

describe("a logo that is fetched", () => {
  test("is asked for at the configured address, as a PNG, under a time limit", async () => {
    const asked: Array<readonly [string, Parameters<Fetcher>[1]]> = [];
    const logo = pngBytes(48, 32);
    const bytes = await fetchLogo(SETTINGS, async (url, init) => {
      asked.push([url, init]);
      return new Response(logo);
    });
    assert.deepEqual(bytes, logo);
    assert.equal(asked.length, 1);
    const [url, init] = asked[0] ?? [];
    assert.equal(url, "https://logo.example/coin.png");
    assert.deepEqual(init?.headers, { accept: "image/png" });
    assert.ok(init?.signal instanceof AbortSignal);
    assert.equal(init.signal.aborted, false);
  });

  test("is asked for with nothing of this computer or its user: one header, and no more", async () => {
    const sent: Array<string> = [];
    await fetchLogo(SETTINGS, async (_url, init) => {
      sent.push(...Object.keys(init), ...Object.keys(init.headers));
      return new Response(pngBytes(48, 32));
    });
    assert.deepEqual(sent.sort(), ["accept", "headers", "signal"]);
  });

  test("is put together from the pieces it arrives in", async () => {
    const logo = pngBytes(48, 32, 20);
    const pieces = [
      logo.subarray(0, 5),
      logo.subarray(5, 30),
      logo.subarray(30),
    ];
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const piece of pieces) {
          controller.enqueue(piece);
        }
        controller.close();
      },
    });
    assert.deepEqual(
      await fetchLogo(SETTINGS, async () => new Response(body)),
      logo,
    );
  });

  test("may be exactly as large as the limits allow", async () => {
    const atMost = pngBytes(64, 64, 100 - PNG_HEADER_BYTES);
    assert.equal(atMost.length, 100);
    const bytes = await fetchLogo(SETTINGS, async () => new Response(atMost));
    assert.deepEqual(bytes, atMost);
  });

  test("is judged by its bytes, never by what the answer calls it", async () => {
    const mislabeled = await fetchLogo(
      SETTINGS,
      async () =>
        new Response(pngBytes(48, 32), {
          headers: { "content-type": "text/html" },
        }),
    );
    assert.deepEqual(mislabeled, pngBytes(48, 32));
    const posing = await failureOf(
      async () =>
        new Response('<svg xmlns="http://www.w3.org/2000/svg"/>', {
          headers: { "content-type": "image/png" },
        }),
    );
    assert.equal(posing, "it is not a PNG image");
  });
});

describe("a logo that cannot be fetched", () => {
  test("fails as a LogoError that says why, whatever the answer was", async () => {
    for (const [what, answer, said] of BAD_ANSWERS) {
      assert.equal(await failureOf(async () => answer()), said, what);
    }
  });

  test("an answer with an error status has none of its body read", async () => {
    const seen: Seen = { sent: 0, canceled: false };
    const failure = await failureOf(
      async () => new Response(endless(seen), { status: 500 }),
    );
    assert.equal(failure, "the address answered with status 500");
    assert.equal(seen.canceled, true);
  });

  test("a file over the size limit is given up on at the limit, not read to its end", async () => {
    const seen: Seen = { sent: 0, canceled: false };
    const failure = await failureOf(async () => new Response(endless(seen)));
    assert.equal(failure, "it is larger than 100 bytes");
    assert.equal(seen.canceled, true);
    assert.ok(seen.sent < 10, `${seen.sent} pieces were taken`);
  });

  test("an address that cannot be reached is said to be so, with the reason", async () => {
    assert.equal(
      await failureOf(async () => {
        throw new TypeError("fetch failed");
      }),
      "the address could not be reached (fetch failed)",
    );
    assert.equal(
      await failureOf(() => Promise.reject("the network is down")),
      "the address could not be reached (the network is down)",
    );
  });

  test("a connection that breaks in the middle of the file is said to be unreachable", async () => {
    const breaking = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(pngBytes(48, 32).subarray(0, 10));
      },
      pull(controller) {
        controller.error(new Error("socket hang up"));
      },
    });
    assert.equal(
      await failureOf(async () => new Response(breaking)),
      "the address could not be reached (socket hang up)",
    );
  });

  test("an address that does not answer in time is said to be so, with the time it was given", async () => {
    const timedOut = new DOMException(
      "The operation timed out",
      "TimeoutError",
    );
    assert.equal(
      await failureOf(() => Promise.reject(timedOut)),
      "the address did not answer within 7 seconds",
    );
  });

  test("the request is given up on by itself once its time is up", async () => {
    const waiting: Fetcher = (_url, { signal }) =>
      new Promise((_resolve, reject) => {
        /*- An open connection keeps a program running. This timer
            stands for one, until the request is given up on. */
        const open = setTimeout(() => {}, 5_000);
        signal.addEventListener("abort", () => {
          clearTimeout(open);
          reject(signal.reason);
        });
      });
    assert.equal(
      await failureOf(waiting, { ...SETTINGS, timeoutMs: 5 }),
      "the address did not answer within 0.005 seconds",
    );
  });
});
