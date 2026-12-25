/**
 * Tests of what the chain's past says of the pool
 * (`lib/staking/history.ts`): when its first transaction was, and how
 * many successful transactions named it on each UTC day.
 *
 * The pool's past is a list on a chain held in memory. The keeper
 * lists it once, a page at a time, then only what is new; it counts
 * each transaction once; and a read that fails is logged, never
 * thrown, and taken up again where it stopped. Which part of that past
 * is final, and how it is kept elsewhere and taken back, is tested in
 * `pool-history-kept.test.ts`.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  SIGNATURES_PER_READ,
  type SignatureInfo,
} from "../lib/chain/chain-client.ts";
import { createPoolHistory, dayOf } from "../lib/staking/history.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import type { FakeChain } from "./helpers/fake-chain.ts";
import { CLOCK_START, settle } from "./helpers/fake-clock.ts";
import { RETRY_MS, poolKeeper } from "./helpers/past-pool.ts";
import { listedEntries } from "./helpers/service-past.ts";
import { utcSeconds as utc } from "./helpers/service-world.ts";

/** Milliseconds in a day. */
const DAY_MS = 86_400_000;

/**
 * One transaction in the list of the pool's past. Its slot is below
 * the newest final slot of these tests, which is 1,000.
 *
 * @param signature - Its signature: any name a test tells it by.
 * @param blockTime - When its block was made; `null` when unknown.
 * @param failed - Whether it failed.
 * @returns The entry.
 */
function entry(
  signature: string,
  blockTime: bigint | null,
  failed = false,
): SignatureInfo {
  return { signature, slot: 1n, blockTime, failed };
}

/**
 * Makes every list of the pool's past fail with one message.
 *
 * @param chain - The chain.
 * @param message - The failure's message; `null` to answer again.
 */
function failLists(chain: FakeChain, message: string | null): void {
  chain.state.failure =
    message === null
      ? null
      : (method) => (method === "signatures" ? new Error(message) : null);
}

describe("dayOf", () => {
  test("a moment is named by its day in UTC", () => {
    assert.equal(dayOf(0n), "1970-01-01");
    assert.equal(dayOf(utc(2026, 12, 25, 17, 26)), "2026-12-25");
    assert.equal(dayOf(utc(2026, 12, 31, 23, 59, 59)), "2026-12-31");
    assert.equal(dayOf(utc(2026, 12, 31, 23, 59, 59) + 1n), "2027-01-01");
    assert.equal(dayOf(utc(2028, 2, 29, 12)), "2028-02-29");
  });
});

describe("createPoolHistory: the first reading", () => {
  test("nothing is read, and nothing is known, until the keeper is asked", async () => {
    const { history, asked } = poolKeeper([entry("a", utc(2026, 9, 28))]);
    await settle();
    assert.deepEqual(asked, []);
    assert.equal(history.activity(), null);
    await history.settled();
  });

  test("successful transactions are counted under their UTC day", async () => {
    const { history } = poolKeeper([
      entry("f", utc(2026, 10, 2)),
      entry("e", utc(2026, 10, 1, 23, 59, 59)),
      entry("d", utc(2026, 10, 1, 8), true),
      entry("c", utc(2026, 10, 1, 0, 0, 1)),
      entry("b", null),
      entry("a", utc(2026, 9, 28, 10)),
    ]);
    await history.catchUp();
    assert.deepEqual(history.activity(), {
      days: [
        { day: "2026-09-28", transactions: 1 },
        { day: "2026-10-01", transactions: 2 },
        { day: "2026-10-02", transactions: 1 },
      ],
      from: "2026-09-28",
      /*- The fake clock reads 2026-10-07 12:00 UTC. */
      to: "2026-10-07",
      complete: true,
      readAt: CLOCK_START,
    });
  });

  test("the pool opened at its oldest transaction, and asking when never waits", async () => {
    const { history } = poolKeeper([
      entry("b", utc(2026, 10, 1)),
      entry("a", utc(2026, 9, 28, 10)),
    ]);
    const reading = history.catchUp();
    /*- The reading is under way: the answer is what is known so far. */
    assert.equal(history.openedAt(), null);
    await reading;
    assert.equal(history.openedAt(), utc(2026, 9, 28, 10));
  });

  test("a keeper handed no clock reads the computer's own", async () => {
    const all = [entry("a", utc(2026, 9, 28))];
    const history = createPoolHistory({
      chain: {
        signatures: () => Promise.resolve(all),
        tip: () => Promise.resolve({ slot: 1_000n, blockHeight: 0n }),
      },
      stakePool: dummyAddress(2),
      maxPages: 3,
      retryMs: RETRY_MS,
      log: () => undefined,
    });
    await history.catchUp();
    const activity = history.activity();
    assert.deepEqual(activity?.days, [{ day: "2026-09-28", transactions: 1 }]);
    assert.equal(activity?.complete, true);
    assert.equal(typeof activity?.readAt, "number");
  });

  test("a past longer than one list is read page after page, to its start", async () => {
    const { history, ranges } = poolKeeper([
      ...listedEntries(3, "late", utc(2026, 10, 3)),
      ...listedEntries(SIGNATURES_PER_READ, "mid", utc(2026, 10, 2)),
      ...listedEntries(2, "early", utc(2026, 10, 1)),
    ]);
    await history.catchUp();
    assert.deepEqual(history.activity()?.days, [
      { day: "2026-10-01", transactions: 2 },
      { day: "2026-10-02", transactions: 1_000 },
      { day: "2026-10-03", transactions: 3 },
    ]);
    assert.equal(history.openedAt(), utc(2026, 10, 1));
    /*- The first page ends with the 997th of the middle day's. */
    assert.deepEqual(ranges, [
      { before: null, until: null },
      { before: "mid-996", until: null },
    ]);
  });

  test("a past of exactly 1,000 is asked once more, to learn that it has ended", async () => {
    const { history, ranges } = poolKeeper(
      listedEntries(SIGNATURES_PER_READ, "tx", utc(2026, 10, 1)),
    );
    await history.catchUp();
    assert.equal(history.openedAt(), utc(2026, 10, 1));
    assert.equal(history.activity()?.complete, true);
    assert.deepEqual(ranges, [
      { before: null, until: null },
      { before: "tx-999", until: null },
    ]);
  });

  test("a past longer than the pages allowed is said in the log, and the pool's opening stays unknown", async () => {
    const { history, ranges, logs } = poolKeeper(
      listedEntries(2 * SIGNATURES_PER_READ + 1, "tx", utc(2026, 10, 1)),
      { maxPages: 2 },
    );
    await history.catchUp();
    assert.deepEqual(logs, [
      "[history] the pool's past is longer than 2 pages: when the pool " +
        "opened is not known, and the activity map starts where the " +
        "reading stopped",
    ]);
    assert.equal(history.openedAt(), null);
    assert.deepEqual(history.activity(), {
      days: [{ day: "2026-10-01", transactions: 2_000 }],
      from: "2026-10-01",
      to: "2026-10-07",
      complete: false,
      readAt: CLOCK_START,
    });
    /*- Asking when the pool opened starts no further reading. */
    await settle();
    await history.settled();
    assert.equal(ranges.length, 2);
  });

  test("a pool with no transaction has an empty map of today, and no opening", async () => {
    const { history, ranges } = poolKeeper([]);
    await history.catchUp();
    assert.deepEqual(history.activity(), {
      days: [],
      from: "2026-10-07",
      to: "2026-10-07",
      complete: true,
      readAt: CLOCK_START,
    });
    assert.equal(history.openedAt(), null);
    await history.settled();
    assert.equal(ranges.length, 1);
  });
});

describe("createPoolHistory: bringing the past up to date", () => {
  test("afterward only what is newer than the newest transaction kept is listed", async () => {
    const old = [entry("b", utc(2026, 10, 1)), entry("a", utc(2026, 9, 28))];
    const { history, put, ranges } = poolKeeper(old);
    await history.catchUp();
    put([
      entry("d", utc(2026, 10, 5)),
      entry("c", utc(2026, 10, 1, 9)),
      ...old,
    ]);
    await history.catchUp();
    assert.deepEqual(ranges, [
      { before: null, until: null },
      { before: null, until: "b" },
    ]);
    assert.deepEqual(history.activity()?.days, [
      { day: "2026-09-28", transactions: 1 },
      { day: "2026-10-01", transactions: 2 },
      { day: "2026-10-05", transactions: 1 },
    ]);
    /*- The next catch-up lists what is newer than `d`. */
    await history.catchUp();
    assert.deepEqual(ranges.at(-1), { before: null, until: "d" });
  });

  test("a transaction is counted once, whatever a list repeats", async () => {
    const all = [entry("b", utc(2026, 10, 1)), entry("a", utc(2026, 9, 28))];
    /*- Once with neither of the two final, since their slot is 1, and
        once with both. */
    for (const finalSlot of [0n, 1_000n]) {
      const history = createPoolHistory({
        /*- An endpoint that ignores the bounds, and lists everything. */
        chain: {
          signatures: () => Promise.resolve(all),
          tip: () => Promise.resolve({ slot: finalSlot, blockHeight: 0n }),
        },
        stakePool: dummyAddress(2),
        maxPages: 3,
        retryMs: RETRY_MS,
        log: () => undefined,
        now: () => CLOCK_START,
      });
      await history.catchUp();
      await history.catchUp();
      assert.deepEqual(history.activity()?.days, [
        { day: "2026-09-28", transactions: 1 },
        { day: "2026-10-01", transactions: 1 },
      ]);
    }
  });

  test("a pool that had no transaction when it was first read has its first one counted by a later catch-up", async () => {
    const { history, put } = poolKeeper([]);
    await history.catchUp();
    put([entry("a", utc(2026, 10, 1))]);
    await history.catchUp();
    assert.deepEqual(history.activity()?.days, [
      { day: "2026-10-01", transactions: 1 },
    ]);
    assert.equal(history.openedAt(), utc(2026, 10, 1));
  });

  test("more than 1,000 new transactions are listed page after page", async () => {
    const old = [entry("a", utc(2026, 9, 28))];
    const { history, put, ranges } = poolKeeper(old);
    await history.catchUp();
    put([
      ...listedEntries(SIGNATURES_PER_READ + 1, "new", utc(2026, 10, 5)),
      ...old,
    ]);
    await history.catchUp();
    assert.deepEqual(ranges.slice(1), [
      { before: null, until: "a" },
      { before: "new-999", until: "a" },
    ]);
    assert.deepEqual(history.activity()?.days, [
      { day: "2026-09-28", transactions: 1 },
      { day: "2026-10-05", transactions: 1_001 },
    ]);
  });

  test("the map's last day and its time are those of the latest catch-up", async () => {
    const { history, clock } = poolKeeper([entry("a", utc(2026, 9, 28))]);
    await history.catchUp();
    await clock.advance(2 * DAY_MS);
    assert.equal(history.activity()?.to, "2026-10-07");
    await history.catchUp();
    const activity = history.activity();
    assert.equal(activity?.to, "2026-10-09");
    assert.equal(activity?.readAt, CLOCK_START + 2 * DAY_MS);
    assert.equal(activity?.from, "2026-09-28");
  });

  test("calls made while a reading is under way share it", async () => {
    const { history, ranges } = poolKeeper([entry("a", utc(2026, 9, 28))]);
    const first = history.catchUp();
    const second = history.catchUp();
    assert.equal(history.openedAt(), null);
    await Promise.all([first, second, history.settled()]);
    assert.equal(ranges.length, 1);
    assert.equal(history.openedAt(), utc(2026, 9, 28));
  });
});

describe("createPoolHistory: a read that fails", () => {
  test("a failure is logged and never thrown, and nothing is known yet", async () => {
    const { history, chain, logs } = poolKeeper([entry("a", utc(2026, 9, 28))]);
    failLists(chain, "the endpoint is down");
    await history.catchUp();
    assert.deepEqual(logs, [
      "[history] could not read the pool's past: the endpoint is down",
    ]);
    assert.equal(history.activity(), null);
    assert.equal(history.openedAt(), null);
  });

  test("a failure that repeats is logged once, and again after a read succeeded", async () => {
    const { history, chain, logs } = poolKeeper([entry("a", utc(2026, 9, 28))]);
    failLists(chain, "down");
    await history.catchUp();
    await history.catchUp();
    assert.equal(logs.length, 1);
    failLists(chain, "still down, differently");
    await history.catchUp();
    assert.deepEqual(logs.slice(1), [
      "[history] could not read the pool's past: still down, differently",
    ]);
    failLists(chain, null);
    await history.catchUp();
    failLists(chain, "still down, differently");
    await history.catchUp();
    assert.equal(logs.length, 3);
  });

  test("a read that fails part of the way goes on from where it stopped, and counts no page twice", async () => {
    const { history, chain, ranges, logs } = poolKeeper([
      ...listedEntries(SIGNATURES_PER_READ, "late", utc(2026, 10, 2)),
      ...listedEntries(2, "early", utc(2026, 10, 1)),
    ]);
    let lists = 0;
    chain.state.failure = (method) => {
      lists += method === "signatures" ? 1 : 0;
      return method === "signatures" && lists === 2
        ? new Error("cut off")
        : null;
    };
    await history.catchUp();
    assert.deepEqual(logs, [
      "[history] could not read the pool's past: cut off",
    ]);
    assert.equal(history.activity(), null);
    await history.catchUp();
    assert.deepEqual(ranges, [
      { before: null, until: null },
      { before: "late-999", until: null },
      { before: null, until: "late-0" },
      { before: "late-999", until: null },
    ]);
    assert.deepEqual(history.activity()?.days, [
      { day: "2026-10-01", transactions: 2 },
      { day: "2026-10-02", transactions: 1_000 },
    ]);
    assert.equal(history.activity()?.complete, true);
    assert.equal(history.openedAt(), utc(2026, 10, 1));
  });

  test("after a first reading failed, asking when the pool opened goes on with it once the configured time has passed", async () => {
    const { history, chain, clock, ranges } = poolKeeper([
      entry("a", utc(2026, 9, 28)),
    ]);
    failLists(chain, "down");
    await history.catchUp();
    assert.equal(ranges.length, 1);
    failLists(chain, null);
    await clock.advance(RETRY_MS - 1);
    assert.equal(history.openedAt(), null);
    await settle();
    await history.settled();
    assert.equal(ranges.length, 1);
    await clock.advance(1);
    /*- This ask starts the reading and does not wait for it. */
    assert.equal(history.openedAt(), null);
    await history.settled();
    assert.equal(ranges.length, 2);
    assert.equal(history.openedAt(), utc(2026, 9, 28));
  });
});
