/**
 * Tests of the check that bytes are a PNG image of a sensible size
 * (`lib/token-logo/png.ts`): the size is read from the file's header,
 * bytes that are not a PNG have no size, and a logo over the limits is
 * refused with words that say why.
 *
 * Each image is a PNG header built in code
 * (`tests/helpers/server-png.ts`). The limits are the tests' own, not
 * the shipped ones.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { logoProblem, pngSize } from "../lib/token-logo/png.ts";
import { PNG_HEADER_BYTES, pngBytes } from "./helpers/server-png.ts";

/** The tests' limits: a file of 100 bytes, and 64 pixels each way. */
const LIMITS = { maxBytes: 100, maxPixels: 64 };

/** The first bytes of a JPEG file. */
const JPEG_START = [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46];

/**
 * Makes bytes that are not a PNG, as long as a PNG's header.
 *
 * @param start - The bytes it begins with; zeros follow.
 * @returns The bytes.
 */
function notPng(start: ReadonlyArray<number>): Uint8Array {
  const bytes = new Uint8Array(PNG_HEADER_BYTES);
  bytes.set(start, 0);
  return bytes;
}

describe("pngSize", () => {
  test("reads an image's width and height from its header", () => {
    assert.deepEqual(pngSize(pngBytes(256, 128)), { width: 256, height: 128 });
    assert.deepEqual(pngSize(pngBytes(1, 1)), { width: 1, height: 1 });
  });

  test("reads each size as four bytes, the most significant first", () => {
    /*- 0x01020304 is 16909060, and 0x0a0b0c0d is 168496141. */
    assert.deepEqual(pngSize(pngBytes(0x01020304, 0x0a0b0c0d)), {
      width: 16_909_060,
      height: 168_496_141,
    });
  });

  test("reads the header of a file that goes on after it", () => {
    assert.deepEqual(pngSize(pngBytes(48, 32, 500)), {
      width: 48,
      height: 32,
    });
  });

  test("reads the header where the bytes are a part of a larger buffer", () => {
    const whole = new Uint8Array(3 + PNG_HEADER_BYTES);
    whole.set(pngBytes(40, 30), 3);
    assert.deepEqual(pngSize(whole.subarray(3)), { width: 40, height: 30 });
  });

  test("gives no size to bytes that are not a PNG", () => {
    const svg = new TextEncoder().encode(
      '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"/>',
    );
    const gif = new TextEncoder().encode("GIF89a".padEnd(40, " "));
    const others: ReadonlyArray<readonly [string, Uint8Array]> = [
      ["no bytes", new Uint8Array(0)],
      ["zeros", new Uint8Array(PNG_HEADER_BYTES)],
      ["a JPEG", notPng(JPEG_START)],
      ["a GIF", gif],
      ["an SVG", svg],
    ];
    for (const [what, bytes] of others) {
      assert.equal(pngSize(bytes), null, what);
    }
  });

  test("gives no size when a single byte of the signature is wrong", () => {
    for (let at = 0; at < 8; at += 1) {
      const bytes = pngBytes(64, 64);
      bytes[at] = (bytes[at] ?? 0) ^ 0xff;
      assert.equal(pngSize(bytes), null, `byte ${at}`);
    }
  });

  test("gives no size when the first chunk is not the header", () => {
    const bytes = pngBytes(64, 64);
    /*- `IDAT`, the name of a chunk of image data, in the header's place. */
    bytes.set([0x49, 0x44, 0x41, 0x54], 12);
    assert.equal(pngSize(bytes), null);
  });

  test("gives no size to a file cut short before its sizes end", () => {
    const whole = pngBytes(64, 64);
    for (const length of [8, 16, 20, 23]) {
      assert.equal(pngSize(whole.subarray(0, length)), null, `${length} bytes`);
    }
    assert.deepEqual(pngSize(whole.subarray(0, 24)), { width: 64, height: 64 });
  });
});

describe("logoProblem", () => {
  test("finds nothing wrong with a PNG within the limits", () => {
    assert.equal(logoProblem(pngBytes(48, 32), LIMITS), null);
  });

  test("finds nothing wrong with a PNG exactly at each limit", () => {
    const atMost = pngBytes(64, 64, 100 - PNG_HEADER_BYTES);
    assert.equal(atMost.length, 100);
    assert.equal(logoProblem(atMost, LIMITS), null);
  });

  test("says a file over the size limit is too large, with the limit", () => {
    const oneOver = pngBytes(48, 32, 101 - PNG_HEADER_BYTES);
    assert.equal(logoProblem(oneOver, LIMITS), "it is larger than 100 bytes");
  });

  test("says bytes that are not a PNG are not one", () => {
    assert.equal(
      logoProblem(notPng(JPEG_START), LIMITS),
      "it is not a PNG image",
    );
    assert.equal(
      logoProblem(pngBytes(48, 32).subarray(0, 20), LIMITS),
      "it is not a PNG image",
    );
    assert.equal(
      logoProblem(new Uint8Array(0), LIMITS),
      "it is not a PNG image",
    );
  });

  test("says a header with no width or no height gives the image no size", () => {
    for (const [width, height] of [
      [0, 64],
      [64, 0],
      [0, 0],
    ] as const) {
      assert.equal(
        logoProblem(pngBytes(width, height), LIMITS),
        "its header gives it no size",
      );
    }
  });

  test("says an image too wide or too tall is, with its size and the limit", () => {
    assert.equal(
      logoProblem(pngBytes(65, 64), LIMITS),
      "it is 65 by 64 pixels, and the most allowed is 64 each way",
    );
    assert.equal(
      logoProblem(pngBytes(64, 65), LIMITS),
      "it is 64 by 65 pixels, and the most allowed is 64 each way",
    );
    assert.equal(
      logoProblem(pngBytes(4_000, 3_000), LIMITS),
      "it is 4000 by 3000 pixels, and the most allowed is 64 each way",
    );
  });

  test("looks at the file's size first, so a huge file is never read further", () => {
    const huge = new Uint8Array(101);
    assert.equal(logoProblem(huge, LIMITS), "it is larger than 100 bytes");
  });

  test("keeps to the limits it is given", () => {
    const logo = pngBytes(200, 100, 1_000);
    assert.equal(logoProblem(logo, { maxBytes: 2_000, maxPixels: 200 }), null);
    assert.equal(
      logoProblem(logo, { maxBytes: 1_000, maxPixels: 200 }),
      "it is larger than 1000 bytes",
    );
    assert.equal(
      logoProblem(logo, { maxBytes: 2_000, maxPixels: 199 }),
      "it is 200 by 100 pixels, and the most allowed is 199 each way",
    );
  });
});
