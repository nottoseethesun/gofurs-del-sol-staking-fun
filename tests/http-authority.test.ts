/**
 * Tests of how the server writes its own address
 * (`lib/http/authority.ts`): its host and its port, as a URL writes
 * them. A browser sends that same text in `Host` and in `Origin`, so
 * the three hosts the settings allow are each written as a browser
 * writes them.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { authorityOf } from "../lib/http/authority.ts";

describe("authorityOf", () => {
  test("writes an IPv4 address and its port as they are", () => {
    assert.equal(
      authorityOf({ host: "127.0.0.1", port: 4747 }),
      "127.0.0.1:4747",
    );
  });

  test("writes a host's name and its port as they are", () => {
    assert.equal(
      authorityOf({ host: "localhost", port: 4747 }),
      "localhost:4747",
    );
  });

  test("puts an IPv6 address between square brackets, as a URL does", () => {
    assert.equal(authorityOf({ host: "::1", port: 4747 }), "[::1]:4747");
  });

  test("is what a URL of that host and port gives as its host", () => {
    for (const host of ["127.0.0.1", "localhost", "::1"]) {
      const listen = { host, port: 5151 };
      assert.equal(
        new URL(`http://${authorityOf(listen)}/`).host,
        authorityOf(listen),
      );
    }
  });
});
