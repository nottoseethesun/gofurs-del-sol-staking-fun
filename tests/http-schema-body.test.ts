/**
 * Tests of a request body's check against its JSON Schema
 * (`lib/http/schema-body.ts`): a body that fits comes back as it is,
 * and one that does not is refused with a 400 whose sentence says the
 * first thing wrong, names the field, and never repeats a value the
 * caller sent.
 *
 * The schemas here are the tests' own, compiled as the app compiles
 * its own. The app's schemas are tested with its routes.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  Ajv2020,
  type ErrorObject,
  type JSONSchemaType,
  type ValidateFunction,
} from "ajv/dist/2020.js";
import { HttpError } from "../lib/http/respond.ts";
import { describeSchemaError, validBody } from "../lib/http/schema-body.ts";

/** A body the tests' schema describes. */
interface Stake {
  readonly wallet: string;
  readonly amount: string;
  readonly lockupSeconds: number;
}

/** The tests' schema: three fields, all needed, and no others. */
const SCHEMA: JSONSchemaType<Stake> = {
  type: "object",
  properties: {
    wallet: { type: "string", minLength: 4 },
    amount: { type: "string", pattern: "^[0-9]+$" },
    lockupSeconds: { type: "integer", minimum: 1 },
  },
  required: ["wallet", "amount", "lockupSeconds"],
  additionalProperties: false,
};

/** A schema with a field inside a field, a list, and a named format. */
const DEEP_SCHEMA = {
  type: "object",
  properties: {
    inner: {
      type: "object",
      properties: { depth: { type: "integer" } },
    },
    list: { type: "array", items: { type: "string" } },
    owner: { type: "string", format: "wallet" },
  },
} as const;

/** A body that fits the tests' schema. */
const GOOD: Stake = { wallet: "wwww", amount: "15", lockupSeconds: 90 };

/**
 * Compiles the tests' schema, as the app compiles its own.
 *
 * @param allErrors - Whether Ajv is to list every error, not the first.
 * @returns The compiled schema.
 */
function stakeCheck(allErrors: boolean = false): ValidateFunction<Stake> {
  return new Ajv2020({ strict: true, allErrors, verbose: true }).compile(
    SCHEMA,
  );
}

/**
 * Compiles the deeper schema, with a format that takes only text that
 * begins with `w`.
 *
 * @returns The compiled schema.
 */
function deepCheck(): ValidateFunction<unknown> {
  const ajv = new Ajv2020({ strict: true, allErrors: false, verbose: true });
  ajv.addFormat("wallet", /^w/);
  return ajv.compile(DEEP_SCHEMA);
}

/**
 * Checks a body, and gives back the sentence it is refused with.
 *
 * @param validate - The compiled schema.
 * @param body - The body.
 * @param formatWords - What each format means, by name.
 * @returns The refusal's sentence.
 */
function refusal<T>(
  validate: ValidateFunction<T>,
  body: unknown,
  formatWords?: Readonly<Record<string, string>>,
): string {
  try {
    validBody(validate, body, formatWords);
  } catch (error) {
    assert.ok(error instanceof HttpError, String(error));
    assert.equal(error.status, 400);
    return error.message;
  }
  return assert.fail("the body was let through");
}

describe("validBody", () => {
  test("a body that fits its schema comes back as it is", () => {
    assert.equal(validBody(stakeCheck(), GOOD), GOOD);
  });

  test("a missing field is named", () => {
    assert.equal(
      refusal(stakeCheck(), { amount: "15", lockupSeconds: 90 }),
      'The request needs "wallet".',
    );
    assert.equal(refusal(stakeCheck(), {}), 'The request needs "wallet".');
  });

  test("a field the request does not take is named", () => {
    assert.equal(
      refusal(stakeCheck(), { ...GOOD, extra: 1 }),
      'The request has a field it does not take: "extra".',
    );
  });

  test("a field of the wrong type is named, with the type it must be", () => {
    assert.equal(
      refusal(stakeCheck(), { ...GOOD, amount: 15 }),
      '"amount" must be string.',
    );
    assert.equal(
      refusal(stakeCheck(), { ...GOOD, lockupSeconds: 1.5 }),
      '"lockupSeconds" must be integer.',
    );
  });

  test("a value outside what its field takes is named, with the limit", () => {
    assert.equal(
      refusal(stakeCheck(), { ...GOOD, lockupSeconds: 0 }),
      '"lockupSeconds" must be >= 1.',
    );
    assert.equal(
      refusal(stakeCheck(), { ...GOOD, amount: "-5" }),
      '"amount" must match pattern "^[0-9]+$".',
    );
    assert.equal(
      refusal(stakeCheck(), { ...GOOD, wallet: "w" }),
      '"wallet" must NOT have fewer than 4 characters.',
    );
  });

  test("a body that is no object is refused as the request itself", () => {
    for (const body of [null, [GOOD], "text", 7]) {
      assert.match(refusal(stakeCheck(), body), /must be object\.$/);
    }
  });

  test("a field inside a field, or in a list, is named by its path", () => {
    assert.equal(
      refusal(deepCheck(), { inner: { depth: "two" } }),
      '"inner/depth" must be integer.',
    );
    assert.equal(
      refusal(deepCheck(), { list: ["a", 2] }),
      '"list/1" must be string.',
    );
  });

  test("a format is said in the api's own words when it has them, and by its name when not", () => {
    const words = { wallet: "a wallet address" };
    assert.equal(
      refusal(deepCheck(), { owner: "nobody" }, words),
      '"owner" must be a wallet address.',
    );
    assert.equal(
      refusal(deepCheck(), { owner: "nobody" }),
      '"owner" must be wallet.',
    );
    assert.deepEqual(validBody(deepCheck(), { owner: "w1" }, words), {
      owner: "w1",
    });
  });

  test("only the first thing wrong is said, even when the schema lists them all", () => {
    assert.equal(
      refusal(stakeCheck(true), { extra: 1, lockupSeconds: 0 }),
      'The request needs "wallet".',
    );
  });

  test("a sentence never repeats a value the caller sent", () => {
    const typed = "<script>alert(1)</script>";
    const sentences = [
      refusal(stakeCheck(), { ...GOOD, amount: typed }),
      refusal(stakeCheck(), { ...GOOD, lockupSeconds: typed }),
      refusal(stakeCheck(), { ...GOOD, wallet: ["x", typed] }),
      refusal(stakeCheck(), { ...GOOD, extra: typed }),
    ];
    for (const sentence of sentences) {
      assert.equal(sentence.includes("script"), false, sentence);
    }
  });

  test("a field name the caller made up is quoted as JSON, so it writes no terminal code or new line", () => {
    const colored = refusal(stakeCheck(), { ...GOOD, "\u001b[31mred": 1 });
    assert.equal(
      colored,
      String.raw`The request has a field it does not take: "\u001b[31mred".`,
    );
    const split = refusal(stakeCheck(), { ...GOOD, "a\nb": 1 });
    assert.equal(
      split,
      String.raw`The request has a field it does not take: "a\nb".`,
    );
  });

  test("a made-up field name is cut to its first 64 characters", () => {
    const sentence = refusal(stakeCheck(), { ...GOOD, ["n".repeat(100)]: 1 });
    assert.equal(
      sentence,
      `The request has a field it does not take: "${"n".repeat(64)}".`,
    );
  });
});

describe("describeSchemaError", () => {
  test("an error with no words of its own is still a sentence that names the field", () => {
    const error: ErrorObject = {
      instancePath: "/nonce",
      schemaPath: "#/properties/nonce/even",
      keyword: "even",
      params: {},
    };
    assert.equal(describeSchemaError(error), '"nonce" is not valid.');
  });

  test("an error about the whole body names the request", () => {
    const error: ErrorObject = {
      instancePath: "",
      schemaPath: "#/even",
      keyword: "even",
      params: {},
      message: "must hold an even number of fields",
    };
    assert.equal(
      describeSchemaError(error),
      '"The request" must hold an even number of fields.',
    );
  });
});
