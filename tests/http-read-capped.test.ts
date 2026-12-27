/**
 * Tests of reading what comes over the network up to a limit
 * (`lib/http/read-capped.ts`). Each body is a stream that counts the
 * pieces taken from it, so a test sees that nothing is read past the
 * limit.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { readCapped } from "../lib/http/read-capped.ts";

/** A body a test makes, and what was done with it. */
interface Made {
  /** The body. */
  readonly body: ReadableStream<Uint8Array>;
  /** How many of its pieces were taken. */
  readonly taken: () => number;
  /** Whether the reader said that it reads no further. */
  readonly canceled: () => boolean;
}

/**
 * Makes a body.
 *
 * @param pieceAt - The piece at each place, from 0; `null` for its end.
 * @returns The body, and what was done with it.
 */
function bodyOf(pieceAt: (at: number) => Uint8Array | null): Made {
  let at = 0;
  let canceled = false;
  const body = new ReadableStream<Uint8Array>(
    {
      pull: (controller) => {
        const piece = pieceAt(at);
        if (piece === null) {
          controller.close();
          return;
        }
        at += 1;
        controller.enqueue(piece);
      },
      cancel: () => {
        canceled = true;
      },
    },
    /*- No piece is made before it is asked for. */
    { highWaterMark: 0 },
  );
  return { body, taken: () => at, canceled: () => canceled };
}

/**
 * Makes a body that ends.
 *
 * @param pieces - Its pieces, in order.
 * @returns The body, and what was done with it.
 */
function bodyFrom(...pieces: ReadonlyArray<Uint8Array>): Made {
  return bodyOf((at) => pieces[at] ?? null);
}

describe("readCapped", () => {
  test("puts the pieces together in their order", async () => {
    const { body } = bodyFrom(
      Uint8Array.of(1, 2),
      Uint8Array.of(),
      Uint8Array.of(3),
    );
    assert.deepEqual(await readCapped(body, 100), Uint8Array.of(1, 2, 3));
  });

  test("gives no bytes for a request or an answer without a body", async () => {
    assert.deepEqual(await readCapped(null, 0), new Uint8Array());
  });

  test("reads as many bytes as the limit allows, and none of a longer body", async () => {
    const exact = bodyFrom(new Uint8Array(6), new Uint8Array(4));
    assert.equal((await readCapped(exact.body, 10))?.length, 10);
    assert.equal(exact.canceled(), false);
    const longer = bodyFrom(new Uint8Array(6), new Uint8Array(5));
    assert.equal(await readCapped(longer.body, 10), null);
    assert.equal(longer.canceled(), true);
  });

  test("stops at the limit in a body that has no end", async () => {
    const endless = bodyOf(() => new Uint8Array(4));
    assert.equal(await readCapped(endless.body, 10), null);
    assert.equal(endless.taken(), 3);
    assert.equal(endless.canceled(), true);
  });

  test("fails with the body's own reason when it breaks off", async () => {
    const broken = bodyOf((at) => {
      if (at === 1) {
        throw new Error("the line went dead");
      }
      return new Uint8Array(4);
    });
    await assert.rejects(readCapped(broken.body, 10), /^Error: the line went/);
  });
});
