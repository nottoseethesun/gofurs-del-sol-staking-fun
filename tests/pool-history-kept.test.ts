/**
 * Tests of the final part of the pool's past, which can be kept
 * elsewhere and taken back (`lib/staking/history.ts`: `kept` and
 * `seed`), and of when the pool's past is read at all.
 *
 * A transaction in a slot the network has made final can no longer
 * change. The keeper asks for the newest final slot before it lists
 * anything. A transaction at or below that slot is kept. A newer one
 * is counted in the activity map alone, until its slot is final too.
 * How far the list was taken for good is an edge
 * (`lib/chain/edge.ts`): the newest final slot taken, and the
 * transactions taken in it.
 *
 * The pool's past is a list on a chain held in memory, each
 * transaction in a slot the test states.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { SIGNATURES_PER_READ } from "../lib/chain/chain-client.ts";
import {
  createPoolHistory,
  type HistoryReader,
  type PoolPast,
} from "../lib/staking/history.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import { noLog } from "./helpers/base-log.ts";
import { CLOCK_START, settle } from "./helpers/fake-clock.ts";
import { RETRY_MS, poolKeeper } from "./helpers/past-pool.ts";
import { listedAt as at, listedRun } from "./helpers/past-slots.ts";
import { utcSeconds as utc } from "./helpers/service-world.ts";

/** Milliseconds in a day. */
const DAY_MS = 86_400_000;

/**
 * A pool's past of five transactions, newest first. With slot 2,500
 * the newest final one, `a`, `b` and `c` are final, and `d` and `e`
 * are not.
 */
const FIVE = [
  at(5_000n, "e", utc(2026, 10, 3, 12)),
  at(4_000n, "d", utc(2026, 10, 2, 18)),
  at(2_000n, "c", utc(2026, 10, 2, 9)),
  at(2_000n, "b", utc(2026, 10, 2, 9)),
  at(1_000n, "a", utc(2026, 10, 1)),
];

/** Each day of {@link FIVE}, with all five counted. */
const FIVE_DAYS = [
  { day: "2026-10-01", transactions: 1 },
  { day: "2026-10-02", transactions: 3 },
  { day: "2026-10-03", transactions: 1 },
];

/**
 * The final part of a pool's past, as it was kept elsewhere on
 * 2026-10-04 at 12:00 UTC: six transactions on two days, the newest of
 * them `s`, in slot 2,000.
 */
const PAST: PoolPast = {
  edge: { slot: 2_000n, signatures: ["s"] },
  openedAt: utc(2026, 9, 28, 10),
  days: [
    { day: "2026-09-28", transactions: 4 },
    { day: "2026-10-01", transactions: 2 },
  ],
  readAt: CLOCK_START - 3 * DAY_MS,
};

describe("createPoolHistory: what is final", () => {
  test("the newest final slot is asked for before each reading lists anything", async () => {
    const { history, asked } = poolKeeper(FIVE, { finalSlot: 2_500n });
    await history.catchUp();
    assert.deepEqual(asked, ["tip finalized", "signatures"]);
    await history.catchUp();
    assert.deepEqual(asked.slice(2), ["tip finalized", "signatures"]);
  });

  test("a transaction above the final slot is counted in the map, and left out of what is kept", async () => {
    const { history } = poolKeeper(FIVE, { finalSlot: 2_500n });
    await history.catchUp();
    assert.deepEqual(history.activity()?.days, FIVE_DAYS);
    /*- `b` and `c` share the newest final slot, so the edge names
        both. The third day has no final transaction, and is left
        out. */
    assert.deepEqual(history.kept(), {
      edge: { slot: 2_000n, signatures: ["c", "b"] },
      openedAt: utc(2026, 10, 1),
      days: [
        { day: "2026-10-01", transactions: 1 },
        { day: "2026-10-02", transactions: 2 },
      ],
      readAt: CLOCK_START,
    });
  });

  test("once the final slot has passed a transaction it is kept too, and counted once", async () => {
    const keeper = poolKeeper(FIVE, { finalSlot: 2_500n });
    const { history } = keeper;
    await history.catchUp();
    keeper.makeFinal(4_500n);
    await keeper.clock.advance(60_000);
    await history.catchUp();
    assert.deepEqual(history.kept(), {
      edge: { slot: 4_000n, signatures: ["d"] },
      openedAt: utc(2026, 10, 1),
      days: [
        { day: "2026-10-01", transactions: 1 },
        { day: "2026-10-02", transactions: 3 },
      ],
      readAt: CLOCK_START + 60_000,
    });
    keeper.makeFinal(5_500n);
    await history.catchUp();
    assert.deepEqual(history.kept()?.edge, {
      slot: 5_000n,
      signatures: ["e"],
    });
    /*- All five are kept now, and the map counts each once still. */
    assert.deepEqual(history.kept()?.days, FIVE_DAYS);
    assert.deepEqual(history.activity()?.days, FIVE_DAYS);
  });

  test("a transaction an endpoint lists again at each reading is counted once, before its slot is final and after", async () => {
    let finalSlot = 2_500n;
    const history = createPoolHistory({
      /*- An endpoint that ignores where to stop, and lists everything. */
      chain: {
        tip: () => Promise.resolve({ slot: finalSlot, blockHeight: 0n }),
        signatures: () => Promise.resolve(FIVE),
      },
      stakePool: dummyAddress(2),
      firstTransaction: "a",
      maxPages: 3,
      retryMs: RETRY_MS,
      log: noLog(),
      now: () => CLOCK_START,
    });
    await history.catchUp();
    await history.catchUp();
    assert.deepEqual(history.activity()?.days, FIVE_DAYS);
    assert.deepEqual(history.kept()?.days, [
      { day: "2026-10-01", transactions: 1 },
      { day: "2026-10-02", transactions: 2 },
    ]);
    finalSlot = 5_500n;
    await history.catchUp();
    assert.deepEqual(history.activity()?.days, FIVE_DAYS);
    assert.deepEqual(history.kept()?.days, FIVE_DAYS);
    assert.deepEqual(history.kept()?.edge, {
      slot: 5_000n,
      signatures: ["e"],
    });
  });

  test("a transaction that shows up later in a slot already listed is counted, wherever in the slot it is listed", async () => {
    const at5000 = (signature: string) =>
      at(5_000n, signature, utc(2026, 10, 3));
    const old = [at(2_000n, "old", utc(2026, 10, 1))];
    const first = at5000("first");
    for (const whole of [
      [at5000("second"), first],
      [first, at5000("second")],
    ]) {
      const keeper = poolKeeper([first, ...old], { finalSlot: 2_500n });
      const { history } = keeper;
      await history.catchUp();
      /*- An endpoint told of the slot before it had the whole of it. */
      keeper.put([...whole, ...old]);
      await history.catchUp();
      assert.deepEqual(history.activity()?.days, [
        { day: "2026-10-01", transactions: 1 },
        { day: "2026-10-03", transactions: 2 },
      ]);
      keeper.makeFinal(5_500n);
      await history.catchUp();
      /*- As the endpoint lists them, so that the next list stops at
          the first of them. */
      assert.deepEqual(history.kept()?.edge, {
        slot: 5_000n,
        signatures: whole.map(({ signature }) => signature),
      });
    }
  });

  test("what the network made final while the lists were read is not kept by that reading", async () => {
    let finalSlot = 1_500n;
    const reader: HistoryReader = {
      tip: () => Promise.resolve({ slot: finalSlot, blockHeight: 0n }),
      signatures: (_address, range) => {
        /*- The network goes on while the list is read. */
        finalSlot = 2_500n;
        return Promise.resolve(FIVE.slice(2, range.until === "a" ? 4 : 5));
      },
    };
    const history = createPoolHistory({
      chain: reader,
      stakePool: dummyAddress(2),
      firstTransaction: "a",
      maxPages: 3,
      retryMs: RETRY_MS,
      log: noLog(),
      now: () => CLOCK_START,
    });
    await history.catchUp();
    assert.deepEqual(history.kept()?.edge, {
      slot: 1_000n,
      signatures: ["a"],
    });
    await history.catchUp();
    assert.deepEqual(history.kept()?.edge, {
      slot: 2_000n,
      signatures: ["c", "b"],
    });
  });

  test("nothing is kept before the list reaches back to the pool's first transaction", async () => {
    const { history } = poolKeeper(
      listedRun(SIGNATURES_PER_READ + 1, "tx", 5_000n, utc(2026, 10, 1)),
      { maxPages: 1, finalSlot: 9_000n },
    );
    assert.equal(history.kept(), null);
    await history.catchUp();
    assert.equal(history.activity()?.complete, false);
    assert.equal(history.kept(), null);
  });

  test("nothing is kept while no transaction is final", async () => {
    const { history } = poolKeeper(FIVE.slice(0, 2), { finalSlot: 2_500n });
    await history.catchUp();
    assert.equal(history.activity()?.complete, true);
    assert.equal(history.kept(), null);
  });

  test("a failed transaction is taken, and not counted", async () => {
    const { history } = poolKeeper(
      [
        at(3_000n, "refused", utc(2026, 10, 2), true),
        at(1_000n, "a", utc(2026, 10, 1)),
      ],
      { finalSlot: 3_500n },
    );
    await history.catchUp();
    assert.deepEqual(history.kept(), {
      edge: { slot: 3_000n, signatures: ["refused"] },
      openedAt: utc(2026, 10, 1),
      days: [{ day: "2026-10-01", transactions: 1 }],
      readAt: CLOCK_START,
    });
  });

  test("nothing is kept while the pool's first transaction has no time, and all of it once a reading gives it", async () => {
    const b = at(2_000n, "b", utc(2026, 10, 2));
    const { history, put } = poolKeeper([b, at(1_000n, "a", null)], {
      finalSlot: 2_500n,
    });
    await history.catchUp();
    assert.equal(history.openedAt(), null);
    assert.deepEqual(history.activity()?.days, [
      { day: "2026-10-02", transactions: 1 },
    ]);
    assert.equal(history.kept(), null);
    put([b, at(1_000n, "a", utc(2026, 10, 1))]);
    await history.catchUp();
    assert.deepEqual(history.kept(), {
      edge: { slot: 2_000n, signatures: ["b"] },
      openedAt: utc(2026, 10, 1),
      days: [
        { day: "2026-10-01", transactions: 1 },
        { day: "2026-10-02", transactions: 1 },
      ],
      readAt: CLOCK_START,
    });
  });
});

describe("createPoolHistory: a past kept elsewhere", () => {
  test("a keeper that has read nothing takes a kept past, and gives it out as it took it", () => {
    const { history, asked } = poolKeeper([]);
    assert.equal(history.seed(PAST), true);
    assert.deepEqual(history.kept(), PAST);
    assert.equal(history.openedAt(), utc(2026, 9, 28, 10));
    assert.deepEqual(history.activity(), {
      days: PAST.days,
      from: "2026-09-28",
      to: "2026-10-04",
      complete: true,
      readAt: PAST.readAt,
    });
    assert.deepEqual(asked, []);
  });

  test("after a kept past was taken, only what is newer than its edge is listed", async () => {
    const { history, asked, ranges } = poolKeeper(
      [
        at(4_000n, "n2", utc(2026, 10, 5, 8)),
        at(3_000n, "n1", utc(2026, 10, 1, 20)),
        at(2_000n, "s", utc(2026, 10, 1, 9)),
        at(1_000n, "old", utc(2026, 9, 28, 10)),
      ],
      { finalSlot: 3_500n },
    );
    assert.equal(history.seed(PAST), true);
    await history.catchUp();
    /*- One list, which stops at the edge's transaction. No page
        further back is asked for. */
    assert.deepEqual(asked, ["tip finalized", "signatures"]);
    assert.deepEqual(ranges, [{ before: null, until: "s" }]);
    assert.equal(history.openedAt(), utc(2026, 9, 28, 10));
    /*- The kept days, with `n1` on the second and `n2` on a third. */
    assert.deepEqual(history.activity(), {
      days: [
        { day: "2026-09-28", transactions: 4 },
        { day: "2026-10-01", transactions: 3 },
        { day: "2026-10-05", transactions: 1 },
      ],
      from: "2026-09-28",
      to: "2026-10-07",
      complete: true,
      readAt: CLOCK_START,
    });
    /*- Of the two, `n1` alone is final. */
    assert.deepEqual(history.kept(), {
      edge: { slot: 3_000n, signatures: ["n1"] },
      openedAt: utc(2026, 9, 28, 10),
      days: [
        { day: "2026-09-28", transactions: 4 },
        { day: "2026-10-01", transactions: 3 },
      ],
      readAt: CLOCK_START,
    });
  });

  test("an endpoint that does not know the edge's transaction lists on, and the list ends at the first transaction below the edge", async () => {
    const { history, ranges } = poolKeeper(
      [
        at(3_000n, "n1", utc(2026, 10, 2)),
        ...listedRun(1_500, "old", 1_900n, utc(2026, 9, 28, 10)),
      ],
      { finalSlot: 3_500n },
    );
    const edge = { slot: 2_000n, signatures: ["not on this endpoint"] };
    assert.equal(history.seed({ ...PAST, edge }), true);
    await history.catchUp();
    /*- The first page holds `n1` and 999 transactions below the edge.
        The 501 after them are not asked for. */
    assert.deepEqual(ranges, [{ before: null, until: "not on this endpoint" }]);
    assert.deepEqual(history.activity()?.days, [
      { day: "2026-09-28", transactions: 4 },
      { day: "2026-10-01", transactions: 2 },
      { day: "2026-10-02", transactions: 1 },
    ]);
    assert.deepEqual(history.kept()?.edge, {
      slot: 3_000n,
      signatures: ["n1"],
    });
  });

  test("a transaction the edge names is not counted again, and another of its slot is", async () => {
    const { history } = poolKeeper(
      [
        at(3_000n, "n1", utc(2026, 10, 2)),
        at(2_000n, "x", utc(2026, 10, 1, 9)),
        at(2_000n, "s2", utc(2026, 10, 1, 9)),
        at(1_000n, "old", utc(2026, 9, 28, 10)),
      ],
      { finalSlot: 2_500n },
    );
    /*- The edge names two transactions of slot 2,000. This endpoint
        has no record of the first, so it lists on. It lists a third of
        that slot, `x`, which the edge does not name. */
    const edge = { slot: 2_000n, signatures: ["s1", "s2"] };
    assert.equal(history.seed({ ...PAST, edge }), true);
    await history.catchUp();
    assert.deepEqual(history.activity()?.days, [
      { day: "2026-09-28", transactions: 4 },
      { day: "2026-10-01", transactions: 3 },
      { day: "2026-10-02", transactions: 1 },
    ]);
    /*- `n1` is not final yet. `x` is, and joins the edge's slot. */
    assert.deepEqual(history.kept(), {
      edge: { slot: 2_000n, signatures: ["s1", "s2", "x"] },
      openedAt: utc(2026, 9, 28, 10),
      days: [
        { day: "2026-09-28", transactions: 4 },
        { day: "2026-10-01", transactions: 3 },
      ],
      readAt: CLOCK_START,
    });
  });

  test("a kept past that reaches no further than what the keeper read itself is not taken", async () => {
    const { history } = poolKeeper(FIVE, { finalSlot: 2_500n });
    await history.catchUp();
    const read = history.kept();
    assert.deepEqual(read?.edge, { slot: 2_000n, signatures: ["c", "b"] });
    for (const edge of [
      { slot: 2_000n, signatures: ["s", "t"] },
      { slot: 2_000n, signatures: ["s"] },
      { slot: 1_999n, signatures: ["s", "t", "u"] },
    ]) {
      assert.equal(history.seed({ ...PAST, edge }), false);
    }
    assert.deepEqual(history.kept(), read);
    assert.deepEqual(history.activity()?.days, FIVE_DAYS);
  });

  test("a kept past that reaches further than what the keeper holds is taken, and the next reading adds what is newer", async () => {
    const keeper = poolKeeper(FIVE, { finalSlot: 2_500n });
    const { history, ranges } = keeper;
    await history.catchUp();
    /*- Another page's copy, made by a later reading: `d` was final. */
    const later: PoolPast = {
      edge: { slot: 4_000n, signatures: ["d"] },
      openedAt: utc(2026, 10, 1),
      days: FIVE_DAYS.slice(0, 2),
      readAt: CLOCK_START,
    };
    assert.equal(history.seed(later), true);
    assert.deepEqual(history.kept(), later);
    await history.catchUp();
    assert.deepEqual(ranges.at(-1), { before: null, until: "d" });
    assert.deepEqual(history.activity()?.days, FIVE_DAYS);
  });

  test("a kept past is taken in place of a reading that did not reach the pool's first transaction", async () => {
    const { history } = poolKeeper(
      listedRun(SIGNATURES_PER_READ + 1, "tx", 5_000n, utc(2026, 10, 5)),
      { maxPages: 1, finalSlot: 9_000n },
    );
    await history.catchUp();
    assert.equal(history.activity()?.complete, false);
    assert.equal(history.seed(PAST), true);
    assert.deepEqual(history.kept(), PAST);
    assert.equal(history.activity()?.complete, true);
  });

  test("a kept past that was read at a moment still to come, by a clock that was wrong, is taken as of now", () => {
    const { history } = poolKeeper([]);
    const readAt = CLOCK_START + 400 * DAY_MS;
    assert.equal(history.seed({ ...PAST, readAt }), true);
    assert.equal(history.kept()?.readAt, CLOCK_START);
    assert.equal(history.activity()?.to, "2026-10-07");
  });

  test("a kept past is not taken while a reading is under way", async () => {
    const { history } = poolKeeper(FIVE.slice(4), { finalSlot: 2_500n });
    const reading = history.catchUp();
    assert.equal(history.seed(PAST), false);
    await reading;
    assert.deepEqual(history.activity()?.days, [
      { day: "2026-10-01", transactions: 1 },
    ]);
    assert.equal(history.openedAt(), utc(2026, 10, 1));
  });

  test("a kept past is taken once: the same one handed over again changes nothing", () => {
    const { history } = poolKeeper([]);
    assert.equal(history.seed(PAST), true);
    assert.equal(history.seed({ ...PAST, days: [] }), false);
    assert.deepEqual(history.kept(), PAST);
  });

  test("a kept past whose edge names no transaction is not taken", () => {
    const { history } = poolKeeper([]);
    const edge = { slot: 2_000n, signatures: [] };
    assert.equal(history.seed({ ...PAST, edge }), false);
    assert.equal(history.kept(), null);
    assert.equal(history.activity(), null);
    /*- The keeper is as it was: it still takes one that names one. */
    assert.equal(history.seed(PAST), true);
  });

  test("a kept past is still taken after a reading that failed before it listed anything", async () => {
    const { history, chain, logs, ranges } = poolKeeper(
      [
        at(3_000n, "n1", utc(2026, 10, 2)),
        at(2_000n, "s", utc(2026, 10, 1, 9)),
      ],
      { finalSlot: 3_500n },
    );
    chain.state.failure = (method) =>
      method === "tip" ? new Error("no answer") : null;
    await history.catchUp();
    assert.deepEqual(logs, [
      "[history] could not read the pool's past: no answer",
    ]);
    assert.deepEqual(ranges, []);
    assert.equal(history.activity(), null);
    chain.state.failure = null;
    assert.equal(history.seed(PAST), true);
    await history.catchUp();
    assert.deepEqual(ranges, [{ before: null, until: "s" }]);
  });

  test("a kept past is taken after a reading that failed part of the way, of which nothing was counted", async () => {
    const { history, chain, ranges } = poolKeeper(
      listedRun(SIGNATURES_PER_READ + 1, "tx", 5_000n, utc(2026, 10, 5)),
      { finalSlot: 9_000n },
    );
    let lists = 0;
    chain.state.failure = (method) => {
      lists += method === "signatures" ? 1 : 0;
      return method === "signatures" && lists === 2
        ? new Error("cut off")
        : null;
    };
    await history.catchUp();
    assert.equal(history.seed(PAST), true);
    await history.catchUp();
    assert.deepEqual(ranges.at(-2), { before: null, until: "s" });
    assert.deepEqual(history.activity()?.days, [
      ...PAST.days,
      { day: "2026-10-05", transactions: 1_001 },
    ]);
  });
});

describe("createPoolHistory: when the past is read", () => {
  test("asking when the pool opened starts no first reading, however long the keeper has waited", async () => {
    const { history, asked, clock } = poolKeeper(FIVE);
    assert.equal(history.openedAt(), null);
    await clock.advance(RETRY_MS);
    assert.equal(history.openedAt(), null);
    await settle();
    await history.settled();
    assert.deepEqual(asked, []);
    assert.equal(history.activity(), null);
  });

  test("a reading of what is newer that does not reach the edge within the pages allowed fails whole, and counts no part of it", async () => {
    const old = [at(1_000n, "a", utc(2026, 9, 28))];
    const keeper = poolKeeper(old, { maxPages: 2, finalSlot: 1_500n });
    const { history } = keeper;
    await history.catchUp();
    keeper.put([
      ...listedRun(
        2 * SIGNATURES_PER_READ + 1,
        "new",
        9_000n,
        utc(2026, 10, 5),
      ),
      ...old,
    ]);
    keeper.makeFinal(9_500n);
    await history.catchUp();
    await history.catchUp();
    /*- The same failure twice, said once. */
    assert.deepEqual(keeper.trouble, [
      "[history] could not read the pool's past: the pool has more than " +
        "2 pages of transactions newer than the ones counted (`pages` in " +
        "history.json)",
    ]);
    assert.deepEqual(keeper.ranges.slice(1), [
      { before: null, until: "a" },
      { before: "new-998", until: "a" },
      { before: null, until: "a" },
      { before: "new-998", until: "a" },
    ]);
    /*- The map and what is kept are as the first reading left them. */
    assert.deepEqual(history.activity(), {
      days: [{ day: "2026-09-28", transactions: 1 }],
      from: "2026-09-28",
      to: "2026-10-07",
      complete: true,
      readAt: CLOCK_START,
    });
    assert.deepEqual(history.kept()?.edge, {
      slot: 1_000n,
      signatures: ["a"],
    });
  });
});
