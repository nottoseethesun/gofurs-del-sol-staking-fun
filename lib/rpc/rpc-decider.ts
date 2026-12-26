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
 *    `Retry-After`, for every caller. A method the endpoint cannot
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
 * was answered in the end. An endpoint appears in logs by its name
 * only. A URL can carry an api key. {@link RpcDecider.stopWaiting} ends
 * holds and retries for a shutdown.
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
import { messageOf } from "../error-message.ts";
import { classifyResponse, classifyThrown, type Verdict } from "./classify.ts";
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
  type SlotReading,
} from "./health.ts";
import { createOutcomeWindow } from "./outcome-window.ts";
import {
  SYSTEM_CLOCK,
  createRequestQueue,
  type QueueClock,
} from "./request-queue.ts";
import { RpcMethodUnservedError, RpcStoppedError } from "./rpc-errors.ts";
import { createSelection, type EndpointStatus } from "./selection.ts";

/** What the decider reaches. */
export interface RpcDeciderDeps {
  /** The network's rpc settings, from `rpc.json`. */
  readonly settings: RpcSettings;
  /** The genesis hash every endpoint must answer. */
  readonly genesisHash: string;
  /** Writes one line to the log. */
  readonly log: (line: string) => void;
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
  /** Ends holds and retries, for a shutdown. */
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

/** An attempt's outcome. */
type Outcome =
  | {
      readonly kind: "response";
      readonly response: unknown;
      readonly verdict: Verdict;
    }
  | {
      readonly kind: "error";
      readonly error: unknown;
      readonly verdict: Verdict;
    };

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
  const queue = createRequestQueue(clock, () =>
    log("[rpc] the hold is over: requests resume"),
  );
  const window = createOutcomeWindow({
    windowMinutes: settings.failover.rateDurationMinutes,
    thresholdPercent: settings.failover.ratePercentage,
    now: clock.now,
  });
  const readings = new Map<string, SlotReading>();
  const penalties = new Map<string, { streak: number; until: number }>();
  const sleepers = new Set<(error: unknown) => void>();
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
      const release = await queue.acquire(endpoint.id, endpoint.pacing, false);
      try {
        probeId += 1;
        const response = (await endpoint.attempt(
          { jsonrpc: "2.0", id: probeId, method, params },
          undefined,
        )) as {
          readonly result?: unknown;
          readonly error?: { code?: unknown; message?: unknown };
        };
        if (response.error !== undefined) {
          throw new RpcAnswerError(
            String(response.error.message),
            Number(response.error.code),
          );
        }
        return response.result;
      } catch (error) {
        throw error instanceof RpcAnswerError
          ? error
          : new Error(endpoint.redact(messageOf(error)));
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
        floor,
        now: clock.now,
      },
      readings.get(endpoint.id) ?? null,
    );
    if (reading !== null) {
      readings.set(endpoint.id, reading);
      floor =
        health.kind === "healthy" && reading.slot > floor
          ? reading.slot
          : floor;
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

  /*- One attempt. */
  const attemptOnce = async (
    endpoint: Endpoint,
    run: Run,
  ): Promise<Outcome> => {
    const penalty = penalties.get(endpoint.id);
    if (penalty !== undefined && penalty.until > clock.now()) {
      await pause(penalty.until - clock.now(), run.signal);
    }
    const release = await queue.acquire(
      endpoint.id,
      endpoint.pacing,
      run.heavy,
      run.signal,
    );
    try {
      const response = await endpoint.attempt(run.payload, run.signal);
      return {
        kind: "response",
        response,
        verdict: classifyResponse(response),
      };
    } catch (error) {
      return {
        kind: "error",
        error,
        verdict: classifyThrown(error, run.signal?.aborted === true, clock.now),
      };
    } finally {
      release();
    }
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
    penalties.delete(endpoint.id);
    if (outcome.kind === "response" && readsConfirmed(run.payload)) {
      const slot = contextSlotOf(outcome.response);
      if (slot !== null && slot > floor) {
        floor = slot;
      }
    }
    if (run.failures > 0) {
      const after =
        run.lastFailed === endpoint || run.lastFailed === null
          ? `; ${endpoint.name} recovered`
          : `, after ${run.lastFailed.name} failed`;
      log(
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
      const penalty = penalties.get(endpoint.id) ?? { streak: 0, until: 0 };
      penalty.streak += 1;
      const base =
        verdict.retryAfterMs ??
        settings.requests.retryAfterFallbackSeconds * 1000;
      const wait = Math.min(
        base * 2 ** (penalty.streak - 1),
        Math.max(base, settings.requests.maxRateLimitPenaltyMs),
      );
      penalty.until = Math.max(penalty.until, clock.now() + wait);
      penalties.set(endpoint.id, penalty);
    }
    if (run.failures <= ATTEMPTS_LOGGED || run.failures % LOG_EVERY === 0) {
      log(
        `[rpc] ${run.method} on ${endpoint.name} failed ` +
          `(attempt ${run.failures}): ${reason}`,
      );
    }
    await selection.reportFailure(endpoint);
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
    log(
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
      const outcome = await attemptOnce(endpoint, run);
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
      queue.stop();
      for (const finish of [...sleepers]) {
        finish(new RpcStoppedError());
      }
      log("[rpc] stopped waiting: no more holds or retries");
    },
  };
}
