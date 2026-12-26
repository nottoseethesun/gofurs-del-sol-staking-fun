/**
 * Tests for a slow read's kept value (`lib/cached.ts`), when a request
 * asks for a fresh value or the kept one is forgotten. A request for a
 * fresh value is never answered by a read that began before it asked.
 * Once a value is forgotten, no later request is answered by it, nor
 * by a read that began before the forgetting.
 *
 * `tests/cached.test.ts` covers how long a value is kept, the one read
 * at a time, and a failed read. Both follow the rules in the module's
 * comment, which `spec/cache.pml` checks in every order of events.
 *
 * The read is one the test holds open. Each read's value says which
 * read it was, so a test tells which read answered a request.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { cached } from "../lib/cached.ts";
import { heldReads } from "./helpers/base-held-reads.ts";
import { fakeClock, settle } from "./helpers/fake-clock.ts";

/** How long the tests' values are kept, in milliseconds. */
const MAX_AGE_MS = 1_000;

describe("a request for a fresh value", () => {
  test("reads again, though a young value is kept, and its value is kept from then on", async () => {
    const reads = heldReads<string>();
    const pool = cached(reads.load, MAX_AGE_MS, fakeClock().clock.now);
    const first = pool.get();
    await settle();
    reads.end(0, "before");
    await first;
    const fresh = pool.get(true);
    await settle();
    assert.equal(reads.begun(), 2);
    reads.end(1, "after");
    assert.equal(await fresh, "after");
    assert.equal(await pool.get(), "after");
    assert.equal(reads.begun(), 2);
  });

  test("that finds a read under way waits for it to end, then for one more", async () => {
    const reads = heldReads<string>();
    const pool = cached(reads.load, MAX_AGE_MS, fakeClock().clock.now);
    const plain = pool.get();
    await settle();
    const fresh = pool.get(true);
    await settle();
    assert.equal(reads.begun(), 1);
    reads.end(0, "before");
    assert.equal(await plain, "before");
    await settle();
    assert.equal(reads.begun(), 2);
    reads.end(1, "after");
    assert.equal(await fresh, "after");
  });

  test("shares the one more read with every request that waits for it", async () => {
    const reads = heldReads<string>();
    const pool = cached(reads.load, MAX_AGE_MS, fakeClock().clock.now);
    const plain = pool.get();
    await settle();
    const freshOne = pool.get(true);
    const freshTwo = pool.get(true);
    const later = pool.get();
    await settle();
    reads.end(0, "before");
    await settle();
    assert.equal(reads.begun(), 2);
    reads.end(1, "after");
    assert.deepEqual(await Promise.all([plain, freshOne, freshTwo, later]), [
      "before",
      "after",
      "after",
      "after",
    ]);
    assert.equal(reads.begun(), 2);
  });

  test("is not handed a read another request began after the one it waited out", async () => {
    const reads = heldReads<string>();
    const pool = cached(reads.load, MAX_AGE_MS, fakeClock().clock.now);
    const first = pool.get();
    await settle();
    const second = pool.get(true);
    /*- The third and the fourth request arrive as soon as the first is
        answered: the earliest that anything outside can tell that the
        first read has ended. */
    const third = first.then(() => pool.get());
    const fourth = first.then(() => pool.get(true));
    reads.end(0, "one");
    await settle();
    assert.equal(reads.begun(), 2);
    reads.end(1, "two");
    await settle();
    assert.equal(reads.begun(), 3);
    reads.end(2, "three");
    assert.deepEqual(await Promise.all([first, second, third, fourth]), [
      "one",
      "two",
      "two",
      "three",
    ]);
  });
});

describe("forgetting", () => {
  test("drops the kept value: the next request reads again", async () => {
    const reads = heldReads<string>();
    const pool = cached(reads.load, MAX_AGE_MS, fakeClock().clock.now);
    const first = pool.get();
    await settle();
    reads.end(0, "before");
    await first;
    pool.forget();
    const second = pool.get();
    await settle();
    assert.equal(reads.begun(), 2);
    reads.end(1, "after");
    assert.equal(await second, "after");
    assert.equal(await pool.get(), "after");
    assert.equal(reads.begun(), 2);
  });

  test("keeps a later request from a read that began before it", async () => {
    const reads = heldReads<string>();
    const pool = cached(reads.load, MAX_AGE_MS, fakeClock().clock.now);
    const before = pool.get();
    await settle();
    pool.forget();
    const after = pool.get();
    await settle();
    assert.equal(reads.begun(), 1);
    reads.end(0, "before");
    await settle();
    assert.equal(reads.begun(), 2);
    reads.end(1, "after");
    assert.deepEqual(await Promise.all([before, after]), ["before", "after"]);
  });

  test("leaves nothing kept of a read that began before it and ended after it", async () => {
    const reads = heldReads<string>();
    const pool = cached(reads.load, MAX_AGE_MS, fakeClock().clock.now);
    const before = pool.get();
    await settle();
    pool.forget();
    reads.end(0, "before");
    assert.equal(await before, "before");
    const after = pool.get();
    await settle();
    assert.equal(reads.begun(), 2);
    reads.end(1, "after");
    assert.equal(await after, "after");
  });
});

describe("a failed read, among requests for a fresh value", () => {
  test("keeps its error from the requests that wait for the read after it", async () => {
    const reads = heldReads<string>();
    const pool = cached(reads.load, MAX_AGE_MS, fakeClock().clock.now);
    const plain = pool.get();
    await settle();
    const fresh = pool.get(true);
    await settle();
    reads.fail(0, new Error("the node hung up"));
    await assert.rejects(plain, /^Error: the node hung up$/);
    await settle();
    assert.equal(reads.begun(), 2);
    reads.end(1, "after");
    assert.equal(await fresh, "after");
  });

  test("when it is the read the waiting requests share, fails each of them", async () => {
    const reads = heldReads<string>();
    const pool = cached(reads.load, MAX_AGE_MS, fakeClock().clock.now);
    const plain = pool.get();
    await settle();
    const freshOne = pool.get(true);
    const freshTwo = pool.get(true);
    await settle();
    reads.end(0, "before");
    await settle();
    const failure = new Error("the node hung up");
    reads.fail(1, failure);
    assert.deepEqual(await Promise.allSettled([plain, freshOne, freshTwo]), [
      { status: "fulfilled", value: "before" },
      { status: "rejected", reason: failure },
      { status: "rejected", reason: failure },
    ]);
    const next = pool.get();
    await settle();
    assert.equal(reads.begun(), 3);
    reads.end(2, "after");
    assert.equal(await next, "after");
  });

  test("does not bring back the value the fresh request forgot", async () => {
    const reads = heldReads<string>();
    const pool = cached(reads.load, MAX_AGE_MS, fakeClock().clock.now);
    const first = pool.get();
    await settle();
    reads.end(0, "before");
    await first;
    const fresh = pool.get(true);
    await settle();
    reads.fail(1, new Error("the node hung up"));
    await assert.rejects(fresh, /^Error: the node hung up$/);
    const plain = pool.get();
    await settle();
    assert.equal(reads.begun(), 3);
    reads.end(2, "after");
    assert.equal(await plain, "after");
  });
});

describe("the order of answers", () => {
  test("no request is answered by an older read than a request answered before it", async () => {
    const reads = heldReads<number>();
    const time = fakeClock();
    const pool = cached(reads.load, MAX_AGE_MS, time.clock.now);
    /*- Each read's value is its own number, so an answer names the read
        it came from. A failed read's error is passed over: it is no
        answer. */
    const answers: Array<number> = [];
    const ask = (fresh = false): void => {
      void pool.get(fresh).then(
        (read) => answers.push(read),
        () => undefined,
      );
    };
    ask();
    ask(true);
    ask();
    await settle();
    reads.end(0, 0);
    await settle();
    ask();
    pool.forget();
    ask();
    await settle();
    reads.end(1, 1);
    await settle();
    reads.fail(2, new Error("the node hung up"));
    await settle();
    ask();
    await settle();
    reads.end(3, 3);
    await settle();
    ask();
    await time.advance(MAX_AGE_MS);
    ask();
    ask(true);
    await settle();
    reads.end(4, 4);
    await settle();
    reads.end(5, 5);
    await settle();
    ask();
    await settle();
    assert.deepEqual(answers, [0, 1, 1, 1, 3, 3, 4, 5, 5]);
    assert.deepEqual(
      answers,
      [...answers].sort((one, other) => one - other),
    );
    assert.equal(reads.begun(), 6);
  });
});
