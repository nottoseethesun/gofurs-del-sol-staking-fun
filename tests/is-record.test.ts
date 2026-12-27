/**
 * Tests of whether a value from outside is an object with keys
 * (`lib/is-record.ts`).
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { isRecord } from "../lib/is-record.ts";

describe("isRecord", () => {
  test("takes an object, with keys or without", () => {
    for (const text of ["{}", '{"a":1}', '{"__proto__":{}}']) {
      assert.equal(isRecord(JSON.parse(text)), true, text);
    }
  });

  test("takes no list, no null and nothing plain", () => {
    for (const text of ["[]", '[{"a":1}]', "null", "5", '"a"', "true"]) {
      assert.equal(isRecord(JSON.parse(text)), false, text);
    }
    assert.equal(isRecord(undefined), false);
  });
});
