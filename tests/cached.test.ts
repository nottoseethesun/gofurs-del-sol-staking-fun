/**
 * Tests for a slow read's kept value (`lib/cached.ts`): how long a
 * value is kept, that one read answers every request that arrives
 * while it is under way, and that a failed read is forgotten.
 *
 * `tests/cached-fresh.test.ts` covers the requests for a fresh value
 * and the forgetting. Both follow the rules in the module's comment,
 * which `spec/cache.pml` checks in every order of events.
 *
 * The read is one the test holds open, and the clock one the test
 * moves. So each test decides what happens while a read is under way.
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

/** An hour, in milliseconds. */
const HOUR_MS = 3_600_000;

describe("a kept value", () => {
  test("is read once, and answers the requests that follow", async () => {
    const reads = heldReads<string>();
    const pool = cached(reads.load, MAX_AGE_MS, fakeClock().clock.now);
    const first = pool.get();
    await settle();
    reads.end(0, "a");
    assert.equal(await first, "a");
    assert.equal(await pool.get(), "a");
    assert.equal(await pool.get(), "a");
    assert.equal(reads.begun(), 1);
  });

  test("answers while it is younger than its longest age, and is read again from then on", async () => {
    const reads = heldReads<string>();
    const time = fakeClock();
    const pool = cached(reads.load, MAX_AGE_MS, time.clock.now);
    const first = pool.get();
    await settle();
    reads.end(0, "a");
    await first;
    await time.advance(MAX_AGE_MS - 1);
    assert.equal(await pool.get(), "a");
    assert.equal(reads.begun(), 1);
    await time.advance(1);
    const later = pool.get();
    await settle();
    assert.equal(reads.begun(), 2);
    reads.end(1, "b");
    assert.equal(await later, "b");
  });

  test("is replaced by the value read after it ran out", async () => {
    const reads = heldReads<string>();
    const time = fakeClock();
    const pool = cached(reads.load, MAX_AGE_MS, time.clock.now);
    const first = pool.get();
    await settle();
    reads.end(0, "a");
    await first;
    await time.advance(MAX_AGE_MS);
    const second = pool.get();
    await settle();
    reads.end(1, "b");
    await second;
    await time.advance(MAX_AGE_MS - 1);
    assert.equal(await pool.get(), "b");
    assert.equal(reads.begun(), 2);
  });

  test("is not kept at all when the longest age is zero", async () => {
    const reads = heldReads<string>();
    const pool = cached(reads.load, 0, fakeClock().clock.now);
    const first = pool.get();
    await settle();
    reads.end(0, "a");
    assert.equal(await first, "a");
    const second = pool.get();
    await settle();
    assert.equal(reads.begun(), 2);
    reads.end(1, "b");
    assert.equal(await second, "b");
  });

  test("may be null, which is a value like any other", async () => {
    const reads = heldReads<string | null>();
    const pool = cached(reads.load, MAX_AGE_MS, fakeClock().clock.now);
    const first = pool.get();
    await settle();
    reads.end(0, null);
    assert.equal(await first, null);
    assert.equal(await pool.get(), null);
    assert.equal(reads.begun(), 1);
  });

  test("kept from later than now, as by a clock that was set back since, is read again: how old it is cannot be told", async () => {
    const reads = heldReads<string>();
    let time = 60_000;
    const pool = cached(reads.load, MAX_AGE_MS, () => time);
    const first = pool.get();
    await settle();
    reads.end(0, "a");
    await first;
    time -= 1;
    const later = pool.get();
    await settle();
    assert.equal(reads.begun(), 2);
    reads.end(1, "b");
    assert.equal(await later, "b");
    /*- That one was kept by the clock as it is now. */
    assert.equal(await pool.get(), "b");
    assert.equal(reads.begun(), 2);
  });

  test("is timed by the system's own clock when the caller gives none", async () => {
    const reads = heldReads<string>();
    const pool = cached(reads.load, HOUR_MS);
    const first = pool.get();
    await settle();
    reads.end(0, "a");
    assert.equal(await first, "a");
    assert.equal(await pool.get(), "a");
    assert.equal(reads.begun(), 1);
  });
});

describe("one read at a time", () => {
  test("requests that arrive during a read wait for its answer, and start none", async () => {
    const reads = heldReads<string>();
    const pool = cached(reads.load, MAX_AGE_MS, fakeClock().clock.now);
    const first = pool.get();
    await settle();
    const second = pool.get();
    const third = pool.get();
    await settle();
    assert.equal(reads.begun(), 1);
    reads.end(0, "a");
    assert.deepEqual(await Promise.all([first, second, third]), [
      "a",
      "a",
      "a",
    ]);
    assert.equal(reads.begun(), 1);
  });

  test("a read is told to be under way from its beginning to its end, and so is the one after it", async () => {
    const reads = heldReads<string>();
    const pool = cached(reads.load, MAX_AGE_MS, fakeClock().clock.now);
    assert.equal(pool.isReading(), false);
    const first = pool.get();
    assert.equal(pool.isReading(), true);
    const fresh = pool.get(true);
    await settle();
    reads.end(0, "a");
    await first;
    assert.equal(pool.isReading(), true);
    await settle();
    reads.fail(1, new Error("the endpoint is down"));
    await assert.rejects(fresh);
    assert.equal(pool.isReading(), false);
  });

  test("requests share a read under way even when its value will not be kept", async () => {
    const reads = heldReads<string>();
    const pool = cached(reads.load, 0, fakeClock().clock.now);
    const first = pool.get();
    const second = pool.get();
    await settle();
    assert.equal(reads.begun(), 1);
    reads.end(0, "a");
    assert.deepEqual(await Promise.all([first, second]), ["a", "a"]);
    const third = pool.get();
    await settle();
    assert.equal(reads.begun(), 2);
    reads.end(1, "b");
    assert.equal(await third, "b");
  });

  test("a request that finds the kept value run out during a read joins that read", async () => {
    const reads = heldReads<string>();
    const time = fakeClock();
    const pool = cached(reads.load, MAX_AGE_MS, time.clock.now);
    const first = pool.get();
    await settle();
    reads.end(0, "a");
    await first;
    await time.advance(MAX_AGE_MS);
    const second = pool.get();
    const third = pool.get();
    await settle();
    assert.equal(reads.begun(), 2);
    reads.end(1, "b");
    assert.deepEqual(await Promise.all([second, third]), ["b", "b"]);
  });
});

describe("what a read is made with", () => {
  test("is what the request that began it brought, whoever shares it", async () => {
    const reads = heldReads<string>();
    const made: Array<string> = [];
    const pool = cached<string, [string]>(
      (brought) => {
        made.push(brought);
        return reads.load();
      },
      MAX_AGE_MS,
      fakeClock().clock.now,
    );
    const first = pool.get(false, "one");
    const second = pool.get(false, "two");
    await settle();
    assert.deepEqual(made, ["one"]);
    /*- Two that ask for a fresh value during the read share the next
        one, which is made with what the first of the two brought. */
    const third = pool.get(true, "three");
    const fourth = pool.get(true, "four");
    reads.end(0, "a");
    assert.deepEqual(await Promise.all([first, second]), ["a", "a"]);
    await settle();
    assert.deepEqual(made, ["one", "three"]);
    reads.end(1, "b");
    assert.deepEqual(await Promise.all([third, fourth]), ["b", "b"]);
    assert.equal(await pool.get(false, "five"), "b");
    assert.deepEqual(made, ["one", "three"]);
  });
});

describe("a failed read", () => {
  test("gives its error to every request that waited for it", async () => {
    const reads = heldReads<string>();
    const pool = cached(reads.load, MAX_AGE_MS, fakeClock().clock.now);
    const first = pool.get();
    const second = pool.get();
    await settle();
    const failure = new Error("the node hung up");
    reads.fail(0, failure);
    assert.deepEqual(await Promise.allSettled([first, second]), [
      { status: "rejected", reason: failure },
      { status: "rejected", reason: failure },
    ]);
    assert.equal(reads.begun(), 1);
  });

  test("is forgotten: the next request starts a new read, whose value is kept", async () => {
    const reads = heldReads<string>();
    const pool = cached(reads.load, MAX_AGE_MS, fakeClock().clock.now);
    const first = pool.get();
    await settle();
    reads.fail(0, new Error("the node hung up"));
    await assert.rejects(first, /^Error: the node hung up$/);
    const second = pool.get();
    await settle();
    assert.equal(reads.begun(), 2);
    reads.end(1, "b");
    assert.equal(await second, "b");
    assert.equal(await pool.get(), "b");
    assert.equal(reads.begun(), 2);
  });

  test("brings back no value that had run out", async () => {
    const reads = heldReads<string>();
    const time = fakeClock();
    const pool = cached(reads.load, MAX_AGE_MS, time.clock.now);
    const first = pool.get();
    await settle();
    reads.end(0, "a");
    await first;
    await time.advance(MAX_AGE_MS);
    const second = pool.get();
    await settle();
    reads.fail(1, new Error("the node hung up"));
    await assert.rejects(second, /^Error: the node hung up$/);
    const third = pool.get();
    await settle();
    assert.equal(reads.begun(), 3);
    reads.end(2, "c");
    assert.equal(await third, "c");
  });

  test("may be a read that throws outright, which fails like any other", async () => {
    let calls = 0;
    const pool = cached<string>(
      () => {
        calls += 1;
        if (calls === 1) {
          throw new Error("no endpoint is set");
        }
        return Promise.resolve("a");
      },
      MAX_AGE_MS,
      fakeClock().clock.now,
    );
    await assert.rejects(pool.get(), /^Error: no endpoint is set$/);
    assert.equal(await pool.get(), "a");
    assert.equal(calls, 2);
  });
});
