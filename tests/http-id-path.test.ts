/**
 * Tests of a route's path pattern (`lib/http/id-path.ts`): a pattern
 * matches its whole path and nothing else, `{id}` stands for 1 to 64
 * letters, digits and hyphens, and a path that names no id is refused
 * in the caller's words.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { idOf, idPath } from "../lib/http/id-path.ts";
import { HttpError } from "../lib/http/respond.ts";

/** A route's path that names a transaction. */
const TX_PATH = "/api/tx/{id}";

/**
 * Tries a path on a route's pattern.
 *
 * @param route - The route's path, as written in code.
 * @param path - A request's path.
 * @returns The id the path names; `""` when the route has no id;
 *   `null` when the path is not the route's.
 */
function idIn(route: string, path: string): string | null {
  const match = idPath(route).exec(path);
  return match === null ? null : (match[1] ?? "");
}

describe("idPath", () => {
  test("a path with no id matches itself, whole, and nothing else", () => {
    assert.equal(idIn("/api/app", "/api/app"), "");
    const others = [
      "/api/app/",
      "/api/apple",
      "/api/ap",
      "/x/api/app",
      "x/api/app",
      "/API/APP",
      "/api/app\n",
      "",
    ];
    for (const path of others) {
      assert.equal(idIn("/api/app", path), null, JSON.stringify(path));
    }
  });

  test("an id is letters, digits and hyphens", () => {
    assert.equal(idIn(TX_PATH, "/api/tx/abc-123"), "abc-123");
    assert.equal(idIn(TX_PATH, "/api/tx/Z"), "Z");
    assert.equal(idIn(TX_PATH, "/api/tx/-"), "-");
    assert.equal(
      idIn(TX_PATH, "/api/tx/0f8fad5b-d9cb-469f-a165-70867728950e"),
      "0f8fad5b-d9cb-469f-a165-70867728950e",
    );
  });

  test("an id has from 1 to 64 characters", () => {
    assert.equal(idIn(TX_PATH, "/api/tx/a"), "a");
    assert.equal(idIn(TX_PATH, `/api/tx/${"a".repeat(64)}`), "a".repeat(64));
    assert.equal(idIn(TX_PATH, `/api/tx/${"a".repeat(65)}`), null);
    assert.equal(idIn(TX_PATH, "/api/tx/"), null);
  });

  test("an id holds no slash, no dot and nothing else that could name another place", () => {
    const refused = [
      "/api/tx/a/b",
      "/api/tx/a.b",
      "/api/tx/..",
      "/api/tx/../app",
      "/api/tx/a%2Fb",
      "/api/tx/a_b",
      "/api/tx/a b",
      "/api/tx/a\\b",
      "/api/tx/a?b",
      "/api/tx/é",
      "/api/tx/a\n",
    ];
    for (const path of refused) {
      assert.equal(idIn(TX_PATH, path), null, JSON.stringify(path));
    }
  });

  test("the path after the id is matched whole as well", () => {
    const signed = "/api/tx/{id}/signed";
    assert.equal(idIn(signed, "/api/tx/q1/signed"), "q1");
    assert.equal(idIn(signed, "/api/tx/q1"), null);
    assert.equal(idIn(signed, "/api/tx/q1/signed/again"), null);
    assert.equal(idIn(TX_PATH, "/api/tx/q1/signed"), null);
  });
});

describe("idOf", () => {
  test("gives the id a path named", () => {
    const match = idPath(TX_PATH).exec("/api/tx/tx-42");
    assert.ok(match !== null);
    assert.equal(idOf(match, "The request names no transaction."), "tx-42");
  });

  test("refuses a path whose pattern has no id with a 400, in the caller's words", () => {
    const match = idPath("/api/app").exec("/api/app");
    assert.ok(match !== null);
    assert.throws(
      () => idOf(match, "The request names no transaction."),
      (error) => {
        assert.ok(error instanceof HttpError, String(error));
        assert.equal(error.status, 400);
        assert.equal(error.message, "The request names no transaction.");
        return true;
      },
    );
  });
});
