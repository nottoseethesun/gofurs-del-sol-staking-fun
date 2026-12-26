/**
 * The queue of one rpc decider. Every request the decider sends waits
 * for its turn at its endpoint (`lanes.ts`). And a hold can stop every
 * request of the decider at once.
 *
 * **The hold.** When no endpoint is left answering, the decider holds
 * every request for a pause. It does so rather than hammering dead
 * hosts. A hold extends, never shortens. A second report of the same
 * outage must not cut the first one's wait. Requests keep queueing
 * meanwhile, in the process's memory. They leave in order when the hold
 * lifts. The lift is announced once.
 *
 * {@link RequestQueue.stop} ends any hold for good, for a shutdown.
 *
 * Deciders that ask the same endpoints share the lanes, and each has a
 * hold of its own. So together they stay under each endpoint's limits,
 * and one that is held keeps none of the others waiting.
 *
 * @module
 */
import {
  createLanes,
  type Lanes,
  type Pacing,
  type QueueClock,
} from "./lanes.ts";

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
  /** Ends any hold, and refuses new ones: for a shutdown. */
  readonly stop: () => void;
}

/**
 * Makes a queue.
 *
 * @param clock - The clock.
 * @param onHoldLifted - Called once each time a hold ends on its own.
 * @param lanes - The turns at each endpoint; lanes of its own when
 *   omitted.
 * @returns The queue.
 */
export function createRequestQueue(
  clock: QueueClock,
  onHoldLifted: () => void,
  lanes: Lanes = createLanes(clock),
): RequestQueue {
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
  return {
    acquire: (lane, pacing, heavy, signal) =>
      lanes.acquire({ lane, pacing, heavy, heldMs: holdLeft, signal }),
    hold: (ms) => {
      if (stopped || !Number.isFinite(ms) || ms <= 0) {
        return holdUntil;
      }
      holdUntil = Math.max(holdUntil, clock.now() + ms);
      return holdUntil;
    },
    holdRemainingMs: holdLeft,
    stop: () => {
      stopped = true;
      holdUntil = 0;
      lanes.look();
    },
  };
}
