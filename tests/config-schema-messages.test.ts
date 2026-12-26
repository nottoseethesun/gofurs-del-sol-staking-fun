/**
 * Tests for the pieces every config file's JSON Schema is built from,
 * and for what a refusal says (`lib/config/schema.ts`). A value a
 * schema refuses stops the app with a `ConfigError`. Its message names
 * the file and the key, and says what the value must be, worded for a
 * person.
 *
 * Each test checks a small schema of its own, built from the module's
 * pieces, against a value of its own. `tests/config-schema.test.ts`
 * checks the shipped files against their real schemas.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { ConfigError, type Json } from "../lib/config/load.ts";
import {
  ADDRESS,
  ADDRESS_SLOT,
  ADDRESS_URL_TEMPLATE,
  BIND_HOST,
  BIND_HOSTS,
  BOOLEAN,
  ENDPOINT_URL,
  HTTPS_URL,
  KEY_SLOT,
  KEY_URL_TEMPLATE,
  NAME,
  PORT,
  PROVIDER_KEY,
  SIGNATURE,
  SIGNATURE_SLOT,
  SIGNATURE_URL_TEMPLATE,
  byName,
  checked,
  invalidValue,
  isProviderKey,
  loadChecked,
  orNull,
  strictObject,
  whole,
} from "../lib/config/schema.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import { refusalOf } from "./helpers/base-config-refusal.ts";
import { dummySignature } from "./helpers/chain-signing.ts";
import { memory } from "./helpers/config.ts";

/** The file the tests' values are said to come from. */
const FILE = "f.json";

/**
 * Checks one value under a key of a one-key file, and reads why it is
 * refused.
 *
 * @param schema - The key's schema.
 * @param value - The key's value.
 * @returns The refusal, without the file's name: it begins at the key.
 */
function refusalAt(schema: object, value: Json): string {
  const refusal = refusalOf(() =>
    checked(FILE, strictObject({ key: schema }), { key: value }),
  );
  const opening = `config ${FILE}: `;
  assert.ok(refusal.startsWith(opening), refusal);
  return refusal.slice(opening.length);
}

/**
 * Says whether a value fits a schema, under a key of a one-key file.
 *
 * @param schema - The key's schema.
 * @param value - The key's value.
 * @returns `true` when the file is taken.
 */
function fits(schema: object, value: Json): boolean {
  const file = { key: value };
  return checked(FILE, strictObject({ key: schema }), file) === file;
}

describe("checked", () => {
  test("gives back the value it was given, when the value fits", () => {
    const value = { port: 5050 };
    assert.equal(checked(FILE, strictObject({ port: PORT }), value), value);
  });

  test("names a missing key, at the file's top and further in", () => {
    const schema = strictObject({ a: strictObject({ b: NAME }) });
    assert.equal(
      refusalOf(() => checked(FILE, schema, {})),
      'config f.json: "a" is missing',
    );
    assert.equal(
      refusalOf(() => checked(FILE, schema, { a: {} })),
      'config f.json: "a.b" is missing',
    );
  });

  test("names a key that is not taken, and what holds it", () => {
    const schema = strictObject({ a: strictObject({ b: NAME }) });
    assert.equal(
      refusalOf(() => checked(FILE, schema, { a: { b: "x" }, stray: 1 })),
      "config f.json: the file has a key it does not take: stray",
    );
    assert.equal(
      refusalOf(() => checked(FILE, schema, { a: { b: "x", stray: 1 } })),
      'config f.json: "a" has a key it does not take: stray',
    );
  });

  test("lets a key named optional be left out, and no other", () => {
    const schema = strictObject({ a: NAME, b: NAME }, ["b"]);
    assert.deepEqual(checked(FILE, schema, { a: "x" }), { a: "x" });
    assert.equal(
      refusalOf(() => checked(FILE, schema, { b: "x" })),
      'config f.json: "a" is missing',
    );
  });

  test("names an entry of a list by its place", () => {
    const schema = strictObject({
      list: { type: "array", items: strictObject({ url: HTTPS_URL }) },
    });
    const list = [{ url: "https://one.example" }, { url: "nope" }];
    assert.equal(
      refusalOf(() => checked(FILE, schema, { list })),
      'config f.json: "list[1].url" must be an https URL, without a slot: nope',
    );
  });

  test("names a key that holds a slash or a tilde as it is written", () => {
    const schema = byName(strictObject({ a: NAME }));
    assert.equal(
      refusalOf(() => checked(FILE, schema, { "a/b~c": { a: 5 } })),
      'config f.json: "a/b~c.a" must be a non-empty string',
    );
  });

  test("says that the file must be an object when it is none", () => {
    assert.equal(
      refusalOf(() => checked(FILE, strictObject({}), [])),
      "config f.json: the file must be an object",
    );
  });
});

describe("a whole number", () => {
  test("is told its bounds, whatever is wrong with it", () => {
    for (const value of ["5", 1.5, 0, 101, -1, null, true]) {
      assert.equal(
        refusalAt(whole(1, 100), value),
        '"key" must be a whole number from 1 to 100',
        JSON.stringify(value),
      );
    }
  });

  test("may be either of its bounds", () => {
    assert.ok(fits(whole(1, 100), 1));
    assert.ok(fits(whole(1, 100), 100));
  });

  test("as a port, runs from 1 to 65535", () => {
    assert.ok(fits(PORT, 1));
    assert.ok(fits(PORT, 65_535));
    for (const value of [0, 65_536, 80.5, "4747"]) {
      assert.equal(
        refusalAt(PORT, value),
        '"key" must be a whole number from 1 to 65535',
      );
    }
  });
});

describe("texts, switches and kinds", () => {
  test("a name is text with something in it", () => {
    assert.ok(fits(NAME, "x"));
    for (const value of ["", 5, null, ["x"]]) {
      assert.equal(refusalAt(NAME, value), '"key" must be a non-empty string');
    }
  });

  test("a text that is too long is told the most it may hold", () => {
    const short = { type: "string", minLength: 1, maxLength: 3 };
    assert.ok(fits(short, "abc"));
    assert.equal(
      refusalAt(short, "abcd"),
      '"key" must be at most 3 characters',
    );
  });

  test("a switch is true or false, and no text that says so", () => {
    assert.ok(fits(BOOLEAN, true));
    assert.ok(fits(BOOLEAN, false));
    for (const value of ["true", 1, null]) {
      assert.equal(refusalAt(BOOLEAN, value), '"key" must be true or false');
    }
  });

  test("a number with a fraction is told its bounds in full, never with an exponent", () => {
    const small = { type: "number", minimum: 0.000_000_001, maximum: 1_000 };
    assert.ok(fits(small, 2.5));
    for (const value of [0, 1_000.5, "1"]) {
      assert.equal(
        refusalAt(small, value),
        '"key" must be a number from 0.000000001 to 1000',
      );
    }
  });

  test("a list and an object are each told what they must be", () => {
    assert.equal(
      refusalAt({ type: "array", items: NAME }, "a, b"),
      '"key" must be an array',
    );
    assert.equal(refusalAt(strictObject({}), [1]), '"key" must be an object');
    assert.equal(refusalAt(strictObject({}), null), '"key" must be an object');
  });
});

describe("formats", () => {
  test("an address is base58 of 32 bytes, and a refusal shows what was given", () => {
    assert.ok(fits(ADDRESS, dummyAddress(9)));
    for (const value of ["nope", "1111", "not base58!", 42]) {
      assert.equal(
        refusalAt(ADDRESS, value),
        `"key" must be base58, 32 bytes: ${String(value)}`,
      );
    }
  });

  test("an https URL is refused when it is not https, not a URL, or holds a slot", () => {
    assert.ok(fits(HTTPS_URL, "https://rpc.example/v1?plan=free"));
    const refused = [
      "http://rpc.example",
      "ftp://rpc.example",
      "rpc.example",
      "https://rpc.example/{address}",
      "",
    ];
    for (const value of refused) {
      assert.equal(
        refusalAt(HTTPS_URL, value),
        `"key" must be an https URL, without a slot: ${value}`,
      );
    }
  });

  test("an address page's URL holds {address} exactly once", () => {
    assert.equal(ADDRESS_SLOT, "{address}");
    assert.ok(fits(ADDRESS_URL_TEMPLATE, "https://scan.example/a/{address}"));
    assert.ok(fits(ADDRESS_URL_TEMPLATE, "https://scan.example/?a={address}"));
    const refused = [
      "https://scan.example/a/",
      "https://scan.example/{address}/{address}",
      "http://scan.example/a/{address}",
      "https://scan.example/tx/{signature}",
      "{address}",
    ];
    for (const value of refused) {
      assert.equal(
        refusalAt(ADDRESS_URL_TEMPLATE, value),
        `"key" must be an https URL holding {address} exactly once: ${value}`,
      );
    }
  });

  test("a transaction page's URL holds {signature} exactly once", () => {
    assert.equal(SIGNATURE_SLOT, "{signature}");
    assert.ok(
      fits(SIGNATURE_URL_TEMPLATE, "https://scan.example/tx/{signature}"),
    );
    const refused = [
      "https://scan.example/tx/",
      "https://scan.example/{signature}/{signature}",
      "http://scan.example/tx/{signature}",
      "https://scan.example/a/{address}",
    ];
    for (const value of refused) {
      assert.equal(
        refusalAt(SIGNATURE_URL_TEMPLATE, value),
        `"key" must be an https URL holding {signature} exactly once: ${value}`,
      );
    }
  });

  test("a transaction's signature is base58 of 64 bytes, and a refusal shows what was given", () => {
    assert.ok(fits(SIGNATURE, dummySignature(9)));
    for (const value of ["nope", dummyAddress(9), 42]) {
      assert.equal(
        refusalAt(SIGNATURE, value),
        `"key" must be a transaction's signature: base58, 64 bytes: ${String(value)}`,
      );
    }
  });

  test("the address of a service that needs a key holds {key} exactly once", () => {
    assert.equal(KEY_SLOT, "{key}");
    assert.ok(fits(KEY_URL_TEMPLATE, "https://rpc.example/v2/{key}"));
    assert.ok(fits(KEY_URL_TEMPLATE, "https://rpc.example/?api-key={key}"));
    const refused = [
      "https://rpc.example/v2/",
      "https://rpc.example/{key}/{key}",
      "http://rpc.example/v2/{key}",
      "https://rpc.example/v2/{address}",
    ];
    for (const value of refused) {
      assert.equal(
        refusalAt(KEY_URL_TEMPLATE, value),
        `"key" must be an https URL holding {key} exactly once: ${value}`,
      );
    }
  });

  test("what can hold a person's key is refused without repeating it", () => {
    assert.ok(fits(ENDPOINT_URL, "https://rpc.example/v2/my-own-key"));
    assert.ok(fits(PROVIDER_KEY, "my-own-key"));
    for (const value of [
      "http://rpc.example/v2/my-own-key",
      "https://rpc.example/{key}/my-own-key",
      "my-own-key",
      ["my-own-key"],
    ]) {
      assert.equal(
        refusalAt(ENDPOINT_URL, value),
        '"key" must be an https URL, without a slot',
      );
    }
    for (const value of ["my own key", "short", "x".repeat(65), 12_345_678]) {
      assert.equal(
        refusalAt(PROVIDER_KEY, value),
        '"key" must be a key of 8 to 64 letters, digits, dashes and underscores',
      );
    }
  });

  test("a key to a service has the form of one, and a wallet's secrets do not", () => {
    for (const key of [
      "a2c4e6g8",
      "0b7e6a2c-55aa-4c3b-9c1d-0f1e2d3c4b5a",
      "Ab_9".repeat(16),
    ]) {
      assert.equal(isProviderKey(key), true, key);
    }
    const seedPhrase = "tuna ".repeat(12).trim();
    const secretKey = dummySignature(9).padEnd(87, "2");
    for (const text of ["", "a2c4e6g", seedPhrase, secretKey, "a2c4e6g8\n"]) {
      assert.equal(isProviderKey(text), false, JSON.stringify(text));
    }
  });

  test("a value of the wrong kind is told what the format needs, with the value", () => {
    assert.equal(
      refusalAt(ADDRESS_URL_TEMPLATE, 5),
      '"key" must be an https URL holding {address} exactly once: 5',
    );
    assert.equal(
      refusalAt(HTTPS_URL, ["https://rpc.example"]),
      '"key" must be an https URL, without a slot: ["https://rpc.example"]',
    );
  });
});

describe("choices and patterns", () => {
  test("a server's host is one of the three that no other machine reaches", () => {
    assert.deepEqual([...BIND_HOSTS], ["127.0.0.1", "::1", "localhost"]);
    for (const host of BIND_HOSTS) {
      assert.ok(fits(BIND_HOST, host), host);
    }
    for (const value of ["0.0.0.0", "::", "192.168.1.10", "", 127]) {
      assert.equal(
        refusalAt(BIND_HOST, value),
        '"key" must be one of: 127.0.0.1, ::1, localhost',
      );
    }
  });

  test("a value that must be one thing is told that thing", () => {
    assert.ok(fits({ const: "live" }, "live"));
    assert.equal(refusalAt({ const: "live" }, "test"), '"key" must be "live"');
  });

  test("a pattern's refusal says what the schema calls it, with the value", () => {
    const named = {
      type: "string",
      pattern: "^[a-z]+$",
      description: "small letters",
    };
    assert.ok(fits(named, "abc"));
    assert.equal(refusalAt(named, "A1"), '"key" must be small letters: A1');
  });

  test("a pattern the schema does not describe is shown itself", () => {
    const bare = { type: "string", pattern: "^[a-z]+$" };
    assert.equal(refusalAt(bare, "A1"), '"key" must be like ^[a-z]+$: A1');
  });
});

describe("lists", () => {
  test("a list of the wrong length is told how many entries it holds, and may hold", () => {
    const some = { type: "array", items: NAME, minItems: 1, maxItems: 3 };
    assert.ok(fits(some, ["a", "b", "c"]));
    assert.equal(
      refusalAt(some, []),
      '"key" holds 0 entries; from 1 to 3 are allowed',
    );
    assert.equal(
      refusalAt(some, ["a", "b", "c", "d"]),
      '"key" holds 4 entries; from 1 to 3 are allowed',
    );
  });

  test("a list that must be of one length is told that length", () => {
    const pair = { type: "array", items: NAME, minItems: 2, maxItems: 2 };
    assert.ok(fits(pair, ["a", "b"]));
    assert.equal(refusalAt(pair, ["a"]), '"key" holds 1 entry; 2 are needed');
    assert.equal(
      refusalAt(pair, ["a", "b", "c"]),
      '"key" holds 3 entries; 2 are needed',
    );
  });

  test("a list with only a most, or only a least, is told that one", () => {
    assert.equal(
      refusalAt({ type: "array", items: NAME, maxItems: 2 }, ["a", "b", "c"]),
      '"key" holds 3 entries; at most 2 are allowed',
    );
    assert.equal(
      refusalAt({ type: "array", items: NAME, minItems: 1 }, []),
      '"key" holds 0 entries; at least 1 is needed',
    );
    assert.equal(
      refusalAt({ type: "array", items: NAME, minItems: 2 }, []),
      '"key" holds 0 entries; at least 2 are needed',
    );
  });

  test("an entry that repeats an earlier one is named, with the one it repeats", () => {
    const once = { type: "array", items: NAME, uniqueItems: true };
    assert.ok(fits(once, ["a", "b"]));
    assert.equal(
      refusalAt(once, ["a", "b", "a"]),
      '"key[2]" repeats key[0]: a',
    );
  });
});

describe("orNull", () => {
  test("takes the schema's value, or null", () => {
    assert.ok(fits(orNull(whole(1, 10)), 5));
    assert.ok(fits(orNull(whole(1, 10)), null));
  });

  test("tells a wrong value what it must be, and not that it must be null", () => {
    for (const value of [0, "5"]) {
      assert.equal(
        refusalAt(orNull(whole(1, 10)), value),
        '"key" must be a whole number from 1 to 10',
      );
    }
  });
});

describe("byName", () => {
  test("takes names of the operator's choosing, and checks each entry", () => {
    const schema = byName(strictObject({ label: NAME }));
    const file = { one: { label: "One" }, "two-b": { label: "Two" } };
    assert.equal(checked(FILE, schema, file), file);
    assert.equal(
      refusalOf(() => checked(FILE, schema, { one: { label: "" } })),
      'config f.json: "one.label" must be a non-empty string',
    );
    assert.equal(
      refusalOf(() => checked(FILE, schema, { one: "One" })),
      'config f.json: "one" must be an object',
    );
  });

  test("refuses an entry whose name is empty", () => {
    const schema = byName(strictObject({ label: NAME }));
    assert.match(
      refusalOf(() => checked(FILE, schema, { "": { label: "None" } })),
      /^config f\.json: /,
    );
  });
});

describe("invalidValue", () => {
  test("builds the error a loader throws for what a schema cannot say", () => {
    const error = invalidValue(
      "stats.json",
      "lockupBucketDays[1]",
      "must be more than lockupBucketDays[0] (90)",
    );
    assert.ok(error instanceof ConfigError);
    assert.equal(
      error.message,
      'config stats.json: "lockupBucketDays[1]" must be more than lockupBucketDays[0] (90)',
    );
  });
});

describe("loadChecked", () => {
  const schema = strictObject({ n: whole(1, 100) });

  test("checks the file once its override is merged", () => {
    const spoiled = memory({
      "defaults/f.json": '{"n":5}',
      "overrides/f.json": '{"n":500}',
    });
    assert.equal(
      refusalOf(() => loadChecked(FILE, schema, spoiled)),
      'config f.json: "n" must be a whole number from 1 to 100',
    );
    const mended = memory({
      "defaults/f.json": '{"n":500}',
      "overrides/f.json": '{"n":50}',
    });
    assert.deepEqual(loadChecked(FILE, schema, mended), { n: 50 });
  });

  test("drops the comment keys before the check, so none is a key not taken", () => {
    const read = memory({
      "defaults/f.json": '{"_about":["doc"],"n":5,"_n":999}',
    });
    assert.deepEqual(loadChecked(FILE, schema, read), { n: 5 });
  });

  test("refuses a file whose default is missing, by its path", () => {
    assert.equal(
      refusalOf(() => loadChecked(FILE, schema, memory({}))),
      "config/defaults/f.json is missing",
    );
  });
});

describe("a schema that is itself wrong", () => {
  test("is refused as a bug when it compiles, and not as a config problem", () => {
    const wrong = [
      { type: "string", format: "postcode" },
      { type: "string", minLenght: 1 },
    ];
    for (const schema of wrong) {
      assert.throws(
        () => checked(FILE, schema, "x"),
        (error: unknown) =>
          error instanceof Error && !(error instanceof ConfigError),
      );
    }
  });

  test("a rule this module has no wording for still names the file and the key", () => {
    assert.match(refusalAt({ type: "integer", multipleOf: 5 }, 7), /^"key" \S/);
  });
});
