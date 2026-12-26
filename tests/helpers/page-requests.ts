/**
 * Test helper: a stand-in for the app's server, for the tests of page
 * code that asks it something through `lib/ui/api.ts`.
 *
 * No request leaves the process. A stand-in takes the place of
 * `fetch` for the length of one piece of work, notes each request the
 * page sends, and answers with a response of the test's own: at once,
 * never, or when the test says so.
 *
 * A test file that uses {@link pageServed} restores the mocks after
 * each test as well (`mock.restoreAll()` of `node:test`), should a
 * test end on the way.
 *
 * @module
 */
import assert from "node:assert/strict";
import { mock } from "node:test";

/** One request the page sent. */
export interface PageRequest {
  /** Its method and the path it went to, such as `GET /api/app`. */
  readonly line: string;
  /** The JSON it carried, as parsed; `undefined` when it carried none. */
  readonly body: unknown;
  /** Its headers. */
  readonly headers: Headers;
  /** The signal that ends it; `null` when it has none. */
  readonly signal: AbortSignal | null;
  /** What `fetch` was told of it, as it was told. */
  readonly init: RequestInit;
}

/** What stands in for the server: it answers a request, or fails. */
export type PageServer = (request: PageRequest) => Promise<Response>;

/** A server that answers when the test says so. */
export interface HeldServer {
  /** The server. */
  readonly server: PageServer;
  /** Answers the request that has waited longest, with JSON. */
  readonly answer: (body: unknown, status?: number) => void;
  /** How many requests wait for an answer. */
  readonly waiting: () => number;
}

/**
 * Reads the JSON a request carries.
 *
 * @param body - The request's body, as `fetch` was given it.
 * @returns The value; `undefined` when the request carries no text.
 */
function jsonOf(body: RequestInit["body"]): unknown {
  if (typeof body !== "string") {
    return undefined;
  }
  const value: unknown = JSON.parse(body);
  return value;
}

/**
 * Runs work while a stand-in answers the page's requests.
 *
 * @param server - Answers each request.
 * @param work - The work that sends requests; it is handed the list
 *   of the requests sent so far.
 * @returns What the work returned.
 */
export async function pageServed<T>(
  server: PageServer,
  work: (sent: ReadonlyArray<PageRequest>) => Promise<T>,
): Promise<T> {
  const sent: Array<PageRequest> = [];
  const stand: typeof fetch = (input, init = {}) => {
    const request: PageRequest = {
      line: `${init.method ?? "GET"} ${String(input)}`,
      body: jsonOf(init.body),
      headers: new Headers(init.headers),
      signal: init.signal ?? null,
      init,
    };
    sent.push(request);
    return server(request);
  };
  /*-
   *  TEST-ONLY global swap: the page's `lib/ui/api.ts` calls the
   *  browser's `fetch` itself, as page code does, and takes none from
   *  its caller, so there is no seam for it. Restored pristine in the
   *  `finally` below, immediately after the work that needed it.
   */
  const swapped = mock.method(globalThis, "fetch", stand);
  try {
    return await work(sent);
  } finally {
    swapped.mock.restore();
  }
}

/**
 * Makes an answer that holds JSON.
 *
 * @param body - The value the answer holds.
 * @param status - The answer's status.
 * @returns The answer.
 */
export function pageAnswer(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

/**
 * Makes a server that answers every request with the same JSON.
 *
 * @param body - The value each answer holds.
 * @param status - Each answer's status.
 * @returns The server.
 */
export function pageAnswering(body: unknown, status = 200): PageServer {
  return () => Promise.resolve(pageAnswer(body, status));
}

/**
 * Makes a server that cannot be reached.
 *
 * @returns The server: every request to it fails as `fetch` fails.
 */
export function pageUnreachable(): PageServer {
  return () => Promise.reject(new TypeError("fetch failed"));
}

/**
 * Makes a server that never answers, and ends a request when the page
 * ends it.
 *
 * @returns The server.
 */
export function pageSilent(): PageServer {
  return ({ signal }) =>
    new Promise<Response>((_resolve, reject) => {
      if (signal?.aborted === true) {
        reject(signal.reason);
      }
      signal?.addEventListener("abort", () => {
        reject(signal.reason);
      });
    });
}

/**
 * Makes a server whose every answer waits for the test.
 *
 * @returns The server, and the test's way to answer it.
 */
export function pageHeld(): HeldServer {
  const waiting: Array<(response: Response) => void> = [];
  return {
    server: () =>
      new Promise<Response>((resolve) => {
        waiting.push(resolve);
      }),
    answer: (body, status = 200) => {
      const resolve = waiting.shift();
      assert.ok(resolve, "no request waits for an answer");
      resolve(pageAnswer(body, status));
    },
    waiting: () => waiting.length,
  };
}
