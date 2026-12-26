/**
 * Which rpc endpoint is in use, and when that changes. The rpc decider
 * sends each request to the endpoint selection names.
 *
 * - **At start**, every endpoint is checked. One serving another
 *   network is set aside for the run. The first healthy one is used,
 *   and none means no start ({@link RpcUnavailableError}).
 * - **A failure is a report, not a verdict.** Selection moves off an
 *   endpoint only once it is out of service. The failure rate
 *   (`outcome-window.ts`) says so. The endpoint must also still be the
 *   one in use. The move is one shared promise, and later reports find
 *   another endpoint in use. So ten concurrent failures move selection
 *   once. A list of one never moves.
 * - **A move checks before it commits.** The endpoints after the
 *   failing one are checked in turn, then those before it. The first
 *   healthy one takes over, for `stickyMinutes`. The endpoint left is
 *   judged afresh if it is used again.
 * - **The hold.** When none passes, the failing endpoint is checked
 *   last. If it passes, it stays. If not, every request waits in the
 *   queue for `allEndpointsDownPauseMinutes`: the hold. One line in
 *   capitals says so. Once the hold is over, the list starts
 *   over from the first endpoint.
 * - **Returning.** Once a failover's sticky window lapses, the first
 *   endpoint is checked in the background. Traffic stays where it is
 *   meanwhile. Selection returns to the first endpoint only if it
 *   passes. Otherwise selection stays another window. Nothing runs on a
 *   timer: checks start from requests.
 * - **One decision at a time.** A move and the return never overlap.
 *   While the return checks, a failure starts no move, though requests
 *   go on as usual. While a move runs, no return starts. Overlapping,
 *   the return could switch back to the first endpoint. Just after
 *   that, the move could hold every request.
 *
 * So a failure moves selection only once the rate says so. Each move
 * and each return checks the endpoint it switches to.
 *
 * @module
 */
import type { FailoverSettings } from "../config/rpc-settings.ts";
import type { Endpoint } from "./endpoint.ts";
import { describeHealth, type Health } from "./health.ts";
import type { OutcomeWindow } from "./outcome-window.ts";
import type { RequestQueue } from "./request-queue.ts";
import { RpcUnavailableError } from "./rpc-errors.ts";

/** What selection reaches. */
export interface SelectionDeps {
  /** The network's name, for messages. */
  readonly network: string;
  /** The failure rate of each endpoint. */
  readonly window: OutcomeWindow;
  /** Where the hold is engaged. */
  readonly queue: Pick<RequestQueue, "hold">;
  /** Checks one endpoint's health. */
  readonly probe: (endpoint: Endpoint) => Promise<Health>;
  /** When to move, and for how long. */
  readonly failover: FailoverSettings;
  /** The clock, in milliseconds. */
  readonly now: () => number;
  /** Writes one line to the log. */
  readonly log: (line: string) => void;
}

/** An endpoint's place and state, as the page shows it. */
export interface EndpointStatus {
  readonly name: string;
  /** Whether it is first in the list. */
  readonly primary: boolean;
  /**
   * In use, failing, down, serving another network, or a standby. The
   * failure rate says when it is failing. It is down when its last
   * check found it unreachable or unhealthy. A standby is ready to take
   * over.
   */
  readonly state: "in use" | "standby" | "failing" | "down" | "other network";
}

/** Selection's answers and changes. */
export interface Selection {
  /** The endpoint requests go to now. */
  readonly current: () => Endpoint;
  /**
   * Reports that a request to an endpoint failed. It resolves once any
   * move it causes has settled.
   */
  readonly reportFailure: (failed: Endpoint) => Promise<void>;
  /** Checks every endpoint, and picks the first healthy one. */
  readonly start: () => Promise<void>;
  /** The endpoints, in order. */
  readonly endpoints: () => ReadonlyArray<Endpoint>;
  /** The endpoints not set aside for serving another network, in order. */
  readonly usable: () => ReadonlyArray<Endpoint>;
  /** Each endpoint's place and state. */
  readonly status: () => ReadonlyArray<EndpointStatus>;
  /** Stops moving and holding, for a shutdown. */
  readonly stop: () => void;
}

/**
 * Makes the selection over a list.
 *
 * @param initial - The endpoints, in failover order; at least one.
 * @param deps - The rate, the queue, the health check, the settings.
 * @returns The selection, on the first endpoint until started.
 * @throws When the list is empty.
 */
export function createSelection(
  initial: ReadonlyArray<Endpoint>,
  deps: SelectionDeps,
): Selection {
  const [head] = initial;
  if (head === undefined) {
    throw new Error("an rpc selection needs at least one endpoint");
  }
  const list = initial;
  let active: Endpoint = head;
  const excluded = new Map<string, string>();
  let stickyUntil = 0;
  let restart = false;
  let moving: Promise<void> | null = null;
  let returning: Promise<void> | null = null;
  let stopped = false;
  const stickyMs = deps.failover.stickyMinutes * 60_000;
  const { log } = deps;

  /*- What each endpoint's last check found, for its status. */
  const lastHealth = new Map<string, Health["kind"]>();
  const check = async (endpoint: Endpoint): Promise<Health> => {
    const health = await deps.probe(endpoint);
    lastHealth.set(endpoint.id, health.kind);
    return health;
  };
  const isDown = (endpoint: Endpoint): boolean => {
    const kind = lastHealth.get(endpoint.id);
    return kind === "unreachable" || kind === "unhealthy";
  };
  const listed = (): ReadonlyArray<Endpoint> => list;
  const usable = (): ReadonlyArray<Endpoint> =>
    listed().filter((endpoint) => !excluded.has(endpoint.id));
  const first = (): Endpoint => usable()[0] ?? active;
  const exclude = (endpoint: Endpoint, genesis: string): void => {
    excluded.set(endpoint.id, genesis);
    log(
      `[rpc] ${endpoint.name} serves another network (genesis ${genesis}), ` +
        `not ${deps.network}: not used`,
    );
  };
  /** Starts the sticky window, unless the endpoint is the first. */
  const use = (endpoint: Endpoint): void => {
    active = endpoint;
    stickyUntil = endpoint === first() ? 0 : deps.now() + stickyMs;
    restart = false;
  };

  /** Checks the first endpoint, and returns to it if it passes. */
  const tryReturn = async (): Promise<void> => {
    const to = first();
    const from = active;
    const health = await check(to);
    /*- Selection moved meanwhile: that move decides. */
    if (stopped || active !== from) {
      return;
    }
    if (health.kind === "wrong-network") {
      exclude(to, health.genesis);
    } else if (health.kind === "healthy") {
      use(to);
      log(`[rpc] back to ${to.name}, from ${from.name}`);
    } else {
      stickyUntil = deps.now() + stickyMs;
      log(
        `[rpc] ${to.name} is still ${describeHealth(health)}; staying on ` +
          `${from.name} another ${deps.failover.stickyMinutes} min`,
      );
    }
  };

  /** Moves to the first healthy endpoint after `from`, or holds. */
  const move = async (from: Endpoint): Promise<void> => {
    const tally = deps.window.tally(from.id);
    const items = usable();
    const at = items.indexOf(from);
    const candidates = [
      ...items.slice(at + 1),
      ...items.slice(0, Math.max(0, at)),
    ];
    for (const candidate of candidates) {
      const health = await check(candidate);
      if (stopped) {
        return;
      }
      if (health.kind === "healthy") {
        use(candidate);
        deps.window.clear(from.id);
        const total = tally.ok + tally.failed;
        log(
          `[rpc] FAILOVER: ${from.name} failed ${tally.failed} of ${total} ` +
            `requests (${Math.round((tally.failed / Math.max(1, total)) * 100)}%) ` +
            `in ${deps.failover.rateDurationMinutes} min; now using ` +
            `${candidate.name}` +
            (stickyUntil === 0
              ? ""
              : ` for ${deps.failover.stickyMinutes} min`),
        );
        return;
      }
      if (health.kind === "wrong-network") {
        exclude(candidate, health.genesis);
      } else {
        log(
          `[rpc] ${candidate.name} cannot take over: ${describeHealth(health)}`,
        );
      }
    }
    await holdUnlessHealthy(from);
  };

  /**
   * Stays on `from` if it passes its check; holds every request if not.
   *
   * @param from - The endpoint whose failures started the move.
   */
  const holdUnlessHealthy = async (from: Endpoint): Promise<void> => {
    const own = await check(from);
    if (stopped) {
      return;
    }
    if (own.kind === "healthy") {
      deps.window.clear(from.id);
      log(
        `[rpc] no other endpoint is healthy; staying on ${from.name}, ` +
          "which passes its health check",
      );
      return;
    }
    for (const endpoint of list) {
      deps.window.clear(endpoint.id);
    }
    const pauseMs = deps.failover.allEndpointsDownPauseMinutes * 60_000;
    const failed = `ALL ${usable().length} RPC ENDPOINT(S) FAILED; LAST WAS ${from.name}.`;
    if (pauseMs === 0) {
      use(first());
      log(
        `[rpc] ${failed} NO HOLD IS SET: STARTING OVER FROM ${first().name} NOW.`,
      );
      return;
    }
    const until = deps.queue.hold(pauseMs);
    stickyUntil = until;
    restart = true;
    log(
      `[rpc] ${failed} HOLDING EVERY RPC REQUEST FOR ` +
        `${deps.failover.allEndpointsDownPauseMinutes} MIN, UNTIL ` +
        `${new Date(until).toISOString()}, THEN STARTING OVER FROM ` +
        `${first().name}.`,
    );
  };

  /** Checks every endpoint in order; picks the first healthy one. */
  const pick = async (): Promise<Endpoint | null> => {
    let chosen: Endpoint | null = null;
    for (const endpoint of list) {
      const health = await check(endpoint);
      if (health.kind === "wrong-network") {
        exclude(endpoint, health.genesis);
        continue;
      }
      log(`[rpc] ${endpoint.name}: ${describeHealth(health)}`);
      if (chosen === null && health.kind === "healthy") {
        chosen = endpoint;
      }
    }
    return chosen;
  };

  return {
    current: () => {
      const lapsed = stickyUntil !== 0 && deps.now() >= stickyUntil;
      if (!stopped && lapsed && active !== first()) {
        if (restart) {
          use(first());
          log(`[rpc] the hold is over: starting over from ${active.name}`);
        } else if (moving === null) {
          /*- One decision at a time: no return while a move runs. */
          returning ??= tryReturn().finally(() => {
            returning = null;
          });
        }
      }
      return active;
    },
    reportFailure: (failed) => {
      /*- A failure counts only from the endpoint in use. No failure
       *  starts a move while the return checks: one decision at a
       *  time (`spec/rpc-failover.pml`). */
      if (
        stopped ||
        returning !== null ||
        failed !== active ||
        usable().length < 2 ||
        !deps.window.outOfService(failed.id)
      ) {
        return moving ?? Promise.resolve();
      }
      moving ??= move(failed).finally(() => {
        moving = null;
      });
      return moving;
    },
    start: async () => {
      const chosen = await pick();
      if (chosen === null) {
        throw new RpcUnavailableError(
          `No rpc endpoint for ${deps.network} answered as a healthy node ` +
            `of that network: tried ${list.length}. Check this machine's ` +
            "connection, then the endpoints in config/defaults/rpc.json.",
        );
      }
      use(chosen);
      log(`[rpc] using ${chosen.name}`);
    },
    endpoints: listed,
    usable,
    status: () =>
      listed().map((endpoint, index) => ({
        name: endpoint.name,
        primary: index === 0,
        state: excluded.has(endpoint.id)
          ? "other network"
          : endpoint === active
            ? "in use"
            : deps.window.outOfService(endpoint.id)
              ? "failing"
              : isDown(endpoint)
                ? "down"
                : "standby",
      })),
    stop: () => {
      stopped = true;
    },
  };
}
