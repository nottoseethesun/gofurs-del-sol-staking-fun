/**
 * Tests of what the chain's past says of the pool
 * (`lib/staking/history.ts`): when its first transaction was, and how
 * many successful transactions named it on each UTC day.
 *
 * The pool's past is a list on a chain held in memory. The keeper
 * lists it once, a page at a time, back to the pool's first
 * transaction, then only what is new; it counts each transaction once;
 * a reading stands for a while; and one that fails is logged and
 * thrown, and counts nothing. How a list is read page by page is tested in
 * `chain-past-list.test.ts`. Which part of that past is final, and how
 * it is kept elsewhere and taken back, is tested in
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
import { PastListEndedError, RpcStoppedError } from "../lib/rpc/rpc-errors.ts";
import { createPoolHistory, dayOf } from "../lib/staking/history.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import { heldReads } from "./helpers/base-held-reads.ts";
import { noLog } from "./helpers/base-log.ts";
import type { FakeChain } from "./helpers/fake-chain.ts";
import { CLOCK_START, fakeClock, settle } from "./helpers/fake-clock.ts";
import { RETRY_MS, STANDS_MS, poolKeeper } from "./helpers/past-pool.ts";
import { listedAt, listedRun } from "./helpers/past-slots.ts";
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
 * Makes every list of the pool's past fail.
 *
 * @param chain - The chain.
 * @param failure - The failure, or its message; `null` to answer again.
 */
function failLists(chain: FakeChain, failure: Error | string | null): void {
  const error = typeof failure === "string" ? new Error(failure) : failure;
  chain.state.failure =
    error === null
      ? null
      : (method) => (method === "signatures" ? error : null);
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
    assert.equal(history.openedAt(), null);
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
    await history.catchUp(true);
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

  test("the pool opened at its oldest transaction, which is known once the reading is over", async () => {
    const { history } = poolKeeper([
      entry("b", utc(2026, 10, 1)),
      entry("a", utc(2026, 9, 28, 10)),
    ]);
    const reading = history.catchUp(true);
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
      firstTransaction: "a",
      maxPages: 3,
      cacheMs: STANDS_MS,
      retryMs: RETRY_MS,
      log: noLog(),
    });
    await history.catchUp(true);
    const activity = history.activity();
    assert.deepEqual(activity?.days, [{ day: "2026-09-28", transactions: 1 }]);
    assert.equal(activity?.complete, true);
    assert.equal(typeof activity?.readAt, "number");
  });

  test("a past longer than one list is read page after page, to its start", async () => {
    const { history, ranges } = poolKeeper([
      ...listedRun(3, "late", 5_000n, utc(2026, 10, 3)),
      ...listedRun(SIGNATURES_PER_READ, "mid", 4_000n, utc(2026, 10, 2)),
      ...listedRun(2, "early", 900n, utc(2026, 10, 1)),
    ]);
    await history.catchUp(true);
    assert.deepEqual(history.activity()?.days, [
      { day: "2026-10-01", transactions: 2 },
      { day: "2026-10-02", transactions: 1_000 },
      { day: "2026-10-03", transactions: 3 },
    ]);
    assert.equal(history.openedAt(), utc(2026, 10, 1));
    /*- The first page ends with the 997th of the middle day's. The
        second begins above that one's slot, and lists it again. */
    assert.deepEqual(ranges, [
      { before: null, until: null },
      { before: "mid-995", until: null },
    ]);
  });

  test("a page that ends inside a slot passes nothing over, though the next one comes from an endpoint with another order", async () => {
    const at = utc(2026, 10, 1);
    const top = listedRun(SIGNATURES_PER_READ - 1, "new", 5_000n, at);
    const one = listedAt(900n, "one", at);
    const other = listedAt(900n, "other", at);
    const start = listedAt(800n, "start", at);
    const { history, chain, put } = poolKeeper([...top, one, other, start]);
    /*- The first page ends with `one`. The endpoint that lists the
        second has `other` before it. */
    let lists = 0;
    chain.state.failure = (method) => {
      lists += method === "signatures" ? 1 : 0;
      if (lists === 2) {
        put([...top, other, one, start]);
      }
      return null;
    };
    await history.catchUp(true);
    assert.deepEqual(history.activity()?.days, [
      { day: "2026-10-01", transactions: SIGNATURES_PER_READ + 2 },
    ]);
    assert.equal(lists, 2);
  });

  test("a full page that ends with the pool's first transaction ends the list", async () => {
    const { history, ranges } = poolKeeper(
      listedRun(SIGNATURES_PER_READ, "tx", 5_000n, utc(2026, 10, 1)),
    );
    await history.catchUp(true);
    assert.equal(history.openedAt(), utc(2026, 10, 1));
    assert.equal(history.activity()?.complete, true);
    assert.deepEqual(ranges, [{ before: null, until: null }]);
  });

  test("a page that is short in the middle of the list ends nothing: the rest is listed too", async () => {
    const at = utc(2026, 10, 1);
    const all = listedRun(1_200, "tx", 5_000n, at);
    const pages: Array<string | null> = [];
    const history = createPoolHistory({
      /*- An endpoint that lists 700 at a time, and no more. */
      chain: {
        signatures: (_address, { before }) => {
          pages.push(before);
          const from =
            before === null
              ? 0
              : all.findIndex(({ signature }) => signature === before) + 1;
          return Promise.resolve(all.slice(from, from + 700));
        },
        tip: () => Promise.resolve({ slot: 6_000n, blockHeight: 0n }),
      },
      stakePool: dummyAddress(2),
      firstTransaction: "tx-1199",
      maxPages: 3,
      cacheMs: STANDS_MS,
      retryMs: RETRY_MS,
      log: noLog(),
      now: () => CLOCK_START,
    });
    await history.catchUp(true);
    assert.deepEqual(pages, [null, "tx-698"]);
    assert.deepEqual(history.activity()?.days, [
      { day: "2026-10-01", transactions: 1_200 },
    ]);
    assert.equal(history.activity()?.complete, true);
    assert.equal(history.openedAt(), at);
  });

  test("a past longer than the pages allowed is said in the log, and the pool's opening stays unknown", async () => {
    const { history, trouble } = poolKeeper(
      listedRun(2 * SIGNATURES_PER_READ, "tx", 5_000n, utc(2026, 10, 1)),
      { maxPages: 2 },
    );
    await history.catchUp(true);
    assert.deepEqual(trouble, [
      "[history] the pool's past is longer than 2 pages: when the pool " +
        "opened is not known, and the activity map starts where the " +
        "reading stopped",
    ]);
    assert.equal(history.openedAt(), null);
    assert.deepEqual(history.activity(), {
      days: [{ day: "2026-10-01", transactions: 1_999 }],
      from: "2026-10-01",
      to: "2026-10-07",
      complete: false,
      readAt: CLOCK_START,
    });
  });

  test("a list that ends before the pool's first transaction is a failure, and nothing of it is counted", async () => {
    const recent = [entry("c", utc(2026, 10, 2)), entry("b", utc(2026, 10, 1))];
    for (const [list, listed] of [
      [[], 0],
      [recent, 2],
    ] as const) {
      const { history, trouble } = poolKeeper(list, { first: "a" });
      const message =
        `the list of ${dummyAddress(2)} ended after ${listed} ` +
        "transactions, and does not hold its first";
      await assert.rejects(history.catchUp(true), { message });
      assert.deepEqual(trouble, [
        `[history] could not read the pool's past: ${message}`,
      ]);
      assert.equal(history.activity(), null);
      assert.equal(history.openedAt(), null);
    }
  });
});

describe("createPoolHistory: bringing the past up to date", () => {
  test("afterward only what is newer than the newest final transaction is listed", async () => {
    const old = [
      listedAt(20n, "b", utc(2026, 10, 1)),
      listedAt(10n, "a", utc(2026, 9, 28)),
    ];
    const { history, put, ranges } = poolKeeper(old);
    await history.catchUp(true);
    put([
      listedAt(40n, "d", utc(2026, 10, 5)),
      listedAt(30n, "c", utc(2026, 10, 1, 9)),
      ...old,
    ]);
    await history.catchUp(true);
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
    await history.catchUp(true);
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
        firstTransaction: "a",
        maxPages: 3,
        cacheMs: STANDS_MS,
        retryMs: RETRY_MS,
        log: noLog(),
        now: () => CLOCK_START,
      });
      await history.catchUp(true);
      await history.catchUp(true);
      assert.deepEqual(history.activity()?.days, [
        { day: "2026-09-28", transactions: 1 },
        { day: "2026-10-01", transactions: 1 },
      ]);
    }
  });

  test("after a list that lacked the pool's first transaction, a catch-up that lists it counts the whole past", async () => {
    const { history, put } = poolKeeper([], { first: "a" });
    await assert.rejects(history.catchUp(true));
    put([entry("a", utc(2026, 10, 1))]);
    await history.catchUp(true);
    assert.deepEqual(history.activity()?.days, [
      { day: "2026-10-01", transactions: 1 },
    ]);
    assert.equal(history.openedAt(), utc(2026, 10, 1));
  });

  test("more than 1,000 new transactions are listed page after page", async () => {
    const old = [entry("a", utc(2026, 9, 28))];
    const { history, put, ranges } = poolKeeper(old);
    await history.catchUp(true);
    put([
      ...listedRun(SIGNATURES_PER_READ + 1, "new", 5_000n, utc(2026, 10, 5)),
      ...old,
    ]);
    await history.catchUp(true);
    assert.deepEqual(ranges.slice(1), [
      { before: null, until: "a" },
      { before: "new-998", until: "a" },
    ]);
    assert.deepEqual(history.activity()?.days, [
      { day: "2026-09-28", transactions: 1 },
      { day: "2026-10-05", transactions: 1_001 },
    ]);
  });

  test("the map's last day and its time are those of the latest catch-up", async () => {
    const { history, clock } = poolKeeper([entry("a", utc(2026, 9, 28))]);
    await history.catchUp(true);
    await clock.advance(2 * DAY_MS);
    assert.equal(history.activity()?.to, "2026-10-07");
    await history.catchUp(true);
    const activity = history.activity();
    assert.equal(activity?.to, "2026-10-09");
    assert.equal(activity?.readAt, CLOCK_START + 2 * DAY_MS);
    assert.equal(activity?.from, "2026-09-28");
  });

  test("asks for a new reading, made while one is under way, share the one that follows it, which tells what landed meanwhile", async () => {
    const lists = heldReads<ReadonlyArray<SignatureInfo>>();
    const { clock, advance } = fakeClock();
    const history = createPoolHistory({
      chain: {
        signatures: lists.load,
        tip: () => Promise.resolve({ slot: 1_000n, blockHeight: 0n }),
      },
      stakePool: dummyAddress(2),
      firstTransaction: "a",
      maxPages: 3,
      cacheMs: STANDS_MS,
      retryMs: RETRY_MS,
      log: noLog(),
      now: clock.now,
    });
    const first = history.catchUp(true);
    await settle();
    /*- The list is made. Then "b" lands, and two requests ask. */
    await advance(5_000);
    const later = [history.catchUp(true), history.catchUp(true)];
    assert.equal(history.openedAt(), null);
    lists.end(0, [entry("a", utc(2026, 9, 28))]);
    await first;
    assert.deepEqual(history.activity()?.days, [
      { day: "2026-09-28", transactions: 1 },
    ]);
    /*- As of when it began: what landed since can be missing. */
    assert.equal(history.activity()?.readAt, CLOCK_START);
    await settle();
    assert.equal(lists.begun(), 2);
    lists.end(1, [entry("b", utc(2026, 10, 7))]);
    await Promise.all(later);
    assert.equal(lists.begun(), 2);
    assert.deepEqual(history.activity()?.days, [
      { day: "2026-09-28", transactions: 1 },
      { day: "2026-10-07", transactions: 1 },
    ]);
    assert.equal(history.activity()?.readAt, CLOCK_START + 5_000);
  });

  test("a reading stands for its time for whoever does not ask for a new one, and is made again after it", async () => {
    const { history, clock, ranges } = poolKeeper([
      entry("a", utc(2026, 9, 28)),
    ]);
    await Promise.all([history.catchUp(false), history.catchUp(false)]);
    assert.equal(ranges.length, 1, "asks that come together share one");
    await clock.advance(STANDS_MS - 1);
    await history.catchUp(false);
    assert.equal(ranges.length, 1);
    await clock.advance(1);
    await history.catchUp(false);
    assert.equal(ranges.length, 2);
    await history.catchUp(true);
    assert.equal(ranges.length, 3);
  });
});

describe("createPoolHistory: a read that fails", () => {
  test("a failure is logged, and thrown to whoever asked, and nothing is known yet", async () => {
    const { history, chain, logs } = poolKeeper([entry("a", utc(2026, 9, 28))]);
    failLists(chain, "the endpoint is down");
    await assert.rejects(history.catchUp(true), {
      message: "the endpoint is down",
    });
    assert.deepEqual(logs, [
      "[history] could not read the pool's past: the endpoint is down",
    ]);
    assert.equal(history.activity(), null);
    assert.equal(history.openedAt(), null);
  });

  test("a failure that repeats is logged once, and again after a read succeeded", async () => {
    const { history, chain, trouble } = poolKeeper([
      entry("a", utc(2026, 9, 28)),
    ]);
    failLists(chain, "down");
    await assert.rejects(history.catchUp(true));
    await assert.rejects(history.catchUp(true));
    assert.equal(trouble.length, 1);
    failLists(chain, "still down, differently");
    await assert.rejects(history.catchUp(true));
    assert.deepEqual(trouble.slice(1), [
      "[history] could not read the pool's past: still down, differently",
    ]);
    failLists(chain, null);
    await history.catchUp(true);
    failLists(chain, "still down, differently");
    await assert.rejects(history.catchUp(true));
    assert.equal(trouble.length, 3);
  });

  test("a read that ended with the app or with its request is no trouble: the log warns of nothing", async () => {
    for (const ended of [new RpcStoppedError(), new PastListEndedError()]) {
      const { history, chain, logs } = poolKeeper([
        entry("a", utc(2026, 9, 28)),
      ]);
      failLists(chain, ended);
      await assert.rejects(history.catchUp(true), ended);
      assert.deepEqual(logs, [], ended.name);
      assert.equal(history.activity(), null);
    }
  });

  test("a read that fails part of the way counts nothing, and the next one reads the whole list", async () => {
    const { history, chain, ranges, logs } = poolKeeper(
      [
        ...listedRun(SIGNATURES_PER_READ, "late", 5_000n, utc(2026, 10, 2)),
        ...listedRun(2, "early", 900n, utc(2026, 10, 1)),
      ],
      { finalSlot: 6_000n },
    );
    let lists = 0;
    chain.state.failure = (method) => {
      lists += method === "signatures" ? 1 : 0;
      return method === "signatures" && lists === 2
        ? new Error("cut off")
        : null;
    };
    await assert.rejects(history.catchUp(true), { message: "cut off" });
    assert.deepEqual(logs, [
      "[history] could not read the pool's past: cut off",
    ]);
    assert.equal(history.activity(), null);
    await history.catchUp(true);
    assert.deepEqual(ranges, [
      { before: null, until: null },
      { before: "late-998", until: null },
      { before: null, until: null },
      { before: "late-998", until: null },
    ]);
    assert.deepEqual(history.activity()?.days, [
      { day: "2026-10-01", transactions: 2 },
      { day: "2026-10-02", transactions: 1_000 },
    ]);
    assert.equal(history.activity()?.complete, true);
    assert.equal(history.openedAt(), utc(2026, 10, 1));
  });

  test("after a reading failed, whoever does not ask for a new one is told the same until the configured time has passed", async () => {
    const { history, chain, clock, ranges } = poolKeeper([
      entry("a", utc(2026, 9, 28)),
    ]);
    failLists(chain, "down");
    await assert.rejects(history.catchUp(false), { message: "down" });
    assert.equal(ranges.length, 1);
    failLists(chain, null);
    await clock.advance(RETRY_MS - 1);
    await assert.rejects(history.catchUp(false), { message: "down" });
    assert.equal(ranges.length, 1);
    await clock.advance(1);
    await history.catchUp(false);
    assert.equal(ranges.length, 2);
    assert.equal(history.openedAt(), utc(2026, 9, 28));
  });

  test("a new reading, asked for right after one that failed, is made at once", async () => {
    const { history, chain } = poolKeeper([entry("a", utc(2026, 9, 28))]);
    failLists(chain, "down");
    await assert.rejects(history.catchUp(true), { message: "down" });
    failLists(chain, null);
    await history.catchUp(true);
    assert.equal(history.openedAt(), utc(2026, 9, 28));
    /*- And the failure is forgotten. */
    await history.catchUp(false);
  });

  test("what was read before a failure is still known", async () => {
    const { history, chain } = poolKeeper([entry("a", utc(2026, 9, 28))]);
    await history.catchUp(true);
    const before = history.activity();
    failLists(chain, "down");
    await assert.rejects(history.catchUp(true));
    assert.deepEqual(history.activity(), before);
  });
});
