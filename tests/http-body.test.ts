/**
 * Tests of reading a request's body (`lib/http/body.ts`): a body is
 * limited in size before it is read, and while it is read; a JSON body
 * that is not an object reads as an empty one; and text that is not
 * JSON is refused in words.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  MAX_JSON_BYTES,
  readBody,
  readJson,
  readJsonObject,
} from "../lib/http/body.ts";
import { HttpError } from "../lib/http/respond.ts";
import { ORIGIN } from "./helpers/http-requests.ts";

/** What a body over its limit is told. */
const TOO_LARGE = "That upload is too large.";

/** What a body that is not JSON is told. */
const NOT_JSON = "The request is not JSON.";

/** What a streamed body's source saw of its reader. */
interface Seen {
  /** How many pieces the reader has taken. */
  sent: number;
  /** Whether the reader said to send no more. */
  canceled: boolean;
}

/**
 * Builds a POST with a body, and no length declared.
 *
 * @param body - The body.
 * @param headers - The request's headers.
 * @returns The request.
 */
function post(
  body: string | Uint8Array<ArrayBuffer>,
  headers: Readonly<Record<string, string>> = {},
): Request {
  return new Request(`${ORIGIN}/x`, { method: "POST", headers, body });
}

/**
 * Builds a POST whose body arrives in pieces, with no length declared.
 *
 * @param pieces - The body's pieces, in order.
 * @param seen - Where the body's source notes what its reader did.
 * @returns The request.
 */
function streamed(pieces: ReadonlyArray<Uint8Array>, seen: Seen): Request {
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      const piece = pieces[seen.sent];
      if (piece === undefined) {
        controller.close();
        return;
      }
      seen.sent += 1;
      controller.enqueue(piece);
    },
    cancel() {
      seen.canceled = true;
    },
  });
  const init: RequestInit & { duplex: "half" } = {
    method: "POST",
    body,
    duplex: "half",
  };
  return new Request(`${ORIGIN}/x`, init);
}

/**
 * Checks that a read was refused as a certain error.
 *
 * @param read - The read.
 * @param status - The status the refusal must carry.
 * @param message - The sentence the refusal must say.
 */
async function refused(
  read: Promise<unknown>,
  status: number,
  message: string,
): Promise<void> {
  await assert.rejects(read, (error) => {
    assert.ok(error instanceof HttpError, String(error));
    assert.equal(error.status, status);
    assert.equal(error.message, message);
    return true;
  });
}

/**
 * Writes a JSON object of an exact size.
 *
 * @param bytes - How many bytes the text must have.
 * @returns The object's text: one field, padded to the size.
 */
function jsonOfSize(bytes: number): string {
  const frame = '{"a":""}';
  return `{"a":"${"x".repeat(bytes - frame.length)}"}`;
}

describe("readBody", () => {
  test("a body within the limit is read whole, byte for byte", async () => {
    const text = await readBody(post("hello"), 10);
    assert.equal(new TextDecoder().decode(text), "hello");
    const seen: Seen = { sent: 0, canceled: false };
    const pieces = [Uint8Array.of(0, 255, 128), Uint8Array.of(1, 2)];
    assert.deepEqual(
      await readBody(streamed(pieces, seen), 10),
      Uint8Array.of(0, 255, 128, 1, 2),
    );
    assert.equal(seen.canceled, false);
  });

  test("a body of exactly the limit is read", async () => {
    const body = await readBody(post("x".repeat(10)), 10);
    assert.equal(body.length, 10);
  });

  test("a request with no body reads as no bytes", async () => {
    const read = await readBody(new Request(`${ORIGIN}/x`), 10);
    assert.equal(read.length, 0);
    const empty = new Request(`${ORIGIN}/x`, { method: "POST" });
    assert.equal((await readBody(empty, 10)).length, 0);
  });

  test("a body that declares more than the limit is refused before any of it is read", async () => {
    const request = post("x", { "content-length": "11" });
    await refused(readBody(request, 10), 413, TOO_LARGE);
    assert.equal(request.bodyUsed, false);
  });

  test("a body that grows past the limit is refused, and the rest is not read", async () => {
    const seen: Seen = { sent: 0, canceled: false };
    const pieces = Array.from({ length: 100 }, () => new Uint8Array(4));
    await refused(readBody(streamed(pieces, seen), 10), 413, TOO_LARGE);
    assert.equal(seen.canceled, true);
    assert.ok(seen.sent < 10, `${seen.sent} of 100 pieces were taken`);
  });

  test("a body that declares less than it sends is still counted", async () => {
    const request = post("x".repeat(11), { "content-length": "3" });
    await refused(readBody(request, 10), 413, TOO_LARGE);
  });

  test("a declared length that is no number is not taken for a size", async () => {
    const small = post("hello", { "content-length": "many" });
    assert.equal((await readBody(small, 10)).length, 5);
    const large = post("x".repeat(11), { "content-length": "many" });
    await refused(readBody(large, 10), 413, TOO_LARGE);
  });
});

describe("readJsonObject", () => {
  test("a JSON object is read whole", async () => {
    const body = '{"use":true,"key":"k","nested":{"list":[1,2]}}';
    assert.deepEqual(await readJsonObject(post(body)), {
      use: true,
      key: "k",
      nested: { list: [1, 2] },
    });
  });

  test("JSON that is not an object reads as an empty object", async () => {
    for (const body of ["[1]", "null", '"text"', "7", "true"]) {
      assert.deepEqual(await readJsonObject(post(body)), {}, body);
    }
  });

  test("a body that is not JSON is refused with 400, in words", async () => {
    for (const body of ["not json", "", '{"a":', "{'a': 1}"]) {
      await refused(readJsonObject(post(body)), 400, NOT_JSON);
    }
    const notText = post(Uint8Array.of(0xff, 0xfe, 0x00));
    await refused(readJsonObject(notText), 400, NOT_JSON);
  });

  test("a JSON body of exactly the limit is read, and one byte more is refused", async () => {
    const most = await readJsonObject(post(jsonOfSize(MAX_JSON_BYTES)));
    assert.equal(String(most["a"]).length, MAX_JSON_BYTES - 8);
    await refused(
      readJsonObject(post(jsonOfSize(MAX_JSON_BYTES + 1))),
      413,
      TOO_LARGE,
    );
  });

  test("the limit counts bytes, not characters", async () => {
    /*- Each `é` is two bytes. So this body has fewer characters than
        the limit, and more bytes. */
    const body = `{"a":"${"é".repeat(MAX_JSON_BYTES / 2)}"}`;
    assert.ok(body.length < MAX_JSON_BYTES);
    await refused(readJsonObject(post(body)), 413, TOO_LARGE);
  });
});

describe("readJson", () => {
  test("gives back whatever value the JSON holds", async () => {
    assert.deepEqual(await readJson(post("[1,2,3]"), 100), [1, 2, 3]);
    assert.equal(await readJson(post("null"), 100), null);
    assert.equal(await readJson(post('"text"'), 100), "text");
    assert.deepEqual(await readJson(post('{"a":1}'), 100), { a: 1 });
  });

  test("keeps to the limit it is given", async () => {
    assert.deepEqual(await readJson(post("[1,2,3]"), 7), [1, 2, 3]);
    await refused(readJson(post("[1,2,3]"), 6), 413, TOO_LARGE);
  });

  test("refuses text that is not JSON with 400", async () => {
    await refused(readJson(post("{"), 100), 400, NOT_JSON);
  });
});
