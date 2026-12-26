/**
 * Tests for the layered config loader (`lib/config/load.ts`): a
 * shipped default, with this machine's override merged on top. Keys
 * that start with `_` are comments and are dropped. Objects merge key
 * by key, arrays replace whole, and `null` clears a value. The result
 * is frozen all the way down. A broken file fails loudly, naming the
 * file.
 *
 * Every test reads an in-memory map of files, so none touches the
 * disk.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  ConfigError,
  deepMerge,
  isJsonObject,
  loadConfigFile,
  parseConfigObject,
  stripDocKeys,
  type Json,
} from "../lib/config/load.ts";
import { refusalOf } from "./helpers/base-config-refusal.ts";
import { memory } from "./helpers/config.ts";

/**
 * Lists every object and array in a JSON value.
 *
 * @param node - The value.
 * @returns The value itself when it is an object or an array, then each
 *   one under it, at every depth.
 */
function partsOf(node: Json): ReadonlyArray<Json> {
  if (typeof node !== "object" || node === null) {
    return [];
  }
  return [node, ...Object.values(node).flatMap(partsOf)];
}

describe("ConfigError", () => {
  test("is an Error, named for what it is", () => {
    const error = new ConfigError("config/defaults/rpc.json is missing");
    assert.ok(error instanceof Error);
    assert.equal(error.name, "ConfigError");
    assert.equal(error.message, "config/defaults/rpc.json is missing");
  });
});

describe("isJsonObject", () => {
  test("takes an object, and nothing else", () => {
    assert.equal(isJsonObject({}), true);
    assert.equal(isJsonObject({ a: 1 }), true);
    for (const value of [[], [{}], null, "{}", 0, true, undefined]) {
      assert.equal(isJsonObject(value), false, JSON.stringify(value));
    }
  });
});

describe("stripDocKeys", () => {
  test("drops keys that start with _, at every depth and in arrays", () => {
    const input: Json = {
      _comment: "x",
      a: { _note: "y", b: 1, deep: { _why: ["z"], c: 2 } },
      list: [{ _c: 1, d: 2 }, [{ _e: 3, f: 4 }]],
    };
    assert.deepEqual(stripDocKeys(input), {
      a: { b: 1, deep: { c: 2 } },
      list: [{ d: 2 }, [{ f: 4 }]],
    });
  });

  test("keeps a key that holds a _ further in, and a value that starts with one", () => {
    const input: Json = { a_b: 1, b_: "_kept", list: ["_x"] };
    assert.deepEqual(stripDocKeys(input), input);
  });

  test("passes a value that is no object through", () => {
    for (const value of [null, true, 7, "text"]) {
      assert.equal(stripDocKeys(value), value);
    }
  });

  test("leaves what it was given unchanged", () => {
    const input = { _comment: "x", a: { _note: "y", b: 1 } };
    stripDocKeys(input);
    assert.deepEqual(input, { _comment: "x", a: { _note: "y", b: 1 } });
  });
});

describe("deepMerge", () => {
  test("merges objects key by key, at every depth, and the override wins", () => {
    const base = { a: { x: 1, y: { p: 1, q: 2 } }, b: 3 };
    assert.deepEqual(deepMerge(base, { a: { y: { q: 9 } }, c: 4 }), {
      a: { x: 1, y: { p: 1, q: 9 } },
      b: 3,
      c: 4,
    });
  });

  test("replaces an array whole, and never joins two", () => {
    assert.deepEqual(deepMerge({ list: [1, 2, 3] }, { list: [4] }), {
      list: [4],
    });
    assert.deepEqual(deepMerge({ list: [{ a: 1 }] }, { list: [] }), {
      list: [],
    });
  });

  test("null clears a value", () => {
    assert.deepEqual(deepMerge({ gone: "here", kept: 1 }, { gone: null }), {
      gone: null,
      kept: 1,
    });
    assert.deepEqual(deepMerge({ limits: { a: 1 } }, { limits: null }), {
      limits: null,
    });
  });

  test("a value of another kind replaces the default whole", () => {
    assert.deepEqual(deepMerge({ a: { x: 1 } }, { a: 5 }), { a: 5 });
    assert.deepEqual(deepMerge({ a: 5 }, { a: { x: 1 } }), { a: { x: 1 } });
    assert.deepEqual(deepMerge({ a: [1] }, { a: { x: 1 } }), { a: { x: 1 } });
    assert.deepEqual(deepMerge({ a: { x: 1 } }, { a: [1] }), { a: [1] });
  });

  test("with no override, gives the default", () => {
    const base = { a: { x: 1 } };
    assert.deepEqual(deepMerge(base, undefined), { a: { x: 1 } });
    assert.deepEqual(deepMerge(base, {}), { a: { x: 1 } });
  });

  test("changes neither argument", () => {
    const base = { a: { x: 1 }, list: [1] };
    const over = { a: { x: 2, y: 3 }, list: [2] };
    deepMerge(base, over);
    assert.deepEqual(base, { a: { x: 1 }, list: [1] });
    assert.deepEqual(over, { a: { x: 2, y: 3 }, list: [2] });
  });
});

describe("parseConfigObject", () => {
  test("parses a file's object, without its comment keys", () => {
    assert.deepEqual(
      parseConfigObject(
        "config/app.json",
        '{"_about":"doc","a":{"_n":1,"b":2}}',
      ),
      { a: { b: 2 } },
    );
  });

  test("freezes the result all the way down", () => {
    const parsed = parseConfigObject(
      "config/app.json",
      '{"a":{"b":[{"c":1}]}}',
    );
    const parts = partsOf(parsed);
    assert.equal(parts.length, 4);
    for (const part of parts) {
      assert.ok(Object.isFrozen(part), JSON.stringify(part));
    }
    assert.throws(() => {
      Object.assign(parsed, { a: 2 });
    }, TypeError);
  });

  test("refuses text that is not JSON, naming the file and where", () => {
    assert.equal(
      refusalOf(() => parseConfigObject("config/app.json", '{\n  "a": 1,\n}')),
      "config/app.json is not JSON: look at line 3, column 1, or just " +
        "before it",
    );
  });

  test("a refusal does not quote the file, which can hold a key", () => {
    for (const text of [
      '{"url": "https://rpc.example/a-made-up-key',
      '{"url": https://rpc.example/a-made-up-key}',
    ]) {
      const refusal = refusalOf(() => parseConfigObject("rpc.json", text));
      assert.match(refusal, /^rpc\.json is not JSON: look at line 1, column /);
      assert.equal(refusal.includes("made-up"), false, refusal);
    }
  });

  test("refuses JSON that is no object, naming the file", () => {
    for (const text of ["[1]", "5", '"text"', "null", "true"]) {
      assert.equal(
        refusalOf(() => parseConfigObject("config/app.json", text)),
        "config/app.json must hold a JSON object",
        text,
      );
    }
  });
});

describe("loadConfigFile", () => {
  test("loads the default alone when there is no override", () => {
    const read = memory({ "defaults/a.json": '{"x":1,"y":{"z":2}}' });
    assert.deepEqual(loadConfigFile("a.json", read), { x: 1, y: { z: 2 } });
  });

  test("merges the override on top of the default", () => {
    const read = memory({
      "defaults/a.json": '{"x":1,"y":{"z":2,"w":[1,2]},"gone":"here"}',
      "overrides/a.json": '{"y":{"w":[3]},"gone":null,"more":true}',
    });
    assert.deepEqual(loadConfigFile("a.json", read), {
      x: 1,
      y: { z: 2, w: [3] },
      gone: null,
      more: true,
    });
  });

  test("drops the comment keys of both layers, at every depth", () => {
    const read = memory({
      "defaults/a.json": '{"_about":["doc"],"x":1,"y":{"_note":"n","z":2}}',
      "overrides/a.json": '{"_mine":"why","y":{"_z":99,"z":3}}',
    });
    assert.deepEqual(loadConfigFile("a.json", read), { x: 1, y: { z: 3 } });
  });

  test("an override's __proto__ key is a comment too, and reaches no prototype", () => {
    const read = memory({
      "defaults/a.json": '{"x":1}',
      "overrides/a.json": '{"__proto__":{"admin":true},"x":2}',
    });
    const loaded = loadConfigFile("a.json", read);
    assert.deepEqual(loaded, { x: 2 });
    assert.equal(Object.getPrototypeOf(loaded), Object.prototype);
    assert.equal("admin" in loaded, false);
  });

  test("freezes the result all the way down, the override's part included", () => {
    const read = memory({
      "defaults/a.json": '{"y":{"z":2},"list":[{"a":1}]}',
      "overrides/a.json": '{"more":{"deep":[1]}}',
    });
    const parts = partsOf(loadConfigFile("a.json", read));
    assert.equal(parts.length, 6);
    for (const part of parts) {
      assert.ok(Object.isFrozen(part), JSON.stringify(part));
    }
  });

  test("a missing default is an error that names the file, override or not", () => {
    assert.equal(
      refusalOf(() => loadConfigFile("rpc.json", memory({}))),
      "config/defaults/rpc.json is missing",
    );
    const overrideAlone = memory({ "overrides/rpc.json": "{}" });
    assert.equal(
      refusalOf(() => loadConfigFile("rpc.json", overrideAlone)),
      "config/defaults/rpc.json is missing",
    );
  });

  test("a default that is not JSON fails loudly, by its path", () => {
    const read = memory({ "defaults/a.json": '{"x":1,}' });
    assert.equal(
      refusalOf(() => loadConfigFile("a.json", read)),
      "config/defaults/a.json is not JSON: look at line 1, column 8, or " +
        "just before it",
    );
  });

  test("an override that is not JSON fails loudly, and the default is not fallen back to", () => {
    const read = memory({
      "defaults/a.json": '{"x":1}',
      "overrides/a.json": '{"x":2',
    });
    assert.equal(
      refusalOf(() => loadConfigFile("a.json", read)),
      "the override of a.json is not JSON: look at line 1, column 7, or " +
        "just before it",
    );
  });

  test("each layer must hold an object", () => {
    assert.equal(
      refusalOf(() =>
        loadConfigFile("a.json", memory({ "defaults/a.json": "[1]" })),
      ),
      "config/defaults/a.json must hold a JSON object",
    );
    for (const override of ["[1]", "null", "7", '"x"']) {
      const read = memory({
        "defaults/a.json": "{}",
        "overrides/a.json": override,
      });
      assert.equal(
        refusalOf(() => loadConfigFile("a.json", read)),
        "the override of a.json must hold a JSON object",
        override,
      );
    }
  });

  test("an empty override changes nothing", () => {
    const read = memory({
      "defaults/a.json": '{"x":1}',
      "overrides/a.json": "{}",
    });
    assert.deepEqual(loadConfigFile("a.json", read), { x: 1 });
  });
});
