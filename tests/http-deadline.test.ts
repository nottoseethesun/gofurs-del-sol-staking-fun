/**
 * Tests of the limit on how long a request waits for its answer
 * (`lib/http/deadline.ts`): work that answers in time gives its
 * answer, and work that is late is told that its request gave up,
 * while the caller hears a 503 with the sentence it chose. Work that
 * holds something for its request alone is told also when the browser is
 * gone.
 *
 * The waits are real, and a few milliseconds long.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import { untilOver, withDeadline } from "../lib/http/deadline.ts";
import { HttpError } from "../lib/http/respond.ts";

/** A deadline no test's work comes near, in milliseconds. */
const AMPLE_MS = 60_000;

/** A deadline that passes almost at once, in milliseconds. */
const SHORT_MS = 2;

/** What the caller chose to tell the person when the work is late. */
const SLOW = "The network is slow to answer. Try again in a moment.";

/**
 * Checks that a request was answered as late: with a 503 and the
 * caller's sentence.
 *
 * @param request - The request's work, under its deadline.
 */
async function answeredAsLate(request: Promise<unknown>): Promise<void> {
  await assert.rejects(request, (error) => {
    assert.ok(error instanceof HttpError, String(error));
    assert.equal(error.status, 503);
    assert.equal(error.message, SLOW);
    return true;
  });
}

describe("work that is in time", () => {
  test("gives its answer", async () => {
    const answer = await withDeadline(AMPLE_MS, SLOW, async () => ({
      slot: 7n,
    }));
    assert.deepEqual(answer, { slot: 7n });
  });

  test("is handed a signal that never gives up, even once the deadline's time has passed", async () => {
    const signals: Array<AbortSignal> = [];
    const answer = await withDeadline(5, SLOW, async (signal) => {
      signals.push(signal);
      return "read";
    });
    assert.equal(answer, "read");
    assert.equal(signals[0]?.aborted, false);
    await pause(15);
    assert.equal(signals[0]?.aborted, false);
  });

  test("fails the request with its own error, unchanged, when it fails", async () => {
    const refusal = new Error("the wallet has no such stake");
    const signals: Array<AbortSignal> = [];
    await assert.rejects(
      withDeadline(5, SLOW, async (signal) => {
        signals.push(signal);
        throw refusal;
      }),
      (error) => error === refusal,
    );
    await pause(15);
    assert.equal(signals[0]?.aborted, false);
  });
});

describe("work that is late", () => {
  test("is told its request gave up, and the caller hears 503 with its sentence", async () => {
    const signals: Array<AbortSignal> = [];
    const request = withDeadline(SHORT_MS, SLOW, (signal) => {
      signals.push(signal);
      return new Promise<string>(() => {});
    });
    assert.equal(signals[0]?.aborted, false, "not before the deadline");
    await answeredAsLate(request);
    assert.equal(signals[0]?.aborted, true);
  });

  test("troubles no one when it fails after its request gave up", async () => {
    const unhandled: Array<unknown> = [];
    const note = (reason: unknown): void => {
      unhandled.push(reason);
    };
    process.on("unhandledRejection", note);
    try {
      const request = withDeadline(
        SHORT_MS,
        SLOW,
        (signal) =>
          new Promise<string>((_resolve, reject) => {
            signal.addEventListener("abort", () => {
              setImmediate(() => {
                reject(new Error("the work failed late"));
              });
            });
          }),
      );
      await answeredAsLate(request);
      await pause(10);
      assert.deepEqual(unhandled, []);
    } finally {
      process.off("unhandledRejection", note);
    }
  });

  test("leaves the caller its sentence even when the work fails the moment it is told", async () => {
    const request = withDeadline(
      SHORT_MS,
      SLOW,
      (signal) =>
        new Promise<string>((_resolve, reject) => {
          signal.addEventListener("abort", () => {
            reject(new Error("the work stopped"));
          });
        }),
    );
    await answeredAsLate(request);
  });

  test("does not hold back an answer that comes after all: the caller already has its 503", async () => {
    const done: Array<string> = [];
    const request = withDeadline(SHORT_MS, SLOW, async () => {
      await pause(10);
      done.push("read");
      return "read";
    });
    await answeredAsLate(request);
    assert.deepEqual(done, []);
    await pause(20);
    assert.deepEqual(done, ["read"], "work that only reads runs on");
  });
});

describe("work that is told when its request is over", () => {
  /**
   * Makes a request whose browser a test can have leave.
   *
   * @returns The request, and what makes its browser leave.
   */
  function leavable(): {
    readonly request: Request;
    readonly leave: () => void;
  } {
    const browser = new AbortController();
    return {
      request: new Request("http://127.0.0.1/", { signal: browser.signal }),
      leave: () => {
        browser.abort();
      },
    };
  }

  test("is told when the deadline has passed, and the caller hears 503 with its sentence", async () => {
    const signals: Array<AbortSignal> = [];
    const { request } = leavable();
    const answered = untilOver(request, SHORT_MS, SLOW, (over) => {
      signals.push(over);
      return new Promise<never>(() => undefined);
    });
    assert.equal(signals[0]?.aborted, false, "not before the deadline");
    await answeredAsLate(answered);
    assert.equal(signals[0]?.aborted, true);
  });

  test("is told at once when the browser is gone, also when it was gone before the work began", async () => {
    for (const isGoneBefore of [false, true]) {
      const { request, leave } = leavable();
      if (isGoneBefore) {
        leave();
      }
      const answered = untilOver(
        request,
        AMPLE_MS,
        SLOW,
        async (over) =>
          new Promise<string>((resolve) => {
            const stop = (): void => {
              resolve("stopped");
            };
            if (over.aborted) {
              stop();
            }
            over.addEventListener("abort", stop);
          }),
      );
      leave();
      assert.equal(await answered, "stopped");
    }
  });

  test("is told nothing when it answers in time, though the deadline passes later", async () => {
    const signals: Array<AbortSignal> = [];
    const { request } = leavable();
    const answer = await untilOver(request, 5, SLOW, async (over) => {
      signals.push(over);
      return "read";
    });
    assert.equal(answer, "read");
    await pause(15);
    assert.equal(signals[0]?.aborted, false);
  });
});
