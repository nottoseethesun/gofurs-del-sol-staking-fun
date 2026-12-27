/**
 * The turns at each rpc endpoint. Every request the app sends waits
 * here until its endpoint may be asked again. So the app stays under
 * the limits the endpoint publishes, which count the requests of this
 * computer, whoever they are made for.
 *
 * Each endpoint has its own lane, paced by its own limits
 * ({@link pacingFor}). Requests leave one at a time, at least
 * `intervalMs` apart. Heavy ones leave at least `heavyIntervalMs`
 * apart. Public endpoints cap those separately (`sendTransaction`,
 * `simulateTransaction`, `getProgramAccounts`). Never more than
 * `maxInFlight` requests are in flight at once. A request that finds its
 * lane idle and its interval passed leaves at once. So an occasional
 * request never waits.
 *
 * A lane is first in, first out, but for the urgent requests: those go
 * ahead of the others, in the order they came. They are the ones of a
 * transaction, which can land for about a minute only. Behind the reads
 * of many people it could wait for longer than that.
 *
 * Several queues can share the lanes (`request-queue.ts`), each with a
 * hold of its own. A request whose queue is held is passed over, and
 * keeps its place. So the hold of one queue never makes the request of
 * another wait.
 *
 * A waiter whose caller aborts leaves its lane at once, and the next one
 * waits for its own turn alone. A timer runs only while a lane has
 * waiters. So an idle process holds none, and the command-line tools
 * still exit.
 *
 * @module
 */
import type { RateLimits } from "../config/rpc-settings.ts";
import { steadyClock } from "../steady-clock.ts";

/** How one endpoint's requests are spaced. */
export interface Pacing {
  /** The least time between two requests, in milliseconds. */
  readonly intervalMs: number;
  /** The least time between two heavy requests; 0 for no extra cap. */
  readonly heavyIntervalMs: number;
  /** The most requests in flight at once, or `null` for no cap. */
  readonly maxInFlight: number | null;
}

/** The clock and the timers the lanes use; tests pass their own. */
export interface QueueClock {
  readonly now: () => number;
  readonly setTimer: (run: () => void, ms: number) => unknown;
  readonly clearTimer: (timer: unknown) => void;
}

/** A request that asks for its turn at an endpoint. */
export interface TurnAsk {
  /** The endpoint's id. */
  readonly lane: string;
  /** The endpoint's pacing; the latest given is used. */
  readonly pacing: Pacing;
  /** Whether the request is a heavy method. */
  readonly heavy: boolean;
  /** Whether it goes ahead of those that are not urgent. */
  readonly urgent: boolean;
  /** How long its queue is still held, in milliseconds; 0 for no hold. */
  readonly heldMs: () => number;
  /** The caller's signal; aborting leaves the lane. */
  readonly signal: AbortSignal | undefined;
}

/** The turns at every endpoint. */
export interface Lanes {
  /**
   * Waits for a request's turn.
   *
   * @returns A release, to call once the request has its answer.
   */
  readonly acquire: (ask: TurnAsk) => Promise<() => void>;
  /** Looks at every lane anew, as when a hold has ended early. */
  readonly look: () => void;
}

/** A request waiting for its turn. */
interface Waiter {
  readonly heavy: boolean;
  readonly urgent: boolean;
  readonly heldMs: () => number;
  readonly grant: (release: () => void) => void;
}

/** One endpoint's state. */
interface Lane {
  pacing: Pacing;
  lastMs: number;
  lastHeavyMs: number;
  inFlight: number;
  readonly waiters: Array<Waiter>;
  /** The lane's one timer, and when it is due. */
  timer: { readonly id: unknown; readonly at: number } | null;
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

/**
 * Makes the real clock, with its timers. Its time never goes back
 * (`lib/steady-clock.ts`): a request would otherwise wait for as long as
 * the computer's clock was set back.
 *
 * @returns The clock. Whoever compares times takes them from one clock.
 */
export function systemClock(): QueueClock {
  return {
    now: steadyClock(),
    setTimer: (run, ms) => setTimeout(run, ms),
    clearTimer: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
  };
}

/**
 * Makes the lanes.
 *
 * @param clock - The clock and timers.
 * @returns The lanes, with none in use yet.
 */
export function createLanes(clock: QueueClock): Lanes {
  const lanes = new Map<string, Lane>();

  const disarm = (lane: Lane): void => {
    if (lane.timer !== null) {
      clock.clearTimer(lane.timer.id);
      lane.timer = null;
    }
  };
  /*- Works out anew who goes next, and when. */
  const lookAgain = (lane: Lane): void => {
    disarm(lane);
    drain(lane);
  };
  /*- Looks at a lane again after a while. The soonest look stays: it
   *  works out the next one. */
  const schedule = (lane: Lane, ms: number): void => {
    const at = clock.now() + ms;
    if (lane.timer !== null && lane.timer.at <= at) {
      return;
    }
    disarm(lane);
    const id = clock.setTimer(() => {
      lane.timer = null;
      drain(lane);
    }, ms);
    lane.timer = { id, at };
  };
  /*- How long the first request that is not held must still wait. It is
   *  0 when it may go. It is null when it waits for a request in flight
   *  to finish. */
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
  /*- Lets a request go, once its turn has come. */
  const serve = (lane: Lane, place: number, head: Waiter): void => {
    const wait = waitFor(lane, head);
    if (wait === null) {
      return;
    }
    if (wait > 0) {
      schedule(lane, wait);
      return;
    }
    lane.waiters.splice(place, 1);
    lane.inFlight += 1;
    lane.lastMs = clock.now();
    if (head.heavy) {
      lane.lastHeavyMs = lane.lastMs;
    }
    head.grant(release(lane));
    drain(lane);
  };
  /*- Serves the first request that is not held. When each one is, the
   *  lane is looked at again as the first hold ends. */
  const drain = (lane: Lane): void => {
    let soonest = Number.POSITIVE_INFINITY;
    for (const [place, waiter] of lane.waiters.entries()) {
      const held = waiter.heldMs();
      if (held <= 0) {
        serve(lane, place, waiter);
        return;
      }
      soonest = Math.min(soonest, held);
    }
    if (lane.waiters.length > 0) {
      schedule(lane, soonest);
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
    acquire: ({ lane: id, pacing, heavy, urgent, heldMs, signal }) =>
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
          /*- The lane's timer may have been set for this one's turn. */
          lookAgain(lane);
          reject(signal?.reason);
        };
        const waiter: Waiter = {
          heavy,
          urgent,
          heldMs,
          grant: (done) => {
            signal?.removeEventListener("abort", onAbort);
            resolve(done);
          },
        };
        signal?.addEventListener("abort", onAbort, { once: true });
        const before = urgent
          ? lane.waiters.findIndex((other) => !other.urgent)
          : -1;
        lane.waiters.splice(
          before === -1 ? lane.waiters.length : before,
          0,
          waiter,
        );
        drain(lane);
      }),
    look: () => {
      for (const lane of lanes.values()) {
        lookAgain(lane);
      }
    },
  };
}
