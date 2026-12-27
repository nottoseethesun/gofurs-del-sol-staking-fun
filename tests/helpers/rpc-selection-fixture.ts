/**
 * A selection over scripted endpoints, for tests of
 * `lib/rpc/selection.ts`. Each endpoint's health is what the test says
 * it is. Any one check can be made to wait, so that other work runs
 * meanwhile. A fake clock moves time, and the hold is recorded rather
 * than engaged.
 *
 * The failover settings here are 40% in 3 minutes, a sticky window of
 * 30 minutes and a hold of 7 minutes. None is the shipped value.
 *
 * @module
 */
import assert from "node:assert/strict";
import type { Endpoint } from "../../lib/rpc/endpoint.ts";
import type { Health } from "../../lib/rpc/health.ts";
import {
  createOutcomeWindow,
  type OutcomeWindow,
} from "../../lib/rpc/outcome-window.ts";
import { createSelection, type Selection } from "../../lib/rpc/selection.ts";
import { logInto } from "./base-log.ts";
import { fakeClock, settle } from "./fake-clock.ts";

/** A check that passes. */
export const HEALTHY: Health = { kind: "healthy", slot: 100n };

/** A check that found the endpoint unreachable. */
export const DOWN: Health = { kind: "unreachable", reason: "HTTP 503" };

/** Why each failed request of an endpoint failed. */
export const REFUSED = "HTTP 500";

/** A check that found the endpoint behind. */
export const BEHIND: Health = { kind: "unhealthy", reason: "60 slots behind" };

/** A check that found the endpoint on another network. */
export const ELSEWHERE: Health = { kind: "wrong-network", genesis: "other" };

/** The fixture's sticky window, in milliseconds. */
export const STICKY_MS = 30 * 60_000;

/** The fixture's hold, in milliseconds. */
export const HOLD_MS = 7 * 60_000;

/** A health check made to wait, so that other work can run meanwhile. */
export interface PausedCheck {
  /** Resolves once the check has begun. */
  readonly reached: Promise<void>;
  /** Lets it finish, with the endpoint's health as scripted then. */
  readonly release: () => void;
}

/** A selection, and what a test scripts and reads of it. */
export interface SelectionFixture {
  /** The selection under test. */
  readonly selection: Selection;
  /** Each endpoint's health, by name; a test sets it. */
  readonly health: Map<string, Health>;
  /**
   * What is said of each endpoint that asked for a long rest, by name; a
   * test sets it.
   */
  readonly rests: Map<string, string>;
  /** The name of each endpoint checked, in order. */
  readonly probed: Array<string>;
  /** The length of each hold engaged, in milliseconds. */
  readonly holds: Array<number>;
  /** Every line logged, in order. */
  readonly lines: Array<string>;
  /** The failure rate the selection reads. */
  readonly window: OutcomeWindow;
  /** Moves the clock. */
  readonly advance: (ms: number) => Promise<void>;
  /** Finds an endpoint by name. */
  readonly byName: (name: string) => Endpoint;
  /** Counts one failed request of an endpoint, and reports it. */
  readonly fail: (name: string) => Promise<void>;
  /** Makes the next check of an endpoint wait until released. */
  readonly pause: (name: string) => PausedCheck;
}

/**
 * A fake endpoint; selection never sends through it.
 *
 * @param name - Its name, which its id is made from.
 * @returns The endpoint.
 */
function scripted(name: string): Endpoint {
  return {
    id: `id-${name}`,
    name,
    pacing: { intervalMs: 0, heavyIntervalMs: 0, maxInFlight: null },
    unserved: new Set(),
    attempt: async () => {
      throw new Error("selection sends nothing");
    },
    redact: (text) => text,
  };
}

/**
 * A selection over scripted endpoints, on a fake clock. Every endpoint
 * is healthy until the test says otherwise.
 *
 * @param names - The endpoints, in failover order.
 * @param pauseMinutes - The hold's length, in minutes.
 * @returns The selection, its endpoints, and what it did.
 */
export function selectionFixture(
  names: ReadonlyArray<string> = ["a", "b", "c"],
  pauseMinutes = 7,
): SelectionFixture {
  const { clock, advance } = fakeClock();
  const health = new Map<string, Health>(names.map((name) => [name, HEALTHY]));
  const rests = new Map<string, string>();
  const waiting = new Map<
    string,
    { readonly begin: () => void; readonly until: Promise<void> }
  >();
  const probed: Array<string> = [];
  const holds: Array<number> = [];
  const lines: Array<string> = [];
  const window = createOutcomeWindow({
    windowMinutes: 3,
    thresholdPercent: 40,
    now: clock.now,
  });
  const endpoints = names.map(scripted);
  const selection = createSelection(endpoints, {
    network: "test-net",
    window,
    queue: {
      hold: (ms) => {
        holds.push(ms);
        return clock.now() + ms;
      },
    },
    probe: async (endpoint) => {
      probed.push(endpoint.name);
      await settle();
      const paused = waiting.get(endpoint.name);
      if (paused !== undefined) {
        waiting.delete(endpoint.name);
        paused.begin();
        await paused.until;
      }
      return health.get(endpoint.name) ?? DOWN;
    },
    longRest: ({ name }) => rests.get(name) ?? null,
    failover: {
      ratePercentage: 40,
      rateDurationMinutes: 3,
      stickyMinutes: 30,
      allEndpointsDownPauseMinutes: pauseMinutes,
    },
    now: clock.now,
    log: logInto(lines),
  });
  const byName = (name: string): Endpoint => {
    const found = endpoints.find((candidate) => candidate.name === name);
    assert.ok(found !== undefined, `no endpoint is named ${name}`);
    return found;
  };
  const fail = (name: string): Promise<void> => {
    window.note(byName(name).id, false);
    return selection.reportFailure(byName(name), REFUSED);
  };
  const pause = (name: string): PausedCheck => {
    let begin = (): void => {};
    let release = (): void => {};
    const reached = new Promise<void>((resolve) => {
      begin = resolve;
    });
    const until = new Promise<void>((resolve) => {
      release = resolve;
    });
    waiting.set(name, { begin, until });
    return { reached, release: () => release() };
  };
  return {
    selection,
    health,
    rests,
    probed,
    holds,
    lines,
    window,
    advance,
    byName,
    fail,
    pause,
  };
}

/**
 * The names of some endpoints, in order.
 *
 * @param endpoints - The endpoints.
 * @returns Their names.
 */
export function namesOf(endpoints: ReadonlyArray<Endpoint>): Array<string> {
  return endpoints.map(({ name }) => name);
}
