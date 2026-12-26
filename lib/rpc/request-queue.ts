/**
 * The rpc request queue. Every request the rpc decider sends waits here
 * for its turn. So the process stays under each endpoint's published
 * limits. And so a hold can stop every request at once.
 *
 * Each endpoint has its own lane, paced by its own limits
 * ({@link pacingFor}). Requests leave one at a time, at least
 * `intervalMs` apart. Heavy ones leave at least `heavyIntervalMs`
 * apart. Public endpoints cap those separately (`sendTransaction`,
 * `simulateTransaction`, `getProgramAccounts`). Never more than `maxInFlight` requests are in
 * flight at once. A lane is first in, first out. A request that finds
 * its lane idle and its interval passed leaves at once. So an
 * occasional request never waits.
 *
 * **The hold** stops every lane. When no endpoint is left answering,
 * the decider holds every request for a pause. It does so rather than
 * hammering dead hosts. A hold extends, never shortens. A second report of the same outage must not cut the first
 * one's wait. Requests keep queueing meanwhile, in the process's
 * memory. They leave in order when the hold lifts. The lift is
 * announced once.
 *
 * A waiter whose caller aborts leaves its lane at once.
 * {@link RequestQueue.lift} ends a hold early, as when an operator
 * changes the endpoint list. {@link RequestQueue.stop} ends any hold
 * for good, for a shutdown. A timer runs only while a lane has waiters.
 * So an idle process holds none, and the command-line tools still exit.
 *
 * So each request waits in its endpoint's lane, paced by that
 * endpoint's limits. A hold stops every lane, and their requests leave
 * in order once it lifts.
 *
 * @module
 */
import type { RateLimits } from "../config/rpc-settings.ts";

/** How one endpoint's requests are spaced. */
export interface Pacing {
  /** The least time between two requests, in milliseconds. */
  readonly intervalMs: number;
  /** The least time between two heavy requests; 0 for no extra cap. */
  readonly heavyIntervalMs: number;
  /** The most requests in flight at once, or `null` for no cap. */
  readonly maxInFlight: number | null;
}

/** The clock and the timers a queue uses; tests pass their own. */
export interface QueueClock {
  readonly now: () => number;
  readonly setTimer: (run: () => void, ms: number) => unknown;
  readonly clearTimer: (timer: unknown) => void;
}

/** The queue. */
export interface RequestQueue {
  /**
   * Waits for a request's turn on an endpoint.
   *
   * @param lane - The endpoint's id.
   * @param pacing - Its pacing; the latest given is used.
   * @param heavy - Whether the request is a heavy method.
   * @param signal - The caller's signal; aborting leaves the queue.
   * @returns A release, to call once the request has its answer.
   */
  readonly acquire: (
    lane: string,
    pacing: Pacing,
    heavy: boolean,
    signal?: AbortSignal,
  ) => Promise<() => void>;
  /**
   * Holds every request for `ms`, unless a longer hold already runs.
   *
   * @returns When the hold ends, in the clock's milliseconds; 0 for none.
   */
  readonly hold: (ms: number) => number;
  /** Milliseconds left on the hold; 0 when none. */
  readonly holdRemainingMs: () => number;
  /** Ends the hold now, if one runs; later holds still begin. */
  readonly lift: () => void;
  /** Ends any hold, and refuses new ones: for a shutdown. */
  readonly stop: () => void;
  /** How many requests are waiting, in every lane. */
  readonly waiting: () => number;
}

/** A request waiting for its turn. */
interface Waiter {
  readonly heavy: boolean;
  readonly grant: (release: () => void) => void;
}

/** One endpoint's state. */
interface Lane {
  pacing: Pacing;
  lastMs: number;
  lastHeavyMs: number;
  inFlight: number;
  readonly waiters: Array<Waiter>;
  timer: unknown;
}

/**
 * Turns an endpoint's published limits into its pacing. That is the
 * slowest of its caps, less a safety margin.
 *
 * @param limits - What the endpoint publishes.
 * @param marginPercent - How far under the limits to stay.
 * @returns Its pacing.
 */
export function pacingFor(limits: RateLimits, marginPercent: number): Pacing {
  const keep = 1 - marginPercent / 100;
  const spacing = (limit: { windowSeconds: number; maxRequests: number }) =>
    (limit.windowSeconds * 1000) / limit.maxRequests / keep;
  const caps = [limits.shortBurst, limits.sustained].filter(
    (limit) => limit !== null,
  );
  return {
    intervalMs: Math.max(...caps.map(spacing)),
    heavyIntervalMs:
      limits.heavyMethods === null ? 0 : spacing(limits.heavyMethods),
    maxInFlight:
      limits.concurrentConnections === null
        ? null
        : Math.max(1, Math.floor(limits.concurrentConnections * keep)),
  };
}

/** The real clock and timers. */
export const SYSTEM_CLOCK: QueueClock = {
  now: () => Date.now(),
  setTimer: (run, ms) => setTimeout(run, ms),
  clearTimer: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
};

/**
 * Makes a queue.
 *
 * @param clock - The clock and timers.
 * @param onHoldLifted - Called once each time a hold ends on its own.
 * @returns The queue, with no lanes yet.
 */
export function createRequestQueue(
  clock: QueueClock,
  onHoldLifted: () => void,
): RequestQueue {
  const lanes = new Map<string, Lane>();
  let holdUntil = 0;
  let stopped = false;
  /*- How long until the hold lifts. Noticing the lapse here, on every
   *  path, announces it exactly once. */
  const holdLeft = (): number => {
    const left = holdUntil - clock.now();
    if (left > 0) {
      return left;
    }
    if (holdUntil !== 0) {
      holdUntil = 0;
      onHoldLifted();
    }
    return 0;
  };
  const schedule = (lane: Lane, ms: number): void => {
    if (lane.timer === null && lane.waiters.length > 0) {
      lane.timer = clock.setTimer(() => {
        lane.timer = null;
        drain(lane);
      }, ms);
    }
  };
  /*- How long the head of a lane must still wait. It is 0 when the head
   *  may go. It is null when the head waits for a request in flight to
   *  finish. */
  const waitFor = (lane: Lane, head: Waiter): number | null => {
    const { pacing } = lane;
    if (pacing.maxInFlight !== null && lane.inFlight >= pacing.maxInFlight) {
      return null;
    }
    const now = clock.now();
    const gap = lane.lastMs + pacing.intervalMs - now;
    const heavyGap = head.heavy
      ? lane.lastHeavyMs + pacing.heavyIntervalMs - now
      : 0;
    return Math.max(0, gap, heavyGap);
  };
  const release = (lane: Lane): (() => void) => {
    let done = false;
    return () => {
      if (!done) {
        done = true;
        lane.inFlight -= 1;
        drain(lane);
      }
    };
  };
  const drain = (lane: Lane): void => {
    const held = holdLeft();
    if (held > 0) {
      schedule(lane, held);
      return;
    }
    const head = lane.waiters[0];
    if (head === undefined) {
      return;
    }
    const wait = waitFor(lane, head);
    if (wait === null) {
      return;
    }
    if (wait > 0) {
      schedule(lane, wait);
      return;
    }
    lane.waiters.shift();
    lane.inFlight += 1;
    lane.lastMs = clock.now();
    if (head.heavy) {
      lane.lastHeavyMs = lane.lastMs;
    }
    head.grant(release(lane));
    drain(lane);
  };
  /*- Ends the hold, and lets every lane's waiters go, in order. */
  const lift = (): void => {
    holdUntil = 0;
    for (const lane of lanes.values()) {
      if (lane.timer !== null) {
        clock.clearTimer(lane.timer);
        lane.timer = null;
      }
      drain(lane);
    }
  };
  const laneFor = (id: string, pacing: Pacing): Lane => {
    let lane = lanes.get(id);
    if (lane === undefined) {
      lane = {
        pacing,
        lastMs: -Infinity,
        lastHeavyMs: -Infinity,
        inFlight: 0,
        waiters: [],
        timer: null,
      };
      lanes.set(id, lane);
    }
    lane.pacing = pacing;
    return lane;
  };
  return {
    acquire: (id, pacing, heavy, signal) =>
      new Promise((resolve, reject) => {
        if (signal?.aborted === true) {
          reject(signal.reason);
          return;
        }
        const lane = laneFor(id, pacing);
        const onAbort = (): void => {
          const index = lane.waiters.indexOf(waiter);
          if (index !== -1) {
            lane.waiters.splice(index, 1);
          }
          /*- The last waiter takes the lane's timer with it. */
          if (lane.waiters.length === 0 && lane.timer !== null) {
            clock.clearTimer(lane.timer);
            lane.timer = null;
          }
          reject(signal?.reason);
        };
        const waiter: Waiter = {
          heavy,
          grant: (done) => {
            signal?.removeEventListener("abort", onAbort);
            resolve(done);
          },
        };
        signal?.addEventListener("abort", onAbort, { once: true });
        lane.waiters.push(waiter);
        drain(lane);
      }),
    hold: (ms) => {
      if (stopped || !Number.isFinite(ms) || ms <= 0) {
        return holdUntil;
      }
      holdUntil = Math.max(holdUntil, clock.now() + ms);
      return holdUntil;
    },
    holdRemainingMs: holdLeft,
    lift,
    stop: () => {
      stopped = true;
      lift();
    },
    waiting: () =>
      [...lanes.values()].reduce((sum, lane) => sum + lane.waiters.length, 0),
  };
}
