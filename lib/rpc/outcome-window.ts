/**
 * The rpc decider fails over only from an rpc endpoint that is out of
 * service. This module tells whether one is. The share of its recent
 * requests that failed decides it. An endpoint is out of service once
 * failures are at least `thresholdPercent` of its requests. Only
 * requests in the last `windowMinutes` count. An endpoint asked nothing
 * in the window is in service, since being idle proves nothing.
 *
 * Every attempt the decider makes reports here, successes as well as
 * failures. A rate needs a denominator. Ten failures mean one thing
 * among twelve requests, and another among a thousand. Reporting a
 * failure is not deciding one.
 *
 * Outcomes are tallied per second, not kept one by one. So the memory
 * held is bounded however fast requests arrive. It is one small record
 * per second per endpoint. Seconds that leave the window are dropped
 * when the clock next crosses a second. Rebuilding the store drops
 * them. It also forgets endpoints nothing asks about any more. A
 * ceiling of an hour of seconds per endpoint bounds a clock that jumps
 * forward. That clock's future seconds would otherwise never age out.
 *
 * Endpoints are named by an id the decider chooses. It is a hash of the
 * endpoint's URL (`endpoint.ts`). So the tallies follow an endpoint
 * however the endpoint list changes.
 *
 * So each attempt is only counted, and the window's share of failures
 * decides. The tallies stay bounded, and follow each endpoint by its
 * id.
 *
 * @module
 */

/** One second's outcomes. */
interface Tally {
  ok: number;
  failed: number;
}

/** An endpoint's outcomes in the window, summed. */
export interface WindowTally {
  readonly ok: number;
  readonly failed: number;
}

/** The window, and what it decides. */
export interface OutcomeWindow {
  /** Records one attempt's outcome against its endpoint. */
  readonly note: (id: string, ok: boolean) => void;
  /** Whether the endpoint failed at least the threshold's share. */
  readonly outOfService: (id: string) => boolean;
  /** The endpoint's outcomes in the window, for the log. */
  readonly tally: (id: string) => WindowTally;
  /** Forgets an endpoint, so it is judged afresh when used again. */
  readonly clear: (id: string) => void;
}

/** What the window judges by. */
export interface OutcomeWindowOptions {
  /** How far back it looks. */
  readonly windowMinutes: number;
  /** The share of failures, in percent, that puts an endpoint out. */
  readonly thresholdPercent: number;
  /** The clock, in milliseconds. */
  readonly now: () => number;
}

/** The most seconds kept per endpoint: the longest window allowed. */
const MAX_SECONDS_KEPT = 60 * 60;

/**
 * Keeps the seconds still in the window, at most the ceiling's newest.
 *
 * @param bySecond - One endpoint's tallies.
 * @param oldest - The last second that has left the window.
 * @returns A new map; the input is untouched.
 */
function survivors(
  bySecond: ReadonlyMap<number, Tally>,
  oldest: number,
): Map<number, Tally> {
  const live = [...bySecond].filter(([second]) => second > oldest);
  const capped =
    live.length > MAX_SECONDS_KEPT
      ? live.sort((a, b) => b[0] - a[0]).slice(0, MAX_SECONDS_KEPT)
      : live;
  return new Map(capped);
}

/**
 * Makes a window.
 *
 * @param options - Its length, its threshold, and the clock.
 * @returns The window, empty.
 */
export function createOutcomeWindow(
  options: OutcomeWindowOptions,
): OutcomeWindow {
  const windowSeconds = options.windowMinutes * 60;
  let tallies = new Map<string, Map<number, Tally>>();
  const second = (): number => Math.floor(options.now() / 1000);
  const prune = (): void => {
    const oldest = second() - windowSeconds;
    const rebuilt = new Map<string, Map<number, Tally>>();
    for (const [id, bySecond] of tallies) {
      const kept = survivors(bySecond, oldest);
      if (kept.size > 0) {
        rebuilt.set(id, kept);
      }
    }
    tallies = rebuilt;
  };
  const tally = (id: string): WindowTally => {
    prune();
    let ok = 0;
    let failed = 0;
    for (const seconds of tallies.get(id)?.values() ?? []) {
      ok += seconds.ok;
      failed += seconds.failed;
    }
    return { ok, failed };
  };
  return {
    note: (id, ok) => {
      const now = second();
      let bySecond = tallies.get(id);
      let current = bySecond?.get(now);
      if (current === undefined) {
        prune();
        bySecond = tallies.get(id) ?? new Map<number, Tally>();
        tallies.set(id, bySecond);
        current = { ok: 0, failed: 0 };
        bySecond.set(now, current);
      }
      if (ok) {
        current.ok += 1;
      } else {
        current.failed += 1;
      }
    },
    outOfService: (id) => {
      const { ok, failed } = tally(id);
      const total = ok + failed;
      return total > 0 && (failed / total) * 100 >= options.thresholdPercent;
    },
    tally,
    clear: (id) => {
      tallies.delete(id);
    },
  };
}
