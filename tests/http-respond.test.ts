/**
 * Tests of the server's answers (`lib/http/respond.ts`): the headers
 * every answer carries, the page's Content Security Policy, JSON
 * bodies, and how an error becomes an answer. An error written for a
 * person keeps its message and status. Any other error becomes one
 * plain sentence, and nothing of it reaches the page. The log tells of
 * either, with what was asked for.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  HttpError,
  PAGE_CSP,
  failure,
  json,
  secured,
} from "../lib/http/respond.ts";
import { UserError } from "../lib/user-error.ts";
import { levelsInto, type KeptLine } from "./helpers/base-log.ts";
import {
  KEPT_HEADERS,
  PAGE_POLICY,
  SHARED_HEADERS,
} from "./helpers/http-requests.ts";

/** What the page is told of an error that was not written for it. */
const GENTLE =
  "Something went wrong in the app. Its error log says what: the User " +
  "Manual, under Troubleshooting, says where that is.";

/**
 * Turns an error into its answer, keeping what was logged.
 *
 * @param error - What a handler threw.
 * @returns The answer, and each line logged, with its level.
 */
function answerTo(error: unknown): {
  readonly response: Response;
  readonly lines: ReadonlyArray<KeptLine>;
} {
  const lines: Array<KeptLine> = [];
  const response = failure(error, "GET /api/overview", levelsInto(lines));
  return { response, lines };
}

describe("the page's Content Security Policy", () => {
  test("admits scripts, styles, images and requests from the page's own origin alone, and an image the page has in memory", () => {
    assert.equal(PAGE_CSP, PAGE_POLICY);
    assert.deepEqual(PAGE_CSP.split("; "), [
      "default-src 'none'",
      "script-src 'self'",
      "style-src 'self'",
      "img-src 'self' data:",
      "connect-src 'self'",
      "form-action 'none'",
      "base-uri 'none'",
      "frame-ancestors 'none'",
    ]);
  });

  test("admits nothing inline, nothing evaluated and no other origin", () => {
    for (const loose of ["unsafe-inline", "unsafe-eval", "*", "blob:"]) {
      assert.equal(PAGE_CSP.includes(loose), false, loose);
    }
    assert.doesNotMatch(PAGE_CSP, /https?:/);
    assert.deepEqual(
      PAGE_CSP.split("; ").filter((rule) => rule.includes("data:")),
      ["img-src 'self' data:"],
      "something other than an image may come from an address that holds it",
    );
  });
});

describe("secured", () => {
  test("every answer forbids sniffing and framing, sends no referrer, and is kept by no browser", () => {
    for (const headers of [secured({}), secured({}, false)]) {
      for (const [name, value] of SHARED_HEADERS) {
        assert.equal(headers.get(name), value, name);
      }
    }
  });

  test("an answer that never changes may be kept for a year, and is as strict in all else", () => {
    const headers = secured({}, true);
    for (const [name, value] of KEPT_HEADERS) {
      assert.equal(headers.get(name), value, name);
    }
  });

  test("an answer's own headers are kept", () => {
    const headers = secured({ "content-type": "text/css", allow: "GET" });
    assert.equal(headers.get("content-type"), "text/css");
    assert.equal(headers.get("allow"), "GET");
  });

  test("an answer's own headers cannot loosen the shared ones", () => {
    const headers = secured({
      "X-Frame-Options": "ALLOWALL",
      "Cache-Control": "public, max-age=3600",
      "x-content-type-options": "sniff",
    });
    for (const [name, value] of SHARED_HEADERS) {
      assert.equal(headers.get(name), value, name);
    }
  });

  test("no answer grants another origin anything", () => {
    const names = [...secured({}).keys(), ...json(200, {}).headers.keys()];
    assert.deepEqual(
      names.filter((name) => name.startsWith("access-control-")),
      [],
    );
  });
});

describe("json", () => {
  test("sends a value as JSON, with its status, its type and the shared headers", async () => {
    const response = json(201, { made: true, list: [1, "two", null] });
    assert.equal(response.status, 201);
    assert.equal(
      response.headers.get("content-type"),
      "application/json; charset=utf-8",
    );
    for (const [name, value] of SHARED_HEADERS) {
      assert.equal(response.headers.get(name), value, name);
    }
    assert.equal(await response.text(), '{"made":true,"list":[1,"two",null]}');
  });

  test("sends a bigint as a decimal string, however deep and however large", async () => {
    const response = json(200, {
      lamports: 10n,
      list: [2n ** 64n],
      nested: { owed: -5n },
    });
    assert.deepEqual(await response.json(), {
      lamports: "10",
      list: ["18446744073709551616"],
      nested: { owed: "-5" },
    });
  });

  test("carries headers of its own, which cannot change its type", () => {
    const response = json(
      405,
      { error: "No." },
      { allow: "GET, POST", "content-type": "text/html" },
    );
    assert.equal(response.headers.get("allow"), "GET, POST");
    assert.equal(
      response.headers.get("content-type"),
      "application/json; charset=utf-8",
    );
  });
});

describe("HttpError", () => {
  test("is an error for the person, with status 400 unless told otherwise", () => {
    const plain = new HttpError("Fix this.");
    assert.ok(plain instanceof UserError);
    assert.equal(plain.name, "HttpError");
    assert.equal(plain.message, "Fix this.");
    assert.equal(plain.status, 400);
    assert.deepEqual(plain.headers, {});
    const full = new HttpError("Not that.", 405, { allow: "GET" });
    assert.equal(full.status, 405);
    assert.deepEqual(full.headers, { allow: "GET" });
  });
});

describe("failure", () => {
  test("an error written for the person keeps its message and its status", async () => {
    const plain = answerTo(new UserError("Fix this."));
    assert.equal(plain.response.status, 400);
    assert.deepEqual(await plain.response.json(), { error: "Fix this." });
    const gone = answerTo(new HttpError("No such transaction.", 404));
    assert.equal(gone.response.status, 404);
    assert.deepEqual(await gone.response.json(), {
      error: "No such transaction.",
    });
  });

  test("the log has the same sentence, as a warning with no stack, and what was asked", () => {
    for (const status of [400, 404, 500, 503]) {
      const { lines } = answerTo(new UserError("Repair that.", status));
      assert.deepEqual(lines, [
        {
          level: "warn",
          line: `[http] GET /api/overview: answered ${status}: Repair that.`,
        },
      ]);
    }
  });

  test("an HTTP error's own headers reach the answer, beside the shared ones", () => {
    const { response } = answerTo(
      new HttpError("Not that method.", 405, { allow: "GET, POST" }),
    );
    assert.equal(response.status, 405);
    assert.equal(response.headers.get("allow"), "GET, POST");
    for (const [name, value] of SHARED_HEADERS) {
      assert.equal(response.headers.get(name), value, name);
    }
  });

  test("any other error is answered with one plain sentence, and nothing of the error", async () => {
    const bug = new Error(
      "connect ECONNREFUSED 10.1.2.3:8899 reading /srv/app/data/pool.bin",
    );
    const { response, lines } = answerTo(bug);
    assert.equal(response.status, 500);
    const text = await response.text();
    assert.equal(text, JSON.stringify({ error: GENTLE }));
    for (const leak of ["ECONNREFUSED", "10.1.2.3", "/srv/", "    at "]) {
      assert.equal(text.includes(leak), false, leak);
    }
    for (const [name, value] of SHARED_HEADERS) {
      assert.equal(response.headers.get(name), value, name);
    }
    assert.deepEqual(
      lines,
      [
        {
          level: "error",
          line:
            "[http] GET /api/overview: an internal error: connect " +
            "ECONNREFUSED 10.1.2.3:8899 reading /srv/app/data/pool.bin",
          thrown: bug,
        },
      ],
      "the log is given the error itself, and so its stack",
    );
  });

  test("an error of a kind of its own, not written for the person, is answered the same way", async () => {
    const { response, lines } = answerTo(new TypeError("x is not a function"));
    assert.equal(response.status, 500);
    assert.deepEqual(await response.json(), { error: GENTLE });
    assert.equal(lines.length, 1);
  });

  test("a thrown value that is no error is answered the same way, and logged as text", async () => {
    const thrown: ReadonlyArray<readonly [unknown, string]> = [
      ["a string", "[http] GET /api/overview: an internal error: a string"],
      [404, "[http] GET /api/overview: an internal error: 404"],
      [null, "[http] GET /api/overview: an internal error: null"],
      [undefined, "[http] GET /api/overview: an internal error: undefined"],
    ];
    for (const [value, logged] of thrown) {
      const { response, lines } = answerTo(value);
      assert.equal(response.status, 500);
      assert.deepEqual(await response.json(), { error: GENTLE });
      assert.deepEqual(
        lines.map(({ level, line }) => [level, line]),
        [["error", logged]],
      );
    }
  });
});
