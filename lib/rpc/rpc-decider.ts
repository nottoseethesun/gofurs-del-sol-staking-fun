/**
 * The rpc decider: the one way this project reaches the chain. Every
 * kit RPC call, from every app and tool, passes through
 * {@link RpcDecider.rpc}. Its transport decides which endpoint answers
 * the call. It also decides what to do when one does not. A lint rule
 * (`eslint.config.ts`) forbids building a kit RPC anywhere else.
 *
 * For each request, the transport:
 *
 * 1. waits its turn in the queue (`request-queue.ts`). The request is
 *    paced by the endpoint's published limits, and held while a hold
 *    runs;
 * 2. sends it to the endpoint selection names (`selection.ts`);
 * 3. classifies the outcome (`classify.ts`), and reports it to the
 *    failure rate (`outcome-window.ts`);
 * 4. on the endpoint's fault, reports the failure. The report moves
 *    selection once the rate says so. Then the transport asks the same
 *    endpoint again, `retryDelayMs` later. If selection moved, it asks
 *    the new endpoint without that delay. It asks until it is answered
 *    or the caller gives up. A rate limit waits out the endpoint's
 *    `Retry-After`, for every caller: one that waits its turn in the
 *    queue already, too. A method the endpoint cannot
 *    serve tries the next endpoint, for this request alone. So does a
 *    method `rpc.json` says the endpoint does not serve, before it is
 *    asked. When no endpoint in use serves the
 *    method, the request fails at once with a message that says so.
 *    The request's own answer, and a result, go back as they came.
 *
 * This loop is the one retry for every rpc call. Kit's transport puts
 * every call through this loop, with no wrapper to forget. The loop
 * never gives up of its own accord. A caller that needs a bound passes
 * an abort signal, as a send does. No other code retries an rpc call. A
 * caller may poll for the chain to change. But a call this loop hands
 * back failed is final.
 *
 * The decider also keeps the highest slot seen in a confirmed answer.
 * The chain client passes that slot as `minContextSlot`. So a node that
 * is behind answers "not yet" instead of stale data. And the decider
 * checks an endpoint's health (`health.ts`) for selection.
 *
 * A request's retries are logged. Then one line says how the request
 * was answered in the end. A log that takes the `verbose` lines has one
 * for every answer, with how long it took. An endpoint appears in logs
 * by its name only. A URL can carry an api key.
 * {@link RpcDecider.stopWaiting} ends holds, retries and health checks
 * for a shutdown.
 *
 * A decider's endpoint list is fixed. The providers of the chain's past
 * are a list the person can change, so they have a decider of their
 * own, and each new list gets a new one (`lib/chain/past-chain.ts`).
 *
 * @module
 */
import {
  createSolanaRpcFromTransport,
  type Rpc,
  type RpcTransport,
  type SolanaRpcApi,
} from "@solana/kit";
import type { RpcSettings } from "../config/rpc-settings.ts";
import type { Log } from "../log/log.ts";
import {
  classifyResponse,
  classifyThrown,
  holdsResult,
  rpcErrorOf,
  thrownText,
  type Verdict,
} from "./classify.ts";
import {
  HTTP_ATTEMPTS,
  endpointFrom,
  type AttemptFactory,
  type Endpoint,
} from "./endpoint.ts";
import {
  RpcAnswerError,
  checkHealth,
  type Health,
  type PastCheck,
  type SlotReading,
} from "./health.ts";
import { createOutcomeWindow } from "./outcome-window.ts";
import {
  SYSTEM_CLOCK,
  createRequestQueue,
  type QueueClock,
} from "./request-queue.ts";
import {
  NOT_RPC,
  RpcMethodUnservedError,
  RpcStoppedError,
} from "./rpc-errors.ts";
import { createSelection, type EndpointStatus } from "./selection.ts";

/** What the decider reaches. */
export interface RpcDeciderDeps {
  /** The network's rpc settings, from `rpc.json`. */
  readonly settings: RpcSettings;
  /** The genesis hash every endpoint must answer. */
  readonly genesisHash: string;
  /**
   * What each endpoint must keep of the chain's past; nothing is asked
   * of it when omitted.
   */
  readonly past?: PastCheck;
  /**
   * The highest slot the app has seen at the endpoints of another
   * decider. An endpoint far behind it fails its check, as one far
   * behind this decider's own does. The reads are not held to it.
   */
  readonly seenElsewhere?: () => bigint;
  /** The log. */
  readonly log: Log;
  /** The clock and timers; tests pass their own. */
  readonly clock?: QueueClock;
  /** Builds how a request is sent; tests pass fakes. */
  readonly attemptFor?: AttemptFactory;
}

/** What the page and the logs may know of the decider: names only. */
export interface RpcStatus {
  readonly network: string;
  /** The endpoint in use. */
  readonly current: string;
  /** How long the hold has left; 0 when there is none. */
  readonly holdRemainingMs: number;
  readonly endpoints: ReadonlyArray<EndpointStatus>;
}

/** The decider. */
export interface RpcDecider {
  /** The kit RPC every call goes through. */
  readonly rpc: Rpc<SolanaRpcApi>;
  /** Checks every endpoint, and picks one; throws when none is healthy. */
  readonly start: () => Promise<void>;
  /** The highest slot seen in a confirmed answer; 0 before any. */
  readonly slotFloor: () => bigint;
  readonly status: () => RpcStatus;
  /** Ends holds, retries and health checks, for a shutdown. */
  readonly stopWaiting: () => void;
}

/** One request, as the loop sees it. */
interface Run {
  readonly payload: unknown;
  readonly method: string;
  readonly heavy: boolean;
  readonly signal: AbortSignal | undefined;
  failures: number;
  lastFailed: Endpoint | null;
  lastError: unknown;
  readonly refused: Set<string>;
}

/** An attempt's outcome, and when the request was sent. */
type Outcome = { readonly askedAt: number; readonly verdict: Verdict } & (
  | { readonly kind: "response"; readonly response: unknown }
  | { readonly kind: "error"; readonly error: unknown }
);

/** The wait an endpoint asked for with a rate limit. */
interface Penalty {
  /** The refusals in a row, each after the wait of the one before. */
  readonly streak: number;
  /** When the wait is over, in the clock's milliseconds. */
  readonly until: number;
}

/** Failed attempts logged one by one; after these, one in fifty. */
const ATTEMPTS_LOGGED = 5;
const LOG_EVERY = 50;

/**
 * Reads a request's method name.
 *
 * @param payload - The JSON-RPC payload.
 * @returns Its method, or `request` when it has none.
 */
function methodOf(payload: unknown): string {
  const method = (payload as { readonly method?: unknown } | null)?.method;
  return typeof method === "string" ? method : "request";
}

/**
 * Reports whether a request reads at `confirmed` or `finalized`. Only
 * such answers raise the slot floor. Confirmed reads are held to that
 * floor.
 *
 * @param payload - The JSON-RPC payload.
 * @returns Whether its config names one of those commitments.
 */
function readsConfirmed(payload: unknown): boolean {
  const params = (payload as { readonly params?: unknown } | null)?.params;
  return (
    Array.isArray(params) &&
    params.some((param: unknown) => {
      const commitment = (param as { readonly commitment?: unknown } | null)
        ?.commitment;
      return commitment === "confirmed" || commitment === "finalized";
    })
  );
}

/**
 * Reads the slot an answer was given at.
 *
 * @param response - The JSON-RPC envelope.
 * @returns Its `result.context.slot`, or `null`.
 */
function contextSlotOf(response: unknown): bigint | null {
  const slot = (
    response as {
      readonly result?: { readonly context?: { readonly slot?: unknown } };
    } | null
  )?.result?.context?.slot;
  return typeof slot === "bigint" || typeof slot === "number"
    ? BigInt(slot)
    : null;
}

/**
 * Picks the later of two slots.
 *
 * @param one - A slot.
 * @param other - Another.
 * @returns The higher.
 */
function later(one: bigint, other: bigint): bigint {
  return one > other ? one : other;
}

/**
 * Makes the decider for one network.
 *
 * @param deps - The settings, the genesis hash, the log, and the seams.
 * @returns The decider; call {@link RpcDecider.start} before using it.
 */
export function createRpcDecider(deps: RpcDeciderDeps): RpcDecider {
  const { settings, log } = deps;
  const clock = deps.clock ?? SYSTEM_CLOCK;
  const attemptFor = deps.attemptFor ?? HTTP_ATTEMPTS;
  const endpoints = settings.endpoints.map((config) =>
    endpointFrom(config, settings.requests, attemptFor),
  );
  const queue = createRequestQueue(clock, () => {
    log.info("[rpc] the hold is over: requests resume");
  });
  const window = createOutcomeWindow({
    windowMinutes: settings.failover.rateDurationMinutes,
    thresholdPercent: settings.failover.ratePercentage,
    now: clock.now,
  });
  const readings = new Map<string, SlotReading>();
  const penalties = new Map<string, Penalty>();
  const sleepers = new Set<(error: unknown) => void>();
  /*- Ends the health checks under way once the decider is stopped. */
  const stopping = new AbortController();
  let floor = 0n;
  let probeId = 0;
  let stopped = false;

  /*- Waits, ending early on the caller's abort or a stop. */
  const pause = (ms: number, signal: AbortSignal | undefined) =>
    new Promise<void>((resolve, reject) => {
      if (stopped) {
        reject(new RpcStoppedError());
        return;
      }
      if (signal?.aborted === true) {
        reject(signal.reason);
        return;
      }
      const finish = (error?: unknown) => {
        clock.clearTimer(timer);
        sleepers.delete(finish);
        signal?.removeEventListener("abort", onAbort);
        if (error === undefined) {
          resolve();
        } else {
          reject(error);
        }
      };
      const onAbort = () => finish(signal?.reason);
      const timer = clock.setTimer(() => finish(), ms);
      sleepers.add(finish);
      signal?.addEventListener("abort", onAbort, { once: true });
    });

  /*- One paced request for a health check: not counted, not retried. */
  const ask =
    (endpoint: Endpoint) =>
    async (
      method: string,
      params: ReadonlyArray<unknown>,
    ): Promise<unknown> => {
      const release = await queue.acquire(
        endpoint.id,
        endpoint.pacing,
        settings.heavyMethods.has(method),
        stopping.signal,
      );
      try {
        probeId += 1;
        const response = await endpoint.attempt(
          { jsonrpc: "2.0", id: probeId, method, params },
          stopping.signal,
        );
        const refusal = rpcErrorOf(response);
        if (refusal !== null) {
          const { code, message } = refusal;
          throw new RpcAnswerError(
            message === "" ? `JSON-RPC ${code}` : message,
            code,
          );
        }
        if (!holdsResult(response)) {
          throw new Error(NOT_RPC);
        }
        return response.result;
      } catch (error) {
        throw error instanceof RpcAnswerError
          ? error
          : new Error(endpoint.redact(thrownText(error)));
      } finally {
        release();
      }
    };

  const probe = async (endpoint: Endpoint): Promise<Health> => {
    const { health, reading } = await checkHealth(
      ask(endpoint),
      {
        genesisHash: deps.genesisHash,
        maxSlotLag: settings.health.maxSlotLag,
        floor: later(floor, deps.seenElsewhere?.() ?? 0n),
        past: deps.past ?? null,
        now: clock.now,
      },
      readings.get(endpoint.id) ?? null,
    );
    if (reading !== null) {
      readings.set(endpoint.id, reading);
      if (health.kind === "healthy") {
        floor = later(floor, reading.slot);
      }
    }
    return health;
  };

  const selection = createSelection(endpoints, {
    network: settings.network,
    window,
    queue,
    probe,
    failover: settings.failover,
    now: clock.now,
    log,
  });

  /*- Whether an endpoint is known not to serve this request's method:
   *  `rpc.json` says so, or the endpoint itself just did. */
  const cannotServe = (endpoint: Endpoint, run: Run): boolean =>
    endpoint.unserved.has(run.method) || run.refused.has(endpoint.id);

  /*- The endpoint for the next attempt. It is the one in use, unless
   *  that one cannot serve this method. Then it is the first usable
   *  endpoint that can. It is `null` when none can: `rpc.json` says
   *  so, or each endpoint said so itself. */
  const next = (run: Run): Endpoint | null => {
    const current = selection.current();
    if (!cannotServe(current, run)) {
      return current;
    }
    return (
      selection.usable().find((endpoint) => !cannotServe(endpoint, run)) ?? null
    );
  };

  /*- Waits out what an endpoint asked for with a rate limit. It
   *  answers whether there was such a wait. */
  const waitedOut = async (endpoint: Endpoint, run: Run): Promise<boolean> => {
    const left = (penalties.get(endpoint.id)?.until ?? 0) - clock.now();
    if (left <= 0) {
      return false;
    }
    await pause(left, run.signal);
    return true;
  };

  /*- Waits for a request's turn at an endpoint. The rate limit can come
   *  while the request stands in the queue, so it is looked for again
   *  once the turn has come. After such a wait there is no turn
   *  (`null`): selection may have moved meanwhile, so the endpoint is
   *  to be picked again. */
  const turnAt = async (
    endpoint: Endpoint,
    run: Run,
  ): Promise<(() => void) | null> => {
    if (await waitedOut(endpoint, run)) {
      return null;
    }
    const release = await queue.acquire(
      endpoint.id,
      endpoint.pacing,
      run.heavy,
      run.signal,
    );
    if ((penalties.get(endpoint.id)?.until ?? 0) <= clock.now()) {
      return release;
    }
    release();
    await waitedOut(endpoint, run);
    return null;
  };

  /*- One attempt, once its turn has come. */
  const attemptOnce = async (
    endpoint: Endpoint,
    run: Run,
    release: () => void,
  ): Promise<Outcome> => {
    const askedAt = clock.now();
    try {
      const response = await endpoint.attempt(run.payload, run.signal);
      const verdict = classifyResponse(response);
      log.verbose(
        `[rpc] ${run.method} on ${endpoint.name}: ${verdict.kind} in ` +
          `${clock.now() - askedAt} ms`,
      );
      return { kind: "response", response, askedAt, verdict };
    } catch (error) {
      return {
        kind: "error",
        error,
        askedAt,
        verdict: classifyThrown(error, run.signal?.aborted === true, clock.now),
      };
    } finally {
      release();
    }
  };

  /*- Makes every caller of an endpoint wait, after a rate limit. The
   *  wait doubles with each refusal in a row. Requests sent together
   *  can be refused together, and that is one refusal: the next in a
   *  row is one that comes after the wait. */
  const penalize = (
    endpoint: Endpoint,
    retryAfter: number | null,
    askedAt: number,
  ): void => {
    const { retryAfterFallbackSeconds, maxRateLimitPenaltyMs } =
      settings.requests;
    const before = penalties.get(endpoint.id) ?? { streak: 0, until: 0 };
    const streak = askedAt < before.until ? before.streak : before.streak + 1;
    const base = retryAfter ?? retryAfterFallbackSeconds * 1000;
    const wait = Math.min(
      base * 2 ** (streak - 1),
      Math.max(base, maxRateLimitPenaltyMs),
    );
    penalties.set(endpoint.id, {
      streak,
      until: Math.max(before.until, clock.now() + wait),
    });
  };

  /*- What a request's own answer, or a result, hands back. */
  const handBack = (outcome: Outcome): unknown => {
    if (outcome.kind === "error") {
      throw outcome.error;
    }
    return outcome.response;
  };

  const succeeded = (endpoint: Endpoint, run: Run, outcome: Outcome) => {
    window.note(endpoint.id, true);
    selection.reportAnswer(endpoint);
    /*- An answer to a request that was sent before the rate limit's
     *  wait was over says nothing of it. */
    if (outcome.askedAt >= (penalties.get(endpoint.id)?.until ?? 0)) {
      penalties.delete(endpoint.id);
    }
    if (outcome.kind === "response" && readsConfirmed(run.payload)) {
      floor = later(floor, contextSlotOf(outcome.response) ?? 0n);
    }
    if (run.failures > 0) {
      const after =
        run.lastFailed === endpoint || run.lastFailed === null
          ? `; ${endpoint.name} recovered`
          : `, after ${run.lastFailed.name} failed`;
      log.info(
        `[rpc] ${run.method} answered by ${endpoint.name} after ` +
          `${run.failures} failed attempt(s)${after}`,
      );
    }
    return handBack(outcome);
  };

  const failed = async (endpoint: Endpoint, run: Run, outcome: Outcome) => {
    window.note(endpoint.id, false);
    run.failures += 1;
    run.lastFailed = endpoint;
    run.lastError = outcome.kind === "error" ? outcome.error : outcome.response;
    const { verdict } = outcome;
    const reason = "reason" in verdict ? endpoint.redact(verdict.reason) : "";
    if (verdict.kind === "rate-limited") {
      penalize(endpoint, verdict.retryAfterMs, outcome.askedAt);
    }
    if (run.failures <= ATTEMPTS_LOGGED || run.failures % LOG_EVERY === 0) {
      log.warn(
        `[rpc] ${run.method} on ${endpoint.name} failed ` +
          `(attempt ${run.failures}): ${reason}`,
      );
    }
    await selection.reportFailure(endpoint, reason);
    if (stopped) {
      throw new RpcStoppedError(run.lastError);
    }
    /*- The endpoint asked again is given a moment first. That is the
     *  endpoint in use, or one that stands in for it for this method.
     *  When selection moved, the new endpoint is asked at once. */
    if (verdict.kind === "fault" && next(run) === endpoint) {
      await pause(settings.requests.retryDelayMs, run.signal);
    }
  };

  /*- A method this endpoint cannot serve. The next one is asked, for
   *  this request alone. When none is left, the request fails. */
  const refusedBy = (endpoint: Endpoint, run: Run, outcome: Outcome) => {
    run.refused.add(endpoint.id);
    const reason = "reason" in outcome.verdict ? outcome.verdict.reason : "";
    const left = selection.usable().filter((other) => !cannotServe(other, run));
    log.warn(
      `[rpc] ${run.method} not served by ${endpoint.name} (${reason})` +
        (left.length === 0 ? "; no endpoint serves it" : "; asking another"),
    );
  };

  const send = async (
    payload: unknown,
    signal?: AbortSignal,
  ): Promise<unknown> => {
    const method = methodOf(payload);
    const run: Run = {
      payload,
      method,
      heavy: settings.heavyMethods.has(method),
      signal,
      failures: 0,
      lastFailed: null,
      lastError: undefined,
      refused: new Set(),
    };
    for (;;) {
      const endpoint = next(run);
      /*- No endpoint in use serves the method: the request fails,
       *  unsent, with a sentence that says so. */
      if (endpoint === null) {
        throw new RpcMethodUnservedError(run.method);
      }
      const release = await turnAt(endpoint, run);
      if (release === null) {
        continue;
      }
      const outcome = await attemptOnce(endpoint, run, release);
      switch (outcome.verdict.kind) {
        case "ok":
          return succeeded(endpoint, run, outcome);
        case "answer":
        case "aborted":
          return handBack(outcome);
        case "capability":
          refusedBy(endpoint, run, outcome);
          break;
        case "fault":
        case "rate-limited":
          await failed(endpoint, run, outcome);
          break;
      }
    }
  };

  const transport = ((config: { payload: unknown; signal?: AbortSignal }) =>
    send(config.payload, config.signal)) as RpcTransport;

  return {
    rpc: createSolanaRpcFromTransport(transport),
    start: () => selection.start(),
    slotFloor: () => floor,
    status: () => ({
      network: settings.network,
      current: selection.current().name,
      holdRemainingMs: queue.holdRemainingMs(),
      endpoints: selection.status(),
    }),
    stopWaiting: () => {
      stopped = true;
      selection.stop();
      stopping.abort(new RpcStoppedError());
      queue.stop();
      for (const finish of [...sleepers]) {
        finish(new RpcStoppedError());
      }
      log.info("[rpc] stopped waiting: no more holds or retries");
    },
  };
}
