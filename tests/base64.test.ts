/**
 * Tests for bytes as base64 text, and back (`lib/base64.ts`). The page
 * carries a transaction's bytes to and from its server this way, so
 * every byte must come back as it went.
 *
 * The expected texts are the test vectors of RFC 4648, section 10, and
 * a few worked out by hand from its alphabet.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { base64Of, bytesOfBase64 } from "../lib/base64.ts";

/** RFC 4648's test vectors: a text's bytes, and their base64. */
const RFC_VECTORS: ReadonlyArray<readonly [string, string]> = [
  ["", ""],
  ["f", "Zg=="],
  ["fo", "Zm8="],
  ["foo", "Zm9v"],
  ["foob", "Zm9vYg=="],
  ["fooba", "Zm9vYmE="],
  ["foobar", "Zm9vYmFy"],
];

/** The most bytes a Solana transaction has. */
const TRANSACTION_BYTES = 1232;

/**
 * Makes bytes that run through every value, over and over.
 *
 * @param count - How many bytes.
 * @returns The bytes: 0, 1, 2 and so on, starting again after 255.
 */
function everyByte(count: number): Uint8Array {
  return Uint8Array.from({ length: count }, (_, index) => index % 256);
}

describe("base64Of", () => {
  test("writes RFC 4648's test vectors", () => {
    for (const [text, base64] of RFC_VECTORS) {
      assert.equal(base64Of(new TextEncoder().encode(text)), base64, text);
    }
  });

  test("writes bytes above 127 with the alphabet's last two letters", () => {
    assert.equal(base64Of(Uint8Array.from([0xff])), "/w==");
    assert.equal(base64Of(Uint8Array.from([0xfb, 0xff])), "+/8=");
    assert.equal(base64Of(Uint8Array.from([0xfb, 0xff, 0xbf])), "+/+/");
  });

  test("writes zero bytes, which end no text early", () => {
    assert.equal(base64Of(Uint8Array.from([0, 0, 0])), "AAAA");
    assert.equal(base64Of(Uint8Array.from([0])), "AA==");
  });
});

describe("bytesOfBase64", () => {
  test("reads RFC 4648's test vectors", () => {
    for (const [text, base64] of RFC_VECTORS) {
      assert.deepEqual(
        bytesOfBase64(base64),
        new TextEncoder().encode(text),
        base64,
      );
    }
  });

  test("reads the alphabet's last two letters as bytes above 127", () => {
    assert.deepEqual(bytesOfBase64("+/8="), Uint8Array.from([0xfb, 0xff]));
    assert.deepEqual(bytesOfBase64("/w=="), Uint8Array.from([0xff]));
  });

  test("refuses text that is not base64", () => {
    for (const text of ["a*b=", "Zm9v!", "Zm9vY", "Zg=x"]) {
      assert.throws(() => bytesOfBase64(text), Error, text);
    }
  });

  test("refuses the URL-safe alphabet, which is another encoding", () => {
    assert.throws(() => bytesOfBase64("-_8="), Error);
  });
});

describe("a round trip", () => {
  test("brings back every byte value", () => {
    const bytes = everyByte(256);
    assert.deepEqual(bytesOfBase64(base64Of(bytes)), bytes);
  });

  test("brings back a transaction of the largest size, whole", () => {
    const bytes = everyByte(TRANSACTION_BYTES);
    const text = base64Of(bytes);
    assert.equal(text.length, 1644);
    assert.deepEqual(bytesOfBase64(text), bytes);
  });

  test("brings back each length's padding: none, one and two", () => {
    for (const count of [1, 2, 3, 4, 5, 6]) {
      const bytes = everyByte(count).map((byte) => 255 - byte);
      assert.deepEqual(bytesOfBase64(base64Of(bytes)), bytes, String(count));
    }
  });
});
