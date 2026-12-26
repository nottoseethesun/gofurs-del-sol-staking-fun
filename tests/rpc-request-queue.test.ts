/**
 * Tests for the rpc request queue (`lib/rpc/request-queue.ts`). They
 * cover pacing from an endpoint's published limits, and heavy methods
 * spaced apart. They cover the cap on requests in flight, and the hold
 * that stops every lane. They also cover a caller leaving the queue,
 * and a shutdown ending the hold. A fake clock moves time; the queue
 * runs no real timer.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  SYSTEM_CLOCK,
  createRequestQueue,
  pacingFor,
  type Pacing,
  type QueueClock,
  type RequestQueue,
} from "../lib/rpc/request-queue.ts";
import { fakeClock, settle } from "./helpers/fake-clock.ts";

/** A lane paced 100 ms apart, heavy requests 1 s apart, two in flight. */
const PACED: Pacing = {
  intervalMs: 100,
  heavyIntervalMs: 1_000,
  maxInFlight: 2,
};

/** A lane with no pacing at all. */
const OPEN: Pacing = { intervalMs: 0, heavyIntervalMs: 0, maxInFlight: null };

/** A queue on a fake clock. */
interface Fixture {
  /** The queue. */
  readonly queue: RequestQueue;
  /** The clock it reads. */
  readonly clock: QueueClock;
  /** Moves the clock, running each timer as it comes due. */
  readonly advance: (ms: number) => Promise<void>;
  /** How many timers wait. */
  readonly pendingTimers: () => number;
  /** How many holds were announced as over. */
  readonly lifted: () => number;
}

/** What became of one request for a turn. */
interface Turn {
  /** Whether its turn came. */
  granted: boolean;
  /** Its release, once granted. */
  release: () => void;
  /** What it was refused with, if it was. */
  error: unknown;
}

/**
 * A queue on a fake clock, counting the holds that lifted.
 *
 * @returns The queue, the clock's controls, and the lifts.
 */
function fixture(): Fixture {
  const { clock, advance, pendingTimers } = fakeClock();
  let lifted = 0;
  const queue = createRequestQueue(clock, () => {
    lifted += 1;
  });
  return { queue, clock, advance, pendingTimers, lifted: () => lifted };
}

/**
 * Starts an acquire, and records when it is granted.
 *
 * @param queue - The queue.
 * @param lane - The lane.
 * @param pacing - Its pacing.
 * @param heavy - Whether the request is heavy.
 * @param signal - The caller's signal.
 * @returns The turn's state, and its release once granted.
 */
function track(
  queue: RequestQueue,
  lane: string,
  pacing: Pacing,
  heavy = false,
  signal?: AbortSignal,
): Turn {
  const turn: Turn = {
    granted: false,
    release: () => {},
    error: undefined,
  };
  queue.acquire(lane, pacing, heavy, signal).then(
    (release) => {
      turn.granted = true;
      turn.release = release;
    },
    (error: unknown) => {
      turn.error = error;
    },
  );
  return turn;
}

describe("pacingFor", () => {
  test("paces by the slowest cap, a margin under it", () => {
    /*- A hundred requests in 4 s is one each 40 ms. Six thousand in
        ten minutes is one each 100 ms, the slower. A margin of 20%
        leaves four fifths of that rate: one each 125 ms. Twelve heavy
        requests in 6 s is one each 500 ms, so one each 625 ms. Four
        fifths of ten connections is eight. */
    assert.deepEqual(
      pacingFor(
        {
          shortBurst: { windowSeconds: 4, maxRequests: 100 },
          sustained: { windowSeconds: 600, maxRequests: 6_000 },
          heavyMethods: { windowSeconds: 6, maxRequests: 12 },
          concurrentConnections: 10,
        },
        20,
      ),
      { intervalMs: 125, heavyIntervalMs: 625, maxInFlight: 8 },
    );
  });

  test("has no heavy cap, and no in-flight cap, when none is published", () => {
    assert.deepEqual(
      pacingFor(
        {
          shortBurst: { windowSeconds: 60, maxRequests: 100 },
          sustained: null,
          heavyMethods: null,
          concurrentConnections: null,
        },
        0,
      ),
      { intervalMs: 600, heavyIntervalMs: 0, maxInFlight: null },
    );
  });

  test("always lets one request be in flight, whatever the margin", () => {
    const pacing = pacingFor(
      {
        shortBurst: { windowSeconds: 1, maxRequests: 50 },
        sustained: null,
        heavyMethods: null,
        concurrentConnections: 1,
      },
      50,
    );
    assert.deepEqual(pacing, {
      intervalMs: 40,
      heavyIntervalMs: 0,
      maxInFlight: 1,
    });
  });
});

describe("createRequestQueue: pacing", () => {
  test("an idle lane grants at once, and leaves no timer", async () => {
    const { queue, pendingTimers } = fixture();
    const one = track(queue, "a", PACED);
    await settle();
    assert.equal(one.granted, true);
    assert.equal(queue.waiting(), 0);
    one.release();
    assert.equal(pendingTimers(), 0);
  });

  test("spaces requests by the interval, first come first served", async () => {
    const { queue, advance } = fixture();
    const [one, two, three] = [1, 2, 3].map(() => track(queue, "a", PACED));
    await settle();
    assert.deepEqual([one?.granted, two?.granted], [true, false]);
    assert.equal(queue.waiting(), 2);
    one?.release();
    await advance(99);
    assert.equal(two?.granted, false);
    await advance(1);
    assert.deepEqual([two?.granted, three?.granted], [true, false]);
    two?.release();
    await advance(100);
    assert.equal(three?.granted, true);
  });

  test("a request that comes after the interval has passed does not wait", async () => {
    const { queue, advance, pendingTimers } = fixture();
    const first = track(queue, "a", PACED);
    await settle();
    first.release();
    await advance(100);
    const later = track(queue, "a", PACED);
    await settle();
    assert.equal(later.granted, true);
    assert.equal(pendingTimers(), 0);
  });

  test("spaces heavy requests by their own interval", async () => {
    const { queue, advance } = fixture();
    const first = track(queue, "a", PACED, true);
    const second = track(queue, "a", PACED, true);
    await settle();
    first.release();
    await advance(999);
    assert.equal(second.granted, false);
    await advance(1);
    assert.equal(second.granted, true);
  });

  test("a light request does not wait for the heavy interval", async () => {
    const { queue, advance } = fixture();
    const heavy = track(queue, "a", PACED, true);
    const light = track(queue, "a", PACED);
    await settle();
    heavy.release();
    await advance(100);
    assert.equal(light.granted, true);
  });

  test("never lets more than the cap be in flight", async () => {
    const { queue, advance } = fixture();
    const capped: Pacing = { ...OPEN, maxInFlight: 1 };
    const first = track(queue, "a", capped);
    const second = track(queue, "a", capped);
    await advance(10_000);
    assert.deepEqual([first.granted, second.granted], [true, false]);
    first.release();
    await settle();
    assert.equal(second.granted, true);
  });

  test("a release called twice frees one place only", async () => {
    const { queue } = fixture();
    const capped: Pacing = { ...OPEN, maxInFlight: 2 };
    const [one, two, three, four] = [1, 2, 3, 4].map(() =>
      track(queue, "a", capped),
    );
    await settle();
    assert.deepEqual(
      [one?.granted, two?.granted, three?.granted],
      [true, true, false],
    );
    one?.release();
    one?.release();
    await settle();
    assert.deepEqual([three?.granted, four?.granted], [true, false]);
  });

  test("keeps lanes apart", async () => {
    const { queue } = fixture();
    const capped: Pacing = { ...OPEN, maxInFlight: 1 };
    track(queue, "a", capped);
    const sameLane = track(queue, "a", capped);
    const other = track(queue, "b", capped);
    await settle();
    assert.deepEqual([sameLane.granted, other.granted], [false, true]);
  });

  test("uses the latest pacing a lane was given", async () => {
    const { queue, advance } = fixture();
    const first = track(queue, "a", PACED);
    await settle();
    first.release();
    const slower: Pacing = { ...PACED, intervalMs: 400 };
    const next = track(queue, "a", slower);
    await advance(399);
    assert.equal(next.granted, false);
    await advance(1);
    assert.equal(next.granted, true);
  });
});

describe("createRequestQueue: the hold", () => {
  test("a hold stops every lane, then lifts once, in order", async () => {
    const { queue, advance, lifted } = fixture();
    queue.hold(60_000);
    const [one, two] = [track(queue, "a", PACED), track(queue, "b", PACED)];
    await advance(59_999);
    assert.deepEqual(
      [one.granted, two.granted, queue.waiting()],
      [false, false, 2],
    );
    assert.equal(lifted(), 0);
    await advance(1);
    assert.deepEqual([one.granted, two.granted], [true, true]);
    assert.equal(lifted(), 1);
    assert.equal(queue.waiting(), 0);
  });

  test("requests held in one lane leave in the order they came", async () => {
    const { queue, advance } = fixture();
    queue.hold(5_000);
    const order: Array<string> = [];
    for (const name of ["first", "second", "third"]) {
      void queue.acquire("a", OPEN, false).then((release) => {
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

  test("lift ends a hold at once, and later holds still begin", async () => {
    const { queue, clock, pendingTimers, lifted } = fixture();
    queue.hold(3_600_000);
    const held = track(queue, "a", PACED);
    await settle();
    assert.equal(held.granted, false);
    queue.lift();
    await settle();
    assert.equal(held.granted, true);
    assert.equal(pendingTimers(), 0);
    assert.equal(lifted(), 0);
    assert.equal(queue.hold(60_000), clock.now() + 60_000);
  });

  test("stop ends a hold, and refuses new ones", async () => {
    const { queue } = fixture();
    queue.hold(3_600_000);
    const held = track(queue, "a", PACED);
    await settle();
    assert.equal(held.granted, false);
    queue.stop();
    await settle();
    assert.equal(held.granted, true);
    assert.equal(queue.hold(60_000), 0);
    assert.equal(queue.holdRemainingMs(), 0);
  });

  test("after a stop, requests are still paced and served", async () => {
    const { queue, advance } = fixture();
    queue.stop();
    const first = track(queue, "a", PACED);
    const second = track(queue, "a", PACED);
    await settle();
    assert.deepEqual([first.granted, second.granted], [true, false]);
    await advance(100);
    assert.equal(second.granted, true);
  });
});

describe("createRequestQueue: a caller that gives up", () => {
  test("a caller that aborts leaves the queue; the rest are served", async () => {
    const { queue, advance } = fixture();
    queue.hold(1_000);
    const controller = new AbortController();
    const leaving = track(queue, "a", PACED, false, controller.signal);
    const staying = track(queue, "a", PACED);
    const reason = new Error("gave up");
    controller.abort(reason);
    await settle();
    assert.equal(leaving.error, reason);
    assert.equal(queue.waiting(), 1);
    await advance(1_000);
    assert.equal(staying.granted, true);
    assert.equal(leaving.granted, false);
  });

  test("the last waiter to abort takes the lane's timer with it", async () => {
    const { queue, pendingTimers } = fixture();
    queue.hold(3_600_000);
    const controller = new AbortController();
    const leaving = track(queue, "a", PACED, false, controller.signal);
    await settle();
    assert.equal(pendingTimers(), 1);
    const reason = new Error("gave up");
    controller.abort(reason);
    await settle();
    assert.equal(leaving.error, reason);
    assert.equal(pendingTimers(), 0);
    assert.equal(queue.waiting(), 0);
  });

  test("a caller that had given up before asking joins no lane", async () => {
    const { queue } = fixture();
    const reason = new Error("gave up before asking");
    const refused = track(queue, "a", PACED, false, AbortSignal.abort(reason));
    await settle();
    assert.equal(refused.error, reason);
    assert.equal(refused.granted, false);
    assert.equal(queue.waiting(), 0);
    const next = track(queue, "a", PACED);
    await settle();
    assert.equal(next.granted, true);
  });

  test("an abort after the turn came takes nothing back", async () => {
    const { queue, advance } = fixture();
    const controller = new AbortController();
    const first = track(queue, "a", PACED, false, controller.signal);
    const second = track(queue, "a", PACED);
    await settle();
    assert.equal(first.granted, true);
    controller.abort(new Error("too late"));
    await settle();
    assert.equal(first.error, undefined);
    first.release();
    await advance(100);
    assert.equal(second.granted, true);
  });
});

describe("SYSTEM_CLOCK", () => {
  test("reads the system's time", () => {
    /*-
     *  TEST-ONLY global swap: the real clock reads `Date.now` itself,
     *  so there is no seam under it. Restored pristine in the `finally`
     *  below, immediately after the call that needed it.
     */
    const realNow = Date.now;
    Date.now = () => 1_234_567;
    try {
      assert.equal(SYSTEM_CLOCK.now(), 1_234_567);
    } finally {
      Date.now = realNow;
    }
  });

  test("runs a timer, and clears one before it runs", async () => {
    const ran: Array<string> = [];
    await new Promise<void>((resolve) => {
      const cleared = SYSTEM_CLOCK.setTimer(() => ran.push("cleared"), 1);
      SYSTEM_CLOCK.clearTimer(cleared);
      SYSTEM_CLOCK.setTimer(() => {
        ran.push("kept");
        resolve();
      }, 2);
    });
    assert.deepEqual(ran, ["kept"]);
  });
});
