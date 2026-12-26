/**
 * Tests of who may send a request to the app's server
 * (`lib/http/guard.ts`): a request must name the server in `Host`,
 * only GET and POST are answered, and a change must come from the
 * app's own page, with its `Origin` and the `X-Gofurs` header.
 *
 * The guard is called directly, with requests built in code.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { ServerSettings } from "../lib/config/settings.ts";
import {
  ACTION_HEADER,
  ALLOWED_METHODS,
  checkSender,
} from "../lib/http/guard.ts";
import { HttpError } from "../lib/http/respond.ts";
import { HOST, LISTEN, ORIGIN } from "./helpers/http-requests.ts";

/** What the guard says to a request that names another server. */
const NOT_THIS_MACHINE = "This server answers only on this machine.";

/** What the guard says to a method it does not answer. */
const NOT_THAT_METHOD = "This server does not answer that method.";

/** What the guard says to a change that is not the page's own. */
const NOT_THIS_PAGE = "That request did not come from this page.";

/** The headers of a change from the app's own page. */
const FROM_PAGE = { host: HOST, origin: ORIGIN, "x-gofurs": "1" } as const;

/**
 * Asks the guard about a request.
 *
 * @param method - The request's method.
 * @param headers - The request's headers, all of them.
 * @param listen - Where the server listens; the tests' address when
 *   omitted.
 * @returns The guard's refusal; `null` when it lets the request through.
 */
function refusal(
  method: string,
  headers: Readonly<Record<string, string>>,
  listen: ServerSettings = LISTEN,
): HttpError | null {
  const request = new Request(`${ORIGIN}/api/stake`, { method, headers });
  try {
    checkSender(request, listen);
    return null;
  } catch (error) {
    assert.ok(error instanceof HttpError, String(error));
    return error;
  }
}

describe("a request's Host", () => {
  test("a read needs nothing but the server's own Host", () => {
    assert.equal(refusal("GET", { host: "127.0.0.1:5151" }), null);
    assert.equal(refusal("GET", { host: "localhost:5151" }), null);
  });

  test("a Host that is not the server's own is refused as misdirected, in words", () => {
    const foreign = [
      "evil.example",
      "evil.example:5151",
      "127.0.0.1.evil.example:5151",
      "127.0.0.1",
      "127.0.0.1:4747",
      "localhost",
      "0.0.0.0:5151",
    ];
    for (const host of foreign) {
      const refused = refusal("GET", { host });
      assert.equal(refused?.status, 421, host);
      assert.equal(refused?.message, NOT_THIS_MACHINE, host);
    }
  });

  test("a request that names no Host is refused", () => {
    assert.equal(refusal("GET", {})?.status, 421);
  });

  test("the name the server is set to listen on is its Host as well", () => {
    const listen = { host: "localhost", port: 6262 };
    assert.equal(refusal("GET", { host: "localhost:6262" }, listen), null);
    assert.equal(refusal("GET", { host: "127.0.0.1:6262" }, listen), null);
    assert.equal(
      refusal("GET", { host: "localhost:5151" }, listen)?.status,
      421,
      "another port is another server",
    );
  });
});

describe("a server set to listen on ::1", () => {
  const listen = { host: "::1", port: 5151 };

  test("takes the Host a browser sends for that address, in brackets", () => {
    assert.equal(refusal("GET", { host: "[::1]:5151" }, listen), null);
  });

  test("takes a change from its own page at that address", () => {
    const fromPage = {
      host: "[::1]:5151",
      origin: "http://[::1]:5151",
      "x-gofurs": "1",
    };
    assert.equal(refusal("POST", fromPage, listen), null);
  });
});

describe("a request's method", () => {
  test("the server answers GET and POST alone", () => {
    assert.deepEqual(ALLOWED_METHODS, ["GET", "POST"]);
  });

  test("any other method is refused with 405, which names the two", () => {
    for (const method of ["PUT", "DELETE", "PATCH", "OPTIONS", "HEAD"]) {
      const refused = refusal(method, FROM_PAGE);
      assert.equal(refused?.status, 405, method);
      assert.equal(refused?.message, NOT_THAT_METHOD, method);
      assert.deepEqual(refused?.headers, { allow: "GET, POST" }, method);
    }
  });

  test("a foreign Host is refused first, whatever the method", () => {
    assert.equal(refusal("PUT", { host: "evil.example" })?.status, 421);
    assert.equal(
      refusal("POST", { ...FROM_PAGE, host: "evil.example" })?.status,
      421,
    );
  });
});

describe("a change", () => {
  test("the action header is X-Gofurs", () => {
    assert.equal(ACTION_HEADER, "x-gofurs");
  });

  test("one from the app's own page is let through", () => {
    assert.equal(refusal("POST", FROM_PAGE), null);
    const byName = {
      host: "localhost:5151",
      origin: "http://localhost:5151",
      "x-gofurs": "1",
    };
    assert.equal(refusal("POST", byName), null);
  });

  test("one with no Origin, or with another page's, is refused with 403", () => {
    const origins = [
      "null",
      "http://evil.example",
      "http://evil.example:5151",
      "https://127.0.0.1:5151",
      "http://127.0.0.1:4747",
      "http://127.0.0.1",
      "http://127.0.0.1:5151/",
      "http://127.0.0.1:5151.evil.example",
    ];
    for (const origin of origins) {
      const refused = refusal("POST", { ...FROM_PAGE, origin });
      assert.equal(refused?.status, 403, origin);
      assert.equal(refused?.message, NOT_THIS_PAGE, origin);
    }
    const unnamed = refusal("POST", { host: HOST, "x-gofurs": "1" });
    assert.equal(unnamed?.status, 403);
    assert.equal(unnamed?.message, NOT_THIS_PAGE);
  });

  test("one without the action header set to 1 is refused with 403", () => {
    const missing = refusal("POST", { host: HOST, origin: ORIGIN });
    assert.equal(missing?.status, 403);
    assert.equal(missing?.message, NOT_THIS_PAGE);
    for (const value of ["0", "11", "true", "yes", ""]) {
      const refused = refusal("POST", { ...FROM_PAGE, "x-gofurs": value });
      assert.equal(refused?.status, 403, `x-gofurs: ${value}`);
    }
  });

  test("a read is let through whatever page asks, and without the header", () => {
    const read = { host: HOST, origin: "http://evil.example" };
    assert.equal(refusal("GET", read), null);
  });
});
