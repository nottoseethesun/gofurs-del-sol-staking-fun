/**
 * Tests for the turns at each rpc endpoint (`lib/rpc/lanes.ts`). They
 * cover pacing from an endpoint's published limits, and heavy methods
 * spaced apart. They cover the cap on requests in flight, and urgent
 * requests, which go ahead of the others. They cover requests that their
 * queue's hold keeps waiting while others pass them. They also cover a
 * caller that gives up. A fake clock moves time; the lanes run no real
 * timer.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  createLanes,
  pacingFor,
  systemClock,
  type Lanes,
  type Pacing,
  type QueueClock,
  type TurnAsk,
} from "../lib/rpc/lanes.ts";
import { fakeClock, settle } from "./helpers/fake-clock.ts";
import { track, type Turn } from "./helpers/rpc-turns.ts";

/** A lane paced 100 ms apart, heavy requests 1 s apart, two in flight. */
const PACED: Pacing = {
  intervalMs: 100,
  heavyIntervalMs: 1_000,
  maxInFlight: 2,
};

/** A lane with no pacing at all. */
const OPEN: Pacing = { intervalMs: 0, heavyIntervalMs: 0, maxInFlight: null };

/** Lanes on a fake clock. */
interface Fixture {
  /** The lanes. */
  readonly lanes: Lanes;
  /**
   * Asks for a request's turn. It is a light one that nothing holds,
   * on a lane with no pacing, unless the test says otherwise.
   */
  readonly turnAt: (lane: string, ask?: Partial<TurnAsk>) => Turn;
  /** The clock they read. */
  readonly clock: QueueClock;
  /** Moves the clock, running each timer as it comes due. */
  readonly advance: (ms: number) => Promise<void>;
  /** How many timers wait. */
  readonly pendingTimers: () => number;
}

/**
 * Lanes on a fake clock.
 *
 * @returns The lanes, and the clock's controls.
 */
function fixture(): Fixture {
  const { clock, advance, pendingTimers } = fakeClock();
  const lanes = createLanes(clock);
  return {
    lanes,
    turnAt: (lane, ask = {}) =>
      track(
        lanes.acquire({
          lane,
          pacing: OPEN,
          heavy: false,
          urgent: false,
          heldMs: () => 0,
          signal: undefined,
          ...ask,
        }),
      ),
    clock,
    advance,
    pendingTimers,
  };
}

/**
 * A hold up to a moment, as a queue has it.
 *
 * @param clock - The clock.
 * @param ms - How long it lasts from now, in milliseconds.
 * @returns How long it still lasts, and a way to end or extend it.
 */
function holdFor(
  clock: QueueClock,
  ms: number,
): { readonly left: () => number; readonly set: (ms: number) => void } {
  let until = clock.now() + ms;
  return {
    left: () => Math.max(0, until - clock.now()),
    set: (again) => {
      until = clock.now() + again;
    },
  };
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

describe("createLanes: pacing", () => {
  test("an idle lane grants at once, and leaves no timer", async () => {
    const { turnAt, pendingTimers } = fixture();
    const one = turnAt("a", { pacing: PACED });
    await settle();
    assert.equal(one.granted, true);
    one.release();
    assert.equal(pendingTimers(), 0);
  });

  test("spaces requests by the interval, first come first served", async () => {
    const { turnAt, advance } = fixture();
    const [one, two, three] = [1, 2, 3].map(() =>
      turnAt("a", { pacing: PACED }),
    );
    await settle();
    assert.deepEqual([one?.granted, two?.granted], [true, false]);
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
    const { turnAt, advance, pendingTimers } = fixture();
    const first = turnAt("a", { pacing: PACED });
    await settle();
    first.release();
    await advance(100);
    const later = turnAt("a", { pacing: PACED });
    await settle();
    assert.equal(later.granted, true);
    assert.equal(pendingTimers(), 0);
  });

  test("spaces heavy requests by their own interval", async () => {
    const { turnAt, advance } = fixture();
    const first = turnAt("a", { pacing: PACED, heavy: true });
    const second = turnAt("a", { pacing: PACED, heavy: true });
    await settle();
    first.release();
    await advance(999);
    assert.equal(second.granted, false);
    await advance(1);
    assert.equal(second.granted, true);
  });

  test("a light request does not wait for the heavy interval", async () => {
    const { turnAt, advance } = fixture();
    const heavy = turnAt("a", { pacing: PACED, heavy: true });
    const light = turnAt("a", { pacing: PACED });
    await settle();
    heavy.release();
    await advance(100);
    assert.equal(light.granted, true);
  });

  test("never lets more than the cap be in flight", async () => {
    const { turnAt, advance } = fixture();
    const capped: Pacing = { ...OPEN, maxInFlight: 1 };
    const first = turnAt("a", { pacing: capped });
    const second = turnAt("a", { pacing: capped });
    await advance(10_000);
    assert.deepEqual([first.granted, second.granted], [true, false]);
    first.release();
    await settle();
    assert.equal(second.granted, true);
  });

  test("a release called twice frees one place only", async () => {
    const { turnAt } = fixture();
    const capped: Pacing = { ...OPEN, maxInFlight: 2 };
    const [one, two, three, four] = [1, 2, 3, 4].map(() =>
      turnAt("a", { pacing: capped }),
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
    const { turnAt } = fixture();
    const capped: Pacing = { ...OPEN, maxInFlight: 1 };
    turnAt("a", { pacing: capped });
    const sameLane = turnAt("a", { pacing: capped });
    const other = turnAt("b", { pacing: capped });
    await settle();
    assert.deepEqual([sameLane.granted, other.granted], [false, true]);
  });

  test("uses the latest pacing a lane was given", async () => {
    const { turnAt, advance } = fixture();
    const first = turnAt("a", { pacing: PACED });
    await settle();
    first.release();
    const slower: Pacing = { ...PACED, intervalMs: 400 };
    const next = turnAt("a", { pacing: slower });
    await advance(399);
    assert.equal(next.granted, false);
    await advance(1);
    assert.equal(next.granted, true);
  });
});

describe("createLanes: urgent requests", () => {
  /** A lane paced 100 ms apart, with no cap on what is in flight. */
  const UNCAPPED: Pacing = { ...PACED, maxInFlight: null };

  test("go ahead of the others that wait, in the order they came", async () => {
    const { turnAt, advance } = fixture();
    const first = turnAt("a", { pacing: UNCAPPED });
    const reads = [1, 2].map(() => turnAt("a", { pacing: UNCAPPED }));
    const urgent = [1, 2].map(() =>
      turnAt("a", { pacing: UNCAPPED, urgent: true }),
    );
    const inTurn = [first, ...urgent, ...reads];
    await settle();
    for (let turns = 1; turns <= inTurn.length; turns += 1) {
      assert.deepEqual(
        inTurn.map(({ granted }) => granted),
        inTurn.map((_, at) => at < turns),
        `after ${turns} turns`,
      );
      await advance(100);
    }
  });

  test("are paced like the others, and one that is held is passed over", async () => {
    const { turnAt, clock, advance } = fixture();
    turnAt("a", { pacing: UNCAPPED });
    const read = turnAt("a", { pacing: UNCAPPED });
    const held = turnAt("a", {
      pacing: UNCAPPED,
      urgent: true,
      heldMs: holdFor(clock, 150).left,
    });
    await advance(99);
    assert.deepEqual([held.granted, read.granted], [false, false]);
    await advance(1);
    assert.deepEqual([held.granted, read.granted], [false, true]);
    await advance(100);
    assert.equal(held.granted, true);
  });
});

describe("createLanes: requests that are held", () => {
  test("a held request is passed over, and keeps its place", async () => {
    const { turnAt, clock, advance } = fixture();
    const hold = holdFor(clock, 500);
    const held = turnAt("a", { pacing: PACED, heldMs: hold.left });
    const free = turnAt("a", { pacing: PACED });
    await settle();
    assert.deepEqual([held.granted, free.granted], [false, true]);
    free.release();
    await advance(450);
    /*- This one comes later, and is held no longer than the first. */
    const later = turnAt("a", { pacing: PACED, heldMs: hold.left });
    await advance(50);
    assert.deepEqual([held.granted, later.granted], [true, false]);
    await advance(100);
    assert.equal(later.granted, true);
  });

  test("a held request takes no place in flight, and no time from the others", async () => {
    const { turnAt, clock, advance } = fixture();
    const capped: Pacing = { ...PACED, maxInFlight: 1 };
    const { left } = holdFor(clock, 60_000);
    turnAt("a", { pacing: capped, heldMs: left });
    const free = turnAt("a", { pacing: capped });
    await settle();
    assert.equal(free.granted, true);
    free.release();
    const next = turnAt("a", { pacing: capped });
    await advance(100);
    assert.equal(next.granted, true);
  });

  test("a lane whose every request is held is looked at again as the first hold ends, by one timer", async () => {
    const { turnAt, clock, advance, pendingTimers } = fixture();
    const long = turnAt("a", { heldMs: holdFor(clock, 900).left });
    const short = turnAt("a", { heldMs: holdFor(clock, 300).left });
    await settle();
    assert.equal(pendingTimers(), 1);
    await advance(299);
    assert.deepEqual([long.granted, short.granted], [false, false]);
    await advance(1);
    assert.deepEqual([long.granted, short.granted], [false, true]);
    assert.equal(pendingTimers(), 1);
    await advance(600);
    assert.equal(long.granted, true);
    assert.equal(pendingTimers(), 0);
  });

  test("a hold that is extended meanwhile keeps its request waiting", async () => {
    const { turnAt, clock, advance } = fixture();
    const hold = holdFor(clock, 300);
    const held = turnAt("a", { heldMs: hold.left });
    await advance(200);
    hold.set(1_000);
    await advance(999);
    assert.equal(held.granted, false);
    await advance(1);
    assert.equal(held.granted, true);
  });

  test("a hold that ends early lets its request go once the lanes are looked at", async () => {
    const { lanes, turnAt, clock, pendingTimers } = fixture();
    const hold = holdFor(clock, 60_000);
    const held = [turnAt("a", { heldMs: hold.left })];
    held.push(turnAt("b", { heldMs: hold.left }));
    await settle();
    hold.set(0);
    lanes.look();
    await settle();
    assert.deepEqual(
      held.map(({ granted }) => granted),
      [true, true],
    );
    assert.equal(pendingTimers(), 0);
  });
});

describe("createLanes: a caller that gives up", () => {
  test("a caller that aborts leaves its lane; the rest are served", async () => {
    const { turnAt, clock, advance } = fixture();
    const heldMs = holdFor(clock, 1_000).left;
    const controller = new AbortController();
    const leaving = turnAt("a", {
      pacing: PACED,
      heldMs,
      signal: controller.signal,
    });
    const staying = turnAt("a", { pacing: PACED, heldMs });
    const reason = new Error("gave up");
    controller.abort(reason);
    await settle();
    assert.equal(leaving.error, reason);
    await advance(1_000);
    assert.equal(staying.granted, true);
    assert.equal(leaving.granted, false);
  });

  test("the last waiter to abort takes the lane's timer with it", async () => {
    const { turnAt, clock, pendingTimers } = fixture();
    const heldMs = holdFor(clock, 3_600_000).left;
    const controller = new AbortController();
    const leaving = turnAt("a", {
      pacing: PACED,
      heldMs,
      signal: controller.signal,
    });
    await settle();
    assert.equal(pendingTimers(), 1);
    const reason = new Error("gave up");
    controller.abort(reason);
    await settle();
    assert.equal(leaving.error, reason);
    assert.equal(pendingTimers(), 0);
  });

  test("one that waits behind it then waits for its own turn alone", async () => {
    const { turnAt, advance } = fixture();
    const controller = new AbortController();
    turnAt("a", { pacing: PACED, heavy: true });
    const heavy = turnAt("a", {
      pacing: PACED,
      heavy: true,
      signal: controller.signal,
    });
    const light = turnAt("a", { pacing: PACED });
    await advance(40);
    controller.abort(new Error("gave up"));
    await settle();
    assert.equal(heavy.granted, false);
    assert.equal(light.granted, false, "100 ms after the first one");
    await advance(60);
    assert.equal(light.granted, true, "and not a second after it");
  });

  test("a caller that had given up before asking joins no lane", async () => {
    const { turnAt, pendingTimers } = fixture();
    const reason = new Error("gave up before asking");
    const refused = turnAt("a", {
      pacing: PACED,
      signal: AbortSignal.abort(reason),
    });
    await settle();
    assert.equal(refused.error, reason);
    assert.equal(refused.granted, false);
    assert.equal(pendingTimers(), 0);
    const next = turnAt("a", { pacing: PACED });
    await settle();
    assert.equal(next.granted, true);
  });

  test("an abort after the turn came takes nothing back", async () => {
    const { turnAt, advance } = fixture();
    const controller = new AbortController();
    const first = turnAt("a", { pacing: PACED, signal: controller.signal });
    const second = turnAt("a", { pacing: PACED });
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

describe("systemClock", () => {
  test("reads the system's time, and goes on when that is set back", () => {
    /*-
     *  TEST-ONLY global swap: the real clock reads `Date.now` itself,
     *  so there is no seam under it. Restored pristine in the `finally`
     *  below, immediately after the calls that needed it.
     */
    const realNow = Date.now;
    let time = 1_234_567;
    Date.now = () => time;
    try {
      const { now } = systemClock();
      assert.equal(now(), 1_234_567);
      time = 1_000_000;
      assert.equal(now(), 1_234_567);
      time = 1_000_250;
      assert.equal(now(), 1_234_817);
    } finally {
      Date.now = realNow;
    }
  });

  test("runs a timer, and clears one before it runs", async () => {
    const ran: Array<string> = [];
    const clock = systemClock();
    await new Promise<void>((resolve) => {
      const cleared = clock.setTimer(() => ran.push("cleared"), 1);
      clock.clearTimer(cleared);
      clock.setTimer(() => {
        ran.push("kept");
        resolve();
      }, 2);
    });
    assert.deepEqual(ran, ["kept"]);
  });
});
