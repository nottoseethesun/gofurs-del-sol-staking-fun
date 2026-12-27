/**
 * Which rpc endpoint is in use, and when that changes. The rpc decider
 * sends each request to the endpoint selection names.
 *
 * - **At start**, every endpoint is checked. One serving another
 *   network is set aside for the run. The first healthy one is used,
 *   and none means no start ({@link RpcUnavailableError}).
 * - **An order that a person set starts from the top.** Its endpoints
 *   are checked one by one, only until one is healthy. How the others
 *   stand is known already, from the app's own start
 *   (`endpoint-records.ts`).
 * - **A failure is a report, not a verdict.** Selection moves off an
 *   endpoint only once it is out of service. The failure rate
 *   (`outcome-window.ts`) says so, or the endpoint does itself, by
 *   asking for a long rest (`rests.ts`). The endpoint must also still be
 *   the one in use. The move is one shared promise, and later reports
 *   find another endpoint in use. So ten concurrent failures move
 *   selection once. A list of one never moves.
 * - **A move checks before it commits.** The endpoints after the
 *   failing one are checked in turn, then those before it. The first
 *   healthy one takes over, for `stickyMinutes`. The endpoint left is
 *   judged afresh if it is used again.
 * - **The hold.** When none passes, the failing endpoint is checked
 *   last. If it passes, it stays. If not, every request waits in the
 *   queue for `allEndpointsDownPauseMinutes`: the hold. One line in
 *   capitals says so. Once the hold is over, the list starts
 *   over from the first endpoint. A request that was under way when
 *   the hold began can still fail. It starts no move, which would put
 *   another endpoint in the first one's place.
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
 * So a failure moves selection only once its endpoint is out of service.
 * Each move and each return checks the endpoint it switches to.
 *
 * @module
 */
import type { FailoverSettings } from "../config/rpc-settings.ts";
import type { Log } from "../log/log.ts";
import { newStanding, type EndpointStanding } from "./endpoint-records.ts";
import type { Endpoint } from "./endpoint.ts";
import { describeHealth, type Health } from "./health.ts";
import type { OutcomeWindow } from "./outcome-window.ts";
import type { RequestQueue } from "./request-queue.ts";
import { RpcStoppedError, RpcUnavailableError } from "./rpc-errors.ts";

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
  /**
   * What is said of an endpoint that asked for a rest too long to be
   * waited out, such as `asks for a rest of 30 min`; `null` for any
   * other.
   */
  readonly longRest: (endpoint: Endpoint) => string | null;
  /**
   * How the endpoints were found to stand, by every selection that has
   * them; a record of its own when omitted.
   */
  readonly standing?: EndpointStanding;
  /** When to move, and for how long. */
  readonly failover: FailoverSettings;
  /** The clock, in milliseconds. */
  readonly now: () => number;
  /** The log. */
  readonly log: Log;
}

/** An endpoint's place and state, as the page shows it. */
export interface EndpointStatus {
  readonly name: string;
  /** Whether it is first in the list. */
  readonly primary: boolean;
  /**
   * In use, failing, down, serving another network, a standby, or not
   * checked yet. The failure rate says when it is failing. It is down
   * when its last check found it unreachable or unhealthy, or when
   * selection left it for its failures. A standby is ready to take
   * over. None is in use before the first healthy one was picked.
   */
  readonly state:
    "in use" | "standby" | "failing" | "down" | "other network" | "unchecked";
  /**
   * What was found wrong when it was last asked. It is said of one that
   * is down, and of the one in use while that one fails; else `null`.
   */
  readonly why: string | null;
}

/** Selection's answers and changes. */
export interface Selection {
  /** The endpoint requests go to now. */
  readonly current: () => Endpoint;
  /**
   * Reports that a request to an endpoint failed. It resolves once any
   * move it causes has settled.
   *
   * @param failed - The endpoint.
   * @param reason - Why, for its status, in words that hold no key.
   */
  readonly reportFailure: (failed: Endpoint, reason: string) => Promise<void>;
  /** Reports that an endpoint answered a request: it is not down. */
  readonly reportAnswer: (endpoint: Endpoint) => void;
  /**
   * Checks every endpoint, and picks the first healthy one.
   *
   * @throws {RpcUnavailableError} When none is healthy.
   * @throws {RpcStoppedError} When it is stopped meanwhile.
   */
  readonly start: () => Promise<void>;
  /**
   * Checks the endpoints in order until one is healthy, and picks it.
   *
   * @throws {RpcUnavailableError} When none is healthy.
   * @throws {RpcStoppedError} When it is stopped meanwhile.
   */
  readonly startFromTop: () => Promise<void>;
  /** Whether an endpoint was picked. */
  readonly isStarted: () => boolean;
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
 * @param deps - The rate, the queue, the health check, the settings,
 *   and what is known of the endpoints.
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
  /*- Whether one was picked. Before that, `active` is only a place to
   *  start from, and the status says that none is in use. */
  let picked = false;
  /*- What was found wrong with each endpoint when it was last checked,
   *  or left: for the status alone. */
  const standing = deps.standing ?? newStanding();
  const { wrong } = standing;
  /*- The endpoints of another network: those known at first, and those
   *  this selection finds. So the one in use is never set aside by what
   *  another selection found. */
  const excluded = new Map(standing.excluded);
  let stickyUntil = 0;
  let restart = false;
  let moving: Promise<void> | null = null;
  let returning: Promise<void> | null = null;
  let stopped = false;
  const stickyMs = deps.failover.stickyMinutes * 60_000;
  const { log } = deps;

  /*- Why a request to each endpoint last failed: for the status. */
  const lastFailure = new Map<string, string>();
  const isOut = (endpoint: Endpoint): boolean =>
    deps.window.outOfService(endpoint.id) || deps.longRest(endpoint) !== null;
  const check = async (endpoint: Endpoint): Promise<Health> => {
    const health = await deps.probe(endpoint);
    wrong.set(
      endpoint.id,
      health.kind === "unreachable" || health.kind === "unhealthy"
        ? health.reason
        : null,
    );
    return health;
  };
  const standingOf = (
    endpoint: Endpoint,
  ): Pick<EndpointStatus, "state" | "why"> => {
    const rest = deps.longRest(endpoint);
    const found = rest === null ? wrong.get(endpoint.id) : `it ${rest}`;
    const failing = rest === null && deps.window.outOfService(endpoint.id);
    if (excluded.has(endpoint.id)) {
      return { state: "other network", why: null };
    }
    if (picked && endpoint === active) {
      const why = failing ? lastFailure.get(endpoint.id) : found;
      return { state: "in use", why: why ?? null };
    }
    if (failing) {
      return { state: "failing", why: null };
    }
    if (found === undefined) {
      return { state: "unchecked", why: null };
    }
    return { state: found === null ? "standby" : "down", why: found };
  };
  const usable = (): ReadonlyArray<Endpoint> =>
    list.filter((endpoint) => !excluded.has(endpoint.id));
  const first = (): Endpoint => usable()[0] ?? active;
  const exclude = (endpoint: Endpoint, genesis: string): void => {
    excluded.set(endpoint.id, genesis);
    standing.excluded.set(endpoint.id, genesis);
    log.warn(
      `[rpc] ${endpoint.name} serves another network (genesis ${genesis}), ` +
        `not ${deps.network}: not used`,
    );
  };
  /** Whether every request is held now. */
  const holding = (): boolean => restart && deps.now() < stickyUntil;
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
      log.info(`[rpc] back to ${to.name}, from ${from.name}`);
    } else {
      stickyUntil = deps.now() + stickyMs;
      log.warn(
        `[rpc] ${to.name} is still ${describeHealth(health)}; staying on ` +
          `${from.name} another ${deps.failover.stickyMinutes} min`,
      );
    }
  };

  /** Says why an endpoint is out of service, for the log. */
  const whyOut = (endpoint: Endpoint): string => {
    const { ok, failed } = deps.window.tally(endpoint.id);
    const total = ok + failed;
    return (
      deps.longRest(endpoint) ??
      `failed ${failed} of ${total} requests ` +
        `(${Math.round((failed / Math.max(1, total)) * 100)}%) ` +
        `in ${deps.failover.rateDurationMinutes} min`
    );
  };

  /** Moves to the first healthy endpoint after `from`, or holds. */
  const move = async (from: Endpoint): Promise<void> => {
    const why = whyOut(from);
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
        wrong.set(from.id, lastFailure.get(from.id) ?? null);
        log.warn(
          `[rpc] FAILOVER: ${from.name} ${why}; now using ${candidate.name}` +
            (stickyUntil === 0
              ? ""
              : ` for ${deps.failover.stickyMinutes} min`),
        );
        return;
      }
      if (health.kind === "wrong-network") {
        exclude(candidate, health.genesis);
      } else {
        log.warn(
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
      log.warn(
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
      log.warn(
        `[rpc] ${failed} NO HOLD IS SET: STARTING OVER FROM ${first().name} NOW.`,
      );
      return;
    }
    const until = deps.queue.hold(pauseMs);
    stickyUntil = until;
    restart = true;
    log.warn(
      `[rpc] ${failed} HOLDING EVERY RPC REQUEST FOR ` +
        `${deps.failover.allEndpointsDownPauseMinutes} MIN, UNTIL ` +
        `${new Date(until).toISOString()}, THEN STARTING OVER FROM ` +
        `${first().name}.`,
    );
  };

  /** Checks an endpoint for a start, and says whether it is healthy. */
  const passes = async (endpoint: Endpoint): Promise<boolean> => {
    const health = await check(endpoint);
    if (stopped) {
      throw new RpcStoppedError();
    }
    if (health.kind === "wrong-network") {
      exclude(endpoint, health.genesis);
      return false;
    }
    const found = `[rpc] ${endpoint.name}: ${describeHealth(health)}`;
    if (health.kind !== "healthy") {
      log.warn(found);
      return false;
    }
    /*- A start that found none healthy can be made again. */
    excluded.delete(endpoint.id);
    standing.excluded.delete(endpoint.id);
    log.info(found);
    return true;
  };

  /** Checks every endpoint in order; picks the first healthy one. */
  const pick = async (): Promise<Endpoint | null> => {
    let chosen: Endpoint | null = null;
    for (const endpoint of list) {
      if (await passes(endpoint)) {
        chosen ??= endpoint;
      }
    }
    return chosen;
  };

  /** Checks the endpoints in order, until one is healthy. */
  const pickFirst = async (): Promise<Endpoint | null> => {
    for (const endpoint of usable()) {
      if (await passes(endpoint)) {
        return endpoint;
      }
    }
    return null;
  };

  /**
   * Puts the endpoint that was picked in use.
   *
   * @param chosen - The endpoint; `null` when none is healthy.
   * @param none - What is said when none is.
   */
  const begin = (chosen: Endpoint | null, none: string): void => {
    if (chosen === null) {
      throw new RpcUnavailableError(none);
    }
    use(chosen);
    picked = true;
    log.info(`[rpc] using ${chosen.name}`);
  };

  return {
    current: () => {
      const lapsed = stickyUntil !== 0 && deps.now() >= stickyUntil;
      if (!stopped && lapsed && active !== first()) {
        if (restart) {
          use(first());
          log.info(`[rpc] the hold is over: starting over from ${active.name}`);
        } else if (moving === null) {
          /*- One decision at a time: no return while a move runs. */
          returning ??= tryReturn().finally(() => {
            returning = null;
          });
        }
      }
      return active;
    },
    reportFailure: (failed, reason) => {
      lastFailure.set(failed.id, reason);
      /*- A failure counts only from the endpoint in use. No failure
       *  starts a move while the return checks: one decision at a
       *  time (`spec/rpc-failover.pml`). And none does during the
       *  hold, after which the list starts over. */
      if (
        stopped ||
        returning !== null ||
        holding() ||
        failed !== active ||
        usable().length < 2 ||
        !isOut(failed)
      ) {
        return moving ?? Promise.resolve();
      }
      moving ??= move(failed).finally(() => {
        moving = null;
      });
      return moving;
    },
    reportAnswer: (endpoint) => {
      wrong.set(endpoint.id, null);
    },
    start: async () => {
      begin(
        await pick(),
        `No rpc endpoint for ${deps.network} answered as a healthy node ` +
          `of that network: tried ${list.length}. Check this machine's ` +
          "connection, then the endpoints in config/defaults/rpc.json.",
      );
    },
    startFromTop: async () => {
      begin(
        await pickFirst(),
        "None of the network's rpc endpoints answers as it should right " +
          "now. Settings, Network Connection, says what is wrong with each. " +
          "They are asked again with the next request.",
      );
    },
    isStarted: () => picked,
    usable,
    status: () =>
      list.map((endpoint, index) => ({
        name: endpoint.name,
        primary: index === 0,
        ...standingOf(endpoint),
      })),
    stop: () => {
      stopped = true;
    },
  };
}
