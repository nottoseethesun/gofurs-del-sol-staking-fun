/**
 * A clock and timers for tests. Time moves only when the calling test
 * moves it. Each timer due runs in order, its promises settled before
 * the next. The rpc queue and decider take the clock and timers through
 * their {@link QueueClock} seam. So no global timer is ever replaced.
 * Also the two waits a test uses in place of time. The first is one
 * turn of the event loop, for settled promises. The second is many
 * turns, for work queued behind work.
 *
 * @module
 */
import type { QueueClock } from "../../lib/rpc/request-queue.ts";

/** A pending timer. */
interface Timer {
  readonly id: number;
  readonly at: number;
  readonly run: () => void;
}

/** A clock a test moves. */
export interface FakeClock {
  /** The clock and its timers, for the code under test. */
  readonly clock: QueueClock;
  /** Moves the clock, running each timer as it comes due. */
  readonly advance: (ms: number) => Promise<void>;
  /** How many timers wait. */
  readonly pendingTimers: () => number;
}

/** The fake clock's first reading: 2026-10-07 12:00:00 UTC. */
export const CLOCK_START = Date.UTC(2026, 9, 7, 12, 0, 0);

/**
 * Lets every promise settled so far run its handlers.
 *
 * @returns A promise that resolves once they have.
 */
export function settle(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

/**
 * Lets everything run that can. That is work queued behind other work,
 * each step started by the one before it. What waits on a test's own
 * hold stays waiting. So does all that is queued behind it.
 *
 * @param turns - How many times to let settled promises run.
 * @returns A promise that resolves once they have.
 */
export async function settleAll(turns = 50): Promise<void> {
  for (let turn = 0; turn < turns; turn += 1) {
    await settle();
  }
}

/**
 * Makes a clock at a fixed time.
 *
 * @param start - Its first reading, in milliseconds.
 * @returns The clock, a way to move it, and its pending timers' count.
 */
export function fakeClock(start: number = CLOCK_START): FakeClock {
  let now = start;
  let nextId = 1;
  const timers: Array<Timer> = [];
  const clock: QueueClock = {
    now: () => now,
    setTimer: (run, ms) => {
      const timer = { id: nextId, at: now + ms, run };
      nextId += 1;
      timers.push(timer);
      return timer.id;
    },
    clearTimer: (id) => {
      const index = timers.findIndex((timer) => timer.id === id);
      if (index !== -1) {
        timers.splice(index, 1);
      }
    },
  };
  const advance = async (ms: number): Promise<void> => {
    const end = now + ms;
    for (;;) {
      timers.sort((a, b) => a.at - b.at);
      const next = timers[0];
      if (next === undefined || next.at > end) {
        break;
      }
      timers.shift();
      now = Math.max(now, next.at);
      next.run();
      await settle();
    }
    now = end;
    await settle();
  };
  return { clock, advance, pendingTimers: () => timers.length };
}
