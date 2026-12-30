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
 *    or the caller gives up. After a rate limit the endpoint rests, for
 *    every caller (`rests.ts`): for one that waits its turn in the queue
 *    already, too, and for a health check. When it asks for a long rest,
 *    the next endpoint is asked. A method the endpoint cannot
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
 * The decider also keeps the highest slot that an answer showed to be
 * confirmed (`answer-slot.ts`). The chain client passes that slot as
 * `minContextSlot`. So a node that is behind answers "not yet" instead of
 * stale data. And the decider checks an endpoint's health (`health.ts`)
 * for selection.
 *
 * A request's retries are logged. Then one line says how the request
 * was answered in the end. A log that takes the `verbose` lines has one
 * for every answer, with how long it took. An endpoint appears in logs
 * by its name only. A URL can carry an api key.
 * {@link RpcDecider.stopWaiting} ends holds, retries and health checks
 * for a shutdown.
 *
 * A decider's endpoint list is fixed, and so is its order. A person can
 * rank the endpoints as they like, so there is a decider for each order
 * in use (`lib/chain/chain-orders.ts`), and one for each list of the
 * past's providers (`lib/chain/past-lists.ts`). The deciders of the
 * endpoints' orders share what is known of the endpoints themselves
 * (`endpoint-records.ts`). Those of the lists share the turns and the
 * rests of the providers that `rpc.json` lists, and nothing else. So
 * together they stay under each endpoint's limits.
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
import { confirmedSlotOf } from "./answer-slot.ts";
import {
  classifyResponse,
  classifyThrown,
  holdsResult,
  rpcErrorOf,
  thrownText,
  type Verdict,
} from "./classify.ts";
import {
  createEndpointRecords,
  type EndpointRecords,
} from "./endpoint-records.ts";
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
} from "./health.ts";
import { systemClock, type QueueClock } from "./lanes.ts";
import { createOutcomeWindow } from "./outcome-window.ts";
import { createRequestQueue } from "./request-queue.ts";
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
  /**
   * What is known of the endpoints, shared with other deciders that ask
   * the same ones; records of its own when omitted. A decider that
   * shares them starts itself with its first request, unless it was
   * started before.
   */
  readonly records?: EndpointRecords;
  /** The log. */
  readonly log: Log;
  /**
   * The clock and timers of records of its own; tests pass theirs. Shared
   * records bring their clock along.
   */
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
  /**
   * Checks the endpoints in order until one is healthy, and picks it,
   * unless one was picked already; throws when none is healthy.
   */
  readonly begin: () => Promise<void>;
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

/**
 * How often a request looks for another endpoint, in milliseconds, while
 * the one in use takes a long rest and no other can be used.
 */
const LONGEST_PAUSE_MS = 60_000;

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
 * @returns The decider. Call {@link RpcDecider.start} before using it,
 *   unless it shares its records.
 */
export function createRpcDecider(deps: RpcDeciderDeps): RpcDecider {
  const { settings, log } = deps;
  const attemptFor = deps.attemptFor ?? HTTP_ATTEMPTS;
  const endpoints = settings.endpoints.map((config) =>
    endpointFrom(config, settings.requests, attemptFor),
  );
  const records =
    deps.records ??
    createEndpointRecords(deps.clock ?? systemClock(), settings.requests);
  const { clock, readings, rests } = records;
  const queue = createRequestQueue(
    clock,
    () => {
      log.info("[rpc] the hold is over: requests resume");
    },
    records.lanes,
  );
  const window = createOutcomeWindow({
    windowMinutes: settings.failover.rateDurationMinutes,
    thresholdPercent: settings.failover.ratePercentage,
    now: clock.now,
  });
  const sleepers = new Set<(error: unknown) => void>();
  /*- Ends the health checks under way once the decider is stopped. */
  const stopping = new AbortController();
  let floor = 0n;
  let probeId = 0;
  let stopped = false;

  /*- Raises the slot that reads must not go behind. */
  const reached = (slot: bigint): void => {
    floor = later(floor, slot);
    records.sawSlot(slot);
  };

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

  /*- Waits while an endpoint rests. It answers whether there was such
   *  a wait. A long rest is waited for bit by bit: another endpoint may
   *  be in use meanwhile. */
  const rested = async (
    endpoint: Endpoint,
    signal: AbortSignal | undefined,
  ): Promise<boolean> => {
    const left = rests.leftMs(endpoint.id);
    if (left <= 0) {
      return false;
    }
    await pause(Math.min(left, LONGEST_PAUSE_MS), signal);
    return true;
  };

  /*- Waits for a request's turn at an endpoint. The rate limit can come
   *  while the request stands in the queue, so the rest is looked for
   *  again once the turn has come. After a rest there is no turn
   *  (`null`): selection may have moved meanwhile, so the endpoint is
   *  to be picked again. */
  const turnAt = async (
    endpoint: Endpoint,
    method: string,
    signal: AbortSignal | undefined,
  ): Promise<(() => void) | null> => {
    if (await rested(endpoint, signal)) {
      return null;
    }
    const release = await queue.acquire({
      lane: endpoint.id,
      pacing: endpoint.pacing,
      heavy: settings.heavyMethods.has(method),
      urgent: settings.urgentMethods.has(method),
      signal,
    });
    if (rests.leftMs(endpoint.id) <= 0) {
      return release;
    }
    release();
    await rested(endpoint, signal);
    return null;
  };

  /*- The turn of a health check's request. An endpoint that asks for a
   *  long rest fails its check, and is asked nothing. */
  const turnToCheck = async (
    endpoint: Endpoint,
    method: string,
  ): Promise<() => void> => {
    for (;;) {
      const rest = rests.long(endpoint.id);
      if (rest !== null) {
        throw new Error(`it ${rest}`);
      }
      const release = await turnAt(endpoint, method, stopping.signal);
      if (release !== null) {
        return release;
      }
    }
  };

  /*- One paced request for a health check: not counted, not retried. */
  const ask =
    (endpoint: Endpoint) =>
    async (
      method: string,
      params: ReadonlyArray<unknown>,
    ): Promise<unknown> => {
      const release = await turnToCheck(endpoint, method);
      const askedAt = clock.now();
      const noteLimit = (verdict: Verdict): void => {
        if (verdict.kind === "rate-limited") {
          rests.refused(endpoint.id, verdict.retryAfterMs, askedAt);
        }
      };
      try {
        probeId += 1;
        const response = await endpoint.attempt(
          { jsonrpc: "2.0", id: probeId, method, params },
          stopping.signal,
        );
        noteLimit(classifyResponse(response));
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
        rests.answered(endpoint.id, askedAt);
        return response.result;
      } catch (error) {
        if (error instanceof RpcAnswerError) {
          throw error;
        }
        noteLimit(classifyThrown(error, stopped, clock.now));
        throw new Error(endpoint.redact(thrownText(error)));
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
        floor: later(records.slotSeen(), deps.seenElsewhere?.() ?? 0n),
        past: deps.past ?? null,
        now: clock.now,
      },
      readings.get(endpoint.id) ?? null,
    );
    if (reading !== null) {
      readings.set(endpoint.id, reading);
    }
    if (health.kind === "healthy") {
      reached(health.slot);
    }
    return health;
  };

  const selection = createSelection(endpoints, {
    network: settings.network,
    window,
    queue,
    probe,
    longRest: (endpoint) => rests.long(endpoint.id),
    standing: records.standing,
    failover: settings.failover,
    now: clock.now,
    log,
  });

  /*- Requests that arrive together share one start. One that found no
   *  endpoint healthy is forgotten, so the next request has them
   *  checked again. */
  let starting: Promise<void> | null = null;
  const begin = async (): Promise<void> => {
    if (!selection.isStarted()) {
      starting ??= selection.startFromTop().finally(() => {
        starting = null;
      });
      await starting;
    }
  };

  /*- Waits for that start, ending early on the caller's abort. The
   *  start goes on for the others that wait for it. */
  const begunFor = (signal: AbortSignal | undefined): Promise<void> =>
    new Promise((resolve, reject) => {
      const onAbort = (): void => reject(signal?.reason);
      if (signal?.aborted === true) {
        onAbort();
        return;
      }
      signal?.addEventListener("abort", onAbort, { once: true });
      begin()
        .then(resolve, reject)
        .finally(() => signal?.removeEventListener("abort", onAbort));
    });

  /*- Whether an endpoint is known not to serve this request's method:
   *  `rpc.json` says so, or the endpoint itself just did. */
  const cannotServe = (endpoint: Endpoint, run: Run): boolean =>
    endpoint.unserved.has(run.method) || run.refused.has(endpoint.id);

  /*- The endpoint for the next attempt. It is the one in use, unless
   *  that one cannot serve this method. Then it is the first usable
   *  endpoint that can and takes no long rest, or, when all that can
   *  take one, the first of them. It is `null` when none can: `rpc.json`
   *  says so, or each endpoint said so itself. */
  const next = (run: Run): Endpoint | null => {
    const current = selection.current();
    if (!cannotServe(current, run)) {
      return current;
    }
    const able = selection
      .usable()
      .filter((endpoint) => !cannotServe(endpoint, run));
    return able.find(({ id }) => rests.long(id) === null) ?? able[0] ?? null;
  };

  /*- Has selection move off an endpoint that asks for a long rest, as
   *  another order's request may have found it. It answers whether there
   *  is another one to ask. */
  const passedOver = async (endpoint: Endpoint, run: Run): Promise<boolean> => {
    const rest = rests.long(endpoint.id);
    if (rest === null) {
      return false;
    }
    await selection.reportFailure(endpoint, `it ${rest}`);
    return next(run) !== endpoint;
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
    rests.answered(endpoint.id, outcome.askedAt);
    if (outcome.kind === "response") {
      reached(confirmedSlotOf(run.payload, outcome.response));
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
      rests.refused(endpoint.id, verdict.retryAfterMs, outcome.askedAt);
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
    const run: Run = {
      payload,
      method: methodOf(payload),
      signal,
      failures: 0,
      lastFailed: null,
      lastError: undefined,
      refused: new Set(),
    };
    if (deps.records !== undefined && !selection.isStarted()) {
      await begunFor(signal);
    }
    for (;;) {
      const endpoint = next(run);
      /*- No endpoint in use serves the method: the request fails,
       *  unsent, with a sentence that says so. */
      if (endpoint === null) {
        throw new RpcMethodUnservedError(run.method);
      }
      if (await passedOver(endpoint, run)) {
        continue;
      }
      const release = await turnAt(endpoint, run.method, run.signal);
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
    begin,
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
