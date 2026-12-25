/**
 * Tests for how `npm run spec` runs Spin
 * (`lib/config/spin-settings.ts`), from `spin.json`: the most RAM one
 * search may use, given in GB and handed on in MB.
 *
 * The loader reads the shipped default, then a file of the test's own,
 * then one override on top of the shipped default. A wrong value is
 * refused with a message that names the file and the key. This
 * machine's own overrides are never read.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { loadSpinSettings } from "../lib/config/spin-settings.ts";
import {
  assertWholeBounds,
  onlyFile,
  refusalOf,
} from "./helpers/base-config-refusal.ts";
import { overriding, shipped } from "./helpers/config.ts";

describe("loadSpinSettings", () => {
  test("ships a cap of 48 GB for one search, given in MB", () => {
    assert.deepEqual(loadSpinSettings(shipped), { memoryCapMb: 49_152 });
  });

  test("turns the cap from GB into MB", () => {
    const read = onlyFile("spin.json", { memoryCapGb: 3 });
    assert.deepEqual(loadSpinSettings(read), { memoryCapMb: 3_072 });
  });

  test("an override raises the cap for a machine with more RAM", () => {
    const read = overriding("spin.json", { memoryCapGb: 96 });
    assert.deepEqual(loadSpinSettings(read), { memoryCapMb: 98_304 });
  });

  test("holds the cap to a whole number from 1 to 1024 GB, naming the file and the key", () => {
    assertWholeBounds(
      "spin.json",
      [["memoryCapGb", 1, 1_024]],
      loadSpinSettings,
    );
    const most = overriding("spin.json", { memoryCapGb: 1_024 });
    assert.equal(loadSpinSettings(most).memoryCapMb, 1_048_576);
  });

  test("refuses a cap of the wrong kind, a key it does not take, and a file without the cap", () => {
    const refusal = (override: unknown): string =>
      refusalOf(() => loadSpinSettings(overriding("spin.json", override)));
    assert.equal(
      refusal({ memoryCapGb: "48 GB" }),
      'config spin.json: "memoryCapGb" must be a whole number from 1 to 1024',
    );
    assert.equal(
      refusal({ memoryCapMb: 49_152 }),
      "config spin.json: the file has a key it does not take: memoryCapMb",
    );
    assert.equal(
      refusalOf(() => loadSpinSettings(onlyFile("spin.json", {}))),
      'config spin.json: "memoryCapGb" is missing',
    );
  });

  test("passes over keys that start with _, which are comments", () => {
    const read = overriding("spin.json", {
      _note: "this machine has 256 GB",
      _memoryCapGb: 0,
      memoryCapGb: 96,
    });
    assert.equal(loadSpinSettings(read).memoryCapMb, 98_304);
  });
});
