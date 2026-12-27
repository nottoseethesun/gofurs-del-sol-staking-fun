/**
 * Tests for the queue of an rpc decider (`lib/rpc/request-queue.ts`):
 * the hold that stops every request of its decider, and a shutdown that
 * ends it. They also cover two queues that share the turns at the
 * endpoints: together they stay under each endpoint's limits, and the
 * hold of one keeps no request of the other waiting. How the turns are
 * paced is tested in `rpc-lanes.test.ts`. A fake clock moves time; the
 * queue runs no real timer.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  createLanes,
  type Lanes,
  type Pacing,
  type QueueClock,
  type TurnAsk,
} from "../lib/rpc/lanes.ts";
import {
  createRequestQueue,
  type RequestQueue,
} from "../lib/rpc/request-queue.ts";
import { fakeClock, settle } from "./helpers/fake-clock.ts";
import { track } from "./helpers/rpc-turns.ts";

/** A lane paced 100 ms apart, heavy requests 1 s apart, two in flight. */
const PACED: Pacing = {
  intervalMs: 100,
  heavyIntervalMs: 1_000,
  maxInFlight: 2,
};

/** A lane with no pacing at all. */
const OPEN: Pacing = { intervalMs: 0, heavyIntervalMs: 0, maxInFlight: null };

/**
 * A light request that is not urgent, and whose caller waits for it.
 *
 * @param lane - The endpoint's id.
 * @param pacing - The endpoint's pacing.
 * @returns What its queue is asked for.
 */
function ask(lane: string, pacing: Pacing): Omit<TurnAsk, "heldMs"> {
  return { lane, pacing, heavy: false, urgent: false, signal: undefined };
}

/** A queue on a fake clock. */
interface Fixture {
  /** The queue. */
  readonly queue: RequestQueue;
  /** The turns at each endpoint, which another queue can share. */
  readonly lanes: Lanes;
  /** The clock it reads. */
  readonly clock: QueueClock;
  /** Moves the clock, running each timer as it comes due. */
  readonly advance: (ms: number) => Promise<void>;
  /** How many timers wait. */
  readonly pendingTimers: () => number;
  /** How many holds were announced as over. */
  readonly lifted: () => number;
}

/**
 * A queue on a fake clock, counting the holds that lifted.
 *
 * @returns The queue, its lanes, the clock's controls, and the lifts.
 */
function fixture(): Fixture {
  const { clock, advance, pendingTimers } = fakeClock();
  const lanes = createLanes(clock);
  let lifted = 0;
  const queue = createRequestQueue(
    clock,
    () => {
      lifted += 1;
    },
    lanes,
  );
  return { queue, lanes, clock, advance, pendingTimers, lifted: () => lifted };
}

describe("createRequestQueue: the hold", () => {
  test("a hold stops every lane, then lifts once, in order", async () => {
    const { queue, advance, lifted } = fixture();
    queue.hold(60_000);
    const [one, two] = [
      track(queue.acquire(ask("a", PACED))),
      track(queue.acquire(ask("b", PACED))),
    ];
    await advance(59_999);
    assert.deepEqual([one.granted, two.granted], [false, false]);
    assert.equal(lifted(), 0);
    await advance(1);
    assert.deepEqual([one.granted, two.granted], [true, true]);
    assert.equal(lifted(), 1);
  });

  test("requests held in one lane leave in the order they came", async () => {
    const { queue, advance } = fixture();
    queue.hold(5_000);
    const order: Array<string> = [];
    for (const name of ["first", "second", "third"]) {
      void queue.acquire(ask("a", OPEN)).then((release) => {
        order.push(name);
        release();
      });
    }
    await advance(5_000);
    assert.deepEqual(order, ["first", "second", "third"]);
  });

  test("a hold extends, and never shortens", () => {
    const { queue, clock } = fixture();
    const until = queue.hold(60_000);
    assert.equal(until, clock.now() + 60_000);
    assert.equal(queue.hold(1_000), until);
    assert.equal(queue.hold(120_000), clock.now() + 120_000);
  });

  test("a hold of no length, or of none that can be counted, changes nothing", () => {
    const { queue, clock } = fixture();
    for (const ms of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      assert.equal(queue.hold(ms), 0, String(ms));
    }
    assert.equal(queue.holdRemainingMs(), 0);
    const until = queue.hold(30_000);
    assert.equal(queue.hold(0), until);
    assert.equal(until, clock.now() + 30_000);
  });

  test("says how long the hold has left, and announces its end once", async () => {
    const { queue, advance, lifted } = fixture();
    assert.equal(queue.holdRemainingMs(), 0);
    queue.hold(60_000);
    await advance(45_000);
    assert.equal(queue.holdRemainingMs(), 15_000);
    assert.equal(lifted(), 0);
    await advance(15_000);
    assert.equal(queue.holdRemainingMs(), 0);
    assert.equal(queue.holdRemainingMs(), 0);
    assert.equal(lifted(), 1);
  });

  test("stop ends a hold at once, and refuses new ones", async () => {
    const { queue, pendingTimers, lifted } = fixture();
    queue.hold(3_600_000);
    const held = track(queue.acquire(ask("a", PACED)));
    await settle();
    assert.equal(held.granted, false);
    queue.stop();
    await settle();
    assert.equal(held.granted, true);
    assert.equal(pendingTimers(), 0);
    assert.equal(lifted(), 0);
    assert.equal(queue.hold(60_000), 0);
    assert.equal(queue.holdRemainingMs(), 0);
  });

  test("after a stop, requests are still paced and served", async () => {
    const { queue, advance } = fixture();
    queue.stop();
    const first = track(queue.acquire(ask("a", PACED)));
    const second = track(queue.acquire(ask("a", PACED)));
    await settle();
    assert.deepEqual([first.granted, second.granted], [true, false]);
    await advance(100);
    assert.equal(second.granted, true);
  });
});

describe("createRequestQueue: two queues at the same endpoints", () => {
  test("together they stay under an endpoint's limits, first come first served", async () => {
    const { queue, lanes, clock, advance } = fixture();
    const other = createRequestQueue(clock, () => {}, lanes);
    const turns = [
      track(queue.acquire(ask("a", PACED))),
      track(other.acquire(ask("a", PACED))),
      track(queue.acquire(ask("a", PACED))),
    ];
    const granted = (): ReadonlyArray<boolean> =>
      turns.map((turn) => turn.granted);
    await settle();
    assert.deepEqual(granted(), [true, false, false]);
    await advance(100);
    assert.deepEqual(granted(), [true, true, false]);
    /*- Two are in flight now, one of each queue: that is the most. */
    await advance(1_000);
    assert.deepEqual(granted(), [true, true, false]);
    turns[1]?.release();
    await settle();
    assert.deepEqual(granted(), [true, true, true]);
  });

  test("the hold of one keeps no request of the other waiting, and is announced to its own alone", async () => {
    const { queue, lanes, clock, advance, lifted } = fixture();
    let otherLifted = 0;
    const other = createRequestQueue(
      clock,
      () => {
        otherLifted += 1;
      },
      lanes,
    );
    queue.hold(60_000);
    const held = track(queue.acquire(ask("a", PACED)));
    const free = track(other.acquire(ask("a", PACED)));
    await settle();
    assert.deepEqual([held.granted, free.granted], [false, true]);
    assert.equal(other.holdRemainingMs(), 0);
    await advance(60_000);
    assert.equal(held.granted, true);
    assert.deepEqual([lifted(), otherLifted], [1, 0]);
  });

  test("once one is stopped, the other's hold goes on", async () => {
    const { queue, lanes, clock, advance } = fixture();
    const other = createRequestQueue(clock, () => {}, lanes);
    queue.hold(60_000);
    other.hold(60_000);
    const mine = track(queue.acquire(ask("a", OPEN)));
    const theirs = track(other.acquire(ask("a", OPEN)));
    queue.stop();
    await settle();
    assert.deepEqual([mine.granted, theirs.granted], [true, false]);
    await advance(60_000);
    assert.equal(theirs.granted, true);
  });

  test("a queue that is given no lanes has some of its own", async () => {
    const { clock } = fakeClock();
    const turns = [1, 2].map(() =>
      track(createRequestQueue(clock, () => {}).acquire(ask("a", PACED))),
    );
    await settle();
    assert.deepEqual(
      turns.map(({ granted }) => granted),
      [true, true],
    );
  });
});
