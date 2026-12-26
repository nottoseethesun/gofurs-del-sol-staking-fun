/**
 * Tests for an rpc endpoint as the rpc decider holds it
 * (`lib/rpc/endpoint.ts`). An endpoint's id is a hash of its URL, so
 * the URL, which can carry a key, is in no map and no message. Its
 * pacing comes from its own limits. Its transport is built with the
 * configured time limit.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type {
  EndpointConfig,
  RateLimits,
  RequestSettings,
} from "../lib/config/rpc-settings.ts";
import { createEndpointTransport } from "../lib/rpc/endpoint-transport.ts";
import {
  HTTP_ATTEMPTS,
  endpointFrom,
  type AttemptFactory,
} from "../lib/rpc/endpoint.ts";

/** Request settings, none of them the shipped value. */
const REQUESTS: RequestSettings = {
  timeoutMs: 8_000,
  retryDelayMs: 250,
  pacingMarginPercent: 20,
  retryAfterFallbackSeconds: 4,
  maxRateLimitPenaltyMs: 30_000,
};

/** Limits of two hundred requests in five seconds, four at once. */
const LIMITS: RateLimits = {
  shortBurst: { windowSeconds: 5, maxRequests: 200 },
  sustained: null,
  heavyMethods: { windowSeconds: 10, maxRequests: 5 },
  concurrentConnections: 5,
};

/** A URL that carries a key, in its path and in its query. */
const KEYED = "https://rpc.example/v1/the-secret-key?token=hidden";

/** A transport that answers nothing. */
const SILENT: AttemptFactory = () => async () => null;

/**
 * An endpoint's config.
 *
 * @param name - Its name.
 * @param url - Its URL.
 * @param unserved - The methods it does not serve.
 * @returns The config.
 */
function config(
  name: string,
  url: string,
  unserved: ReadonlyArray<string> = [],
): EndpointConfig {
  return { name, url, limits: LIMITS, unservedMethods: new Set(unserved) };
}

describe("endpointFrom", () => {
  test("keys the endpoint by a hash of its url, which keeps the url out", () => {
    const made = endpointFrom(config("keyed", KEYED), REQUESTS, SILENT);
    assert.match(made.id, /^[0-9a-f]{64}$/);
    assert.ok(!made.id.includes("secret"));
    assert.ok(!made.id.includes("hidden"));
    assert.equal(made.url, KEYED);
    assert.equal(made.name, "keyed");
  });

  test("the id follows the url, whatever the endpoint is called", () => {
    const made = endpointFrom(config("keyed", KEYED), REQUESTS, SILENT);
    const renamed = endpointFrom(config("renamed", KEYED), REQUESTS, SILENT);
    const other = endpointFrom(
      config("keyed", "https://rpc.example/v1/another-key"),
      REQUESTS,
      SILENT,
    );
    assert.equal(renamed.id, made.id);
    assert.notEqual(other.id, made.id);
  });

  test("builds its transport for its url, with the configured time limit", () => {
    const built: Array<{ readonly url: string; readonly timeoutMs: number }> =
      [];
    const attempt = async (): Promise<unknown> => "answered";
    const made = endpointFrom(config("keyed", KEYED), REQUESTS, (url, ms) => {
      built.push({ url, timeoutMs: ms });
      return attempt;
    });
    assert.deepEqual(built, [{ url: KEYED, timeoutMs: 8_000 }]);
    assert.equal(made.attempt, attempt);
  });

  test("paces by its own limits, the configured margin under them", () => {
    const made = endpointFrom(config("keyed", KEYED), REQUESTS, SILENT);
    /*- 200 requests in 5 s is one each 25 ms; a margin of 20% leaves
        four fifths of that rate, so one each 31.25 ms. Five heavy
        requests in 10 s is one each 2 s, so one each 2.5 s. Four
        fifths of five connections is four. */
    assert.deepEqual(made.pacing, {
      intervalMs: 31.25,
      heavyIntervalMs: 2_500,
      maxInFlight: 4,
    });
  });

  test("names the methods it does not serve, as configured", () => {
    const made = endpointFrom(
      config("keyed", KEYED, ["getProgramAccounts", "getTransaction"]),
      REQUESTS,
      SILENT,
    );
    assert.deepEqual(
      [...made.unserved],
      ["getProgramAccounts", "getTransaction"],
    );
    const all = endpointFrom(config("all", KEYED), REQUESTS, SILENT);
    assert.equal(all.unserved.size, 0);
  });

  test("replaces its url, and the key in it, with its name", () => {
    const made = endpointFrom(config("keyed", KEYED), REQUESTS, SILENT);
    assert.equal(
      made.redact(`connect ECONNREFUSED ${KEYED}`),
      "connect ECONNREFUSED keyed",
    );
    assert.equal(
      made.redact("GET /v1/the-secret-key?token=hidden failed"),
      "GET keyed failed",
    );
    assert.equal(made.redact("HTTP 503"), "HTTP 503");
  });
});

describe("HTTP_ATTEMPTS", () => {
  test("is the HTTP transport, so a decider sends over HTTP by default", () => {
    assert.equal(HTTP_ATTEMPTS, createEndpointTransport);
  });
});
