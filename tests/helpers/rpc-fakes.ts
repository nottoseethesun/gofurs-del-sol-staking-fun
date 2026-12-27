/**
 * Fake rpc endpoints for tests of the rpc decider and of what runs on
 * it. Each answers JSON-RPC payloads as a healthy Solana node would,
 * unless a test marks it down or gives it a handler. Each endpoint
 * records what it was asked and when, on a fake clock. Their URLs carry
 * an api key. So a test can check that no log line holds one.
 *
 * Every setting the fixture's decider runs on differs from the shipped
 * one in `config/defaults/rpc.json`. So code with a shipped figure typed
 * in fails here.
 *
 * @module
 */
import assert from "node:assert/strict";
import {
  SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR,
  SolanaError,
  type Address,
} from "@solana/kit";
import type {
  EndpointConfig,
  FailoverSettings,
  RateLimits,
  RequestSettings,
  RpcSettings,
} from "../../lib/config/rpc-settings.ts";
import type { AttemptFactory } from "../../lib/rpc/endpoint.ts";
import type { QueueClock } from "../../lib/rpc/lanes.ts";
import {
  createRpcDecider,
  type RpcDecider,
} from "../../lib/rpc/rpc-decider.ts";
import { dummyAddress } from "./addresses.ts";
import { logInto } from "./base-log.ts";
import { fakeClock, settleAll } from "./fake-clock.ts";

/** The network the fixture's decider serves: no shipped one. */
export const NETWORK = "test-net";

/** The slot a fake endpoint reports when the fixture is made. */
export const FIRST_SLOT = 90n;

/** The slot a fake endpoint's account reads answer from. */
export const READ_SLOT = 100n;

/** How long a fake endpoint's slot lasts, in milliseconds. */
const SLOT_MS = 400;

/** A JSON-RPC payload, as kit sends it. */
export interface Payload {
  /** The request's id. */
  readonly id: unknown;
  /** The rpc method asked for. */
  readonly method: string;
  /** The method's parameters. */
  readonly params: ReadonlyArray<unknown>;
}

/** One fake endpoint. */
export interface FakeEndpoint {
  /** Whether every request to it fails, as to a host that is down. */
  down: boolean;
  /**
   * Answers a payload in place of the healthy answer. It may return an
   * envelope, a promise of one, or `undefined` for the healthy answer.
   * It may throw, as a transport does.
   */
  handle: ((payload: Payload) => unknown) | null;
  /** The slot it reports; `null` for one that moves with the clock. */
  slot: bigint | null;
  /** Each payload it was sent, and when. */
  readonly seen: Array<{ readonly payload: Payload; readonly atMs: number }>;
}

/** Fake endpoints that share one clock. */
export interface FakeEndpoints {
  /** Builds the attempts of an endpoint, for a decider. */
  readonly attemptFor: AttemptFactory;
  /** Finds a fake endpoint by its name. */
  readonly fake: (name: string) => FakeEndpoint;
}

/** The settings a test may set in place of the fixture's own. */
export interface SettingsOptions {
  /** Failover settings to use in place of the fixture's own. */
  readonly failover?: Partial<FailoverSettings>;
  /** Request settings to use in place of the fixture's own. */
  readonly requests?: Partial<RequestSettings>;
}

/** What a test may set of the fixture's decider. */
export interface DeciderOptions extends SettingsOptions {
  /** The endpoints' names, in failover order; `a` and `b` when omitted. */
  readonly names?: ReadonlyArray<string>;
  /** The methods an endpoint does not serve, by the endpoint's name. */
  readonly unserved?: ReadonlyMap<string, ReadonlyArray<string>>;
  /** The limits every endpoint publishes; none when omitted. */
  readonly limits?: RateLimits;
  /** The highest slot seen at other endpoints; none when omitted. */
  readonly seenElsewhere?: bigint;
}

/** A decider over fake endpoints, on a fake clock. */
export interface DeciderFixture {
  /** The decider under test. */
  readonly decider: RpcDecider;
  /** The settings it runs on. */
  readonly settings: RpcSettings;
  /** Finds a fake endpoint by its name. */
  readonly fake: (name: string) => FakeEndpoint;
  /** Every line the decider logged, in order. */
  readonly lines: Array<string>;
  /** The fake clock the decider reads. */
  readonly clock: QueueClock;
  /** Moves the clock, running each timer as it comes due. */
  readonly advance: (ms: number) => Promise<void>;
  /** Moves the clock, a step at a time, until a request settles. */
  readonly drive: <T>(pending: Promise<T>, stepMs?: number) => Promise<T>;
}

/**
 * The genesis hash the fake endpoints answer. It is a dummy, since the
 * secret scanner flags a real hash's entropy.
 *
 * @returns The hash.
 */
export function genesisHash(): string {
  return dummyAddress(7);
}

/**
 * An account for a test to read.
 *
 * @returns Its address.
 */
export function anAccount(): Address {
  return dummyAddress(1);
}

/** Limits that never make a request wait. */
export const UNLIMITED: RateLimits = {
  shortBurst: { windowSeconds: 1, maxRequests: Number.POSITIVE_INFINITY },
  sustained: null,
  heavyMethods: null,
  concurrentConnections: null,
};

/** The fixture's failover settings, none of them the shipped value. */
const FAILOVER: FailoverSettings = {
  ratePercentage: 40,
  rateDurationMinutes: 3,
  stickyMinutes: 30,
  allEndpointsDownPauseMinutes: 7,
};

/** The fixture's request settings, none of them the shipped value. */
const REQUESTS: RequestSettings = {
  timeoutMs: 8_000,
  maxAnswerBytes: 5_000_000,
  retryDelayMs: 250,
  pacingMarginPercent: 0,
  retryAfterFallbackSeconds: 4,
  maxRateLimitPenaltyMs: 30_000,
};

/** The most steps {@link DeciderFixture.drive} takes. */
const DRIVE_STEPS = 200;

/**
 * Answers a payload with a result.
 *
 * @param payload - The request.
 * @param value - The result.
 * @returns The envelope.
 */
export function result(payload: Payload, value: unknown): unknown {
  return { jsonrpc: "2.0", id: payload.id, result: value };
}

/**
 * Answers a payload with a JSON-RPC error, its code a bigint, as kit
 * parses a Solana answer.
 *
 * @param payload - The request.
 * @param code - The code.
 * @param message - The message.
 * @param data - Its data, if any.
 * @returns The envelope.
 */
export function rpcError(
  payload: Payload,
  code: number,
  message: string,
  data?: unknown,
): unknown {
  return {
    jsonrpc: "2.0",
    id: payload.id,
    error: { code: BigInt(code), message, data },
  };
}

/**
 * Answers one method with a JSON-RPC error, and every other as a
 * healthy endpoint does.
 *
 * @param method - The method refused.
 * @param code - The error's code.
 * @param message - The error's message.
 * @returns The handler.
 */
export function refusing(
  method: string,
  code: number,
  message: string,
): (payload: Payload) => unknown {
  return (payload) =>
    payload.method === method ? rpcError(payload, code, message) : undefined;
}

/**
 * Kit's error for an HTTP status.
 *
 * @param statusCode - The status.
 * @param headers - The response's headers.
 * @returns The error kit's transport throws.
 */
export function httpError(
  statusCode: number,
  headers: Record<string, string> = {},
): SolanaError {
  return new SolanaError(SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR, {
    headers: new Headers(headers),
    message: "status",
    statusCode,
  });
}

/**
 * What a healthy endpoint answers, by method.
 *
 * @param payload - The request.
 * @param slot - The slot the endpoint has reached.
 * @returns The envelope.
 */
export function healthy(payload: Payload, slot: bigint): unknown {
  switch (payload.method) {
    case "getGenesisHash":
      return result(payload, genesisHash());
    case "getHealth":
      return result(payload, "ok");
    case "getSlot":
      return result(payload, slot);
    case "getBalance":
      return result(payload, { context: { slot: READ_SLOT }, value: 5n });
    case "getAccountInfo":
      return result(payload, { context: { slot: READ_SLOT }, value: null });
    case "sendTransaction":
      return result(payload, "sig");
    default:
      return result(payload, null);
  }
}

/**
 * The fixture's settings, over endpoints of the test's own.
 *
 * @param endpoints - The endpoints, in failover order.
 * @param options - Any setting of the test's own.
 * @returns The settings, for the network {@link NETWORK}.
 */
export function settingsOver(
  endpoints: ReadonlyArray<EndpointConfig>,
  options: SettingsOptions = {},
): RpcSettings {
  return {
    network: NETWORK,
    endpoints,
    historyEndpoints: [],
    limits: UNLIMITED,
    heavyMethods: new Set(["sendTransaction", "simulateTransaction"]),
    urgentMethods: new Set(["getLatestBlockhash", "sendTransaction"]),
    failover: { ...FAILOVER, ...options.failover },
    requests: { ...REQUESTS, ...options.requests },
    health: { maxSlotLag: 50 },
  };
}

/**
 * Makes an endpoint's settings, as a decider takes them. Its URL
 * carries a key.
 *
 * @param name - The endpoint's name.
 * @param limits - What it allows; anything when omitted.
 * @param unserved - The methods it does not serve; none when omitted.
 * @returns The settings.
 */
export function endpointNamed(
  name: string,
  limits: RateLimits = UNLIMITED,
  unserved: ReadonlyArray<string> = [],
): EndpointConfig {
  return {
    name,
    url: `https://${name}.example/v1/key-${name}`,
    limits,
    unservedMethods: new Set(unserved),
  };
}

/**
 * Waits for a fake answer as a transport does: the caller's abort ends
 * the wait.
 *
 * @param answer - The answer, or a promise of it.
 * @param signal - The caller's signal, if it gave one.
 * @returns The answer.
 */
async function orAborted(
  answer: unknown,
  signal: AbortSignal | undefined,
): Promise<unknown> {
  signal?.throwIfAborted();
  if (signal === undefined || !(answer instanceof Promise)) {
    return answer;
  }
  return new Promise((resolve, reject) => {
    signal.addEventListener("abort", () => {
      reject(signal.reason);
    });
    answer.then(resolve, reject);
  });
}

/**
 * Makes fake endpoints, one for each URL a decider asks for. Two
 * deciders that ask for the same URL reach the same one.
 *
 * @param clock - The clock their slots move with.
 * @returns The endpoints.
 */
export function fakeEndpoints(clock: QueueClock): FakeEndpoints {
  const start = clock.now();
  const fakes = new Map<string, FakeEndpoint>();
  return {
    attemptFor: (url) => {
      const name = new URL(url).hostname.split(".")[0] ?? url;
      const fake: FakeEndpoint = fakes.get(name) ?? {
        down: false,
        handle: null,
        slot: null,
        seen: [],
      };
      fakes.set(name, fake);
      return async (raw, signal) => {
        const payload = raw as Payload;
        fake.seen.push({ payload, atMs: clock.now() });
        if (fake.down) {
          throw new TypeError("fetch failed", {
            cause: new Error(`connect ECONNREFUSED ${url}`),
          });
        }
        const custom = fake.handle?.(payload);
        const moved = BigInt(Math.floor((clock.now() - start) / SLOT_MS));
        return orAborted(
          custom === undefined
            ? healthy(payload, fake.slot ?? FIRST_SLOT + moved)
            : custom,
          signal,
        );
      };
    },
    fake: (name) => {
      const found = fakes.get(name);
      assert.ok(found !== undefined, `no fake endpoint is named ${name}`);
      return found;
    },
  };
}

/**
 * Makes the way a test moves the clock until a request settles.
 *
 * What can run before the clock moves runs first. So each request is
 * sent at the time it was given its turn. When the steps do not settle
 * the request, the test fails, rather than hang.
 *
 * @param advance - Moves the clock.
 * @returns The way, as {@link DeciderFixture.drive}.
 */
export function drivenBy(
  advance: (ms: number) => Promise<void>,
): DeciderFixture["drive"] {
  return async <T>(pending: Promise<T>, stepMs = 250): Promise<T> => {
    let done = false;
    const tracked = pending.finally(() => {
      done = true;
    });
    tracked.catch(() => undefined);
    await settleAll();
    for (let step = 0; step < DRIVE_STEPS && !done; step += 1) {
      await advance(stepMs);
    }
    if (!done) {
      throw new Error(
        `still pending after ${DRIVE_STEPS * stepMs} ms of fake time`,
      );
    }
    return tracked;
  };
}

/**
 * A decider over fake endpoints, on a fake clock. Each endpoint's URL
 * carries a key.
 *
 * @param options - The endpoints, and any setting of the test's own.
 * @returns The decider, its fake endpoints, its log, and the clock.
 */
export function deciderFixture(options: DeciderOptions = {}): DeciderFixture {
  const { clock, advance } = fakeClock();
  const { attemptFor, fake } = fakeEndpoints(clock);
  const lines: Array<string> = [];
  const settings = settingsOver(
    (options.names ?? ["a", "b"]).map((name) =>
      endpointNamed(name, options.limits, options.unserved?.get(name)),
    ),
    options,
  );
  const decider = createRpcDecider({
    settings,
    genesisHash: genesisHash(),
    seenElsewhere: () => options.seenElsewhere ?? 0n,
    log: logInto(lines),
    clock,
    attemptFor,
  });
  return {
    decider,
    settings,
    fake,
    lines,
    clock,
    advance,
    drive: drivenBy(advance),
  };
}

/**
 * Starts a decider, and reads three balances. So one failure after
 * them is under the rate, and selection stays where it is.
 *
 * @param fixture - The decider's fixture.
 */
export async function warmUp(fixture: DeciderFixture): Promise<void> {
  await fixture.decider.start();
  for (let n = 0; n < 3; n += 1) {
    await fixture.decider.rpc.getBalance(anAccount()).send();
  }
}

/**
 * Asserts no log line holds an endpoint's key.
 *
 * @param lines - The log.
 */
export function assertNoKeys(lines: ReadonlyArray<string>): void {
  for (const line of lines) {
    assert.ok(!/key-[a-z]/.test(line), line);
  }
}

/**
 * Makes a handler that fails a method's first request, then lets the
 * endpoint answer as a healthy one.
 *
 * @param error - What the first request throws.
 * @param method - The method that fails.
 * @returns The handler, for {@link FakeEndpoint.handle}.
 */
export function failOnce(
  error: unknown,
  method = "getBalance",
): (payload: Payload) => unknown {
  let failed = false;
  return (payload) => {
    if (payload.method === method && !failed) {
      failed = true;
      throw error;
    }
    return undefined;
  };
}

/**
 * The times at which an endpoint was sent one method, in order.
 *
 * @param fake - The endpoint.
 * @param method - The method.
 * @returns Each request's time, in the fake clock's milliseconds.
 */
export function timesOf(fake: FakeEndpoint, method: string): Array<number> {
  return fake.seen
    .filter(({ payload }) => payload.method === method)
    .map(({ atMs }) => atMs);
}

/**
 * Makes a handler that answers a method's first request with an
 * envelope of the test's own, then lets the endpoint answer as a
 * healthy one.
 *
 * @param answer - Makes the first request's envelope.
 * @param method - The method answered.
 * @returns The handler, for {@link FakeEndpoint.handle}.
 */
export function answerOnce(
  answer: (payload: Payload) => unknown,
  method = "getBalance",
): (payload: Payload) => unknown {
  let answered = false;
  return (payload) => {
    if (payload.method === method && !answered) {
      answered = true;
      return answer(payload);
    }
    return undefined;
  };
}

/**
 * The time between each request and the next.
 *
 * @param times - Each request's time, in order.
 * @returns The gaps, one fewer than the times.
 */
export function gapsOf(times: ReadonlyArray<number>): Array<number> {
  return times.slice(1).map((time, index) => time - (times[index] ?? time));
}

/**
 * The log lines that hold a text.
 *
 * @param lines - The log.
 * @param text - What to look for.
 * @returns The lines that hold it, in order.
 */
export function linesWith(
  lines: ReadonlyArray<string>,
  text: string,
): Array<string> {
  return lines.filter((line) => line.includes(text));
}

/**
 * Waits for a request that needs no time to pass. The fake clock stays
 * where it is. So a request that waits on a timer fails the test here,
 * rather than hang it.
 *
 * @param pending - The request.
 * @returns What it settled with.
 */
export async function soon<T>(pending: Promise<T>): Promise<T> {
  let done = false;
  const tracked = pending.finally(() => {
    done = true;
  });
  tracked.catch(() => undefined);
  await settleAll();
  assert.ok(done, "the request waits on the clock");
  return tracked;
}
