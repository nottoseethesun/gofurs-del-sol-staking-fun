/**
 * An rpc endpoint as the decider holds it. That covers what it is
 * called, and how its requests are paced. It covers how one request is
 * sent. It also covers how its URL is kept out of every message.
 *
 * An endpoint's URL can carry an api key. The endpoint's id is a
 * SHA-256 hash of that URL. So its failure tallies and queue lane
 * follow it however the endpoint list changes. The maps that keep them
 * never hold the URL after the endpoint leaves the list. Logs, errors
 * and the page use its name.
 *
 * @module
 */
import { createHash } from "node:crypto";
import type {
  EndpointConfig,
  RequestSettings,
} from "../config/rpc-settings.ts";
import {
  createEndpointTransport,
  redact,
  type Attempt,
} from "./endpoint-transport.ts";
import { pacingFor, type Pacing } from "./request-queue.ts";

/** An endpoint, ready to take requests. */
export interface Endpoint {
  /** A hash of its URL: what its outcomes and lane are kept under. */
  readonly id: string;
  /** Its URL, which can carry a key; never shown, never logged. */
  readonly url: string;
  /** What logs and the page call it. */
  readonly name: string;
  /** How its requests are spaced. */
  readonly pacing: Pacing;
  /** The methods it does not serve, as `rpc.json` names them. */
  readonly unserved: ReadonlySet<string>;
  /** Sends one request to it. */
  readonly attempt: Attempt;
  /** Replaces its URL, and any key in it, with its name. */
  readonly redact: (text: string) => string;
}

/** Builds how one request is sent to a URL; tests pass fakes. */
export type AttemptFactory = (url: string, timeoutMs: number) => Attempt;

/** The real one: HTTP, through kit's transport. */
export const HTTP_ATTEMPTS: AttemptFactory = createEndpointTransport;

/**
 * Makes an endpoint from its config.
 *
 * @param config - Its name, URL, limits and unserved methods.
 * @param requests - The request settings: the time limit and margin.
 * @param attemptFor - Builds its transport.
 * @returns The endpoint.
 */
export function endpointFrom(
  config: EndpointConfig,
  requests: RequestSettings,
  attemptFor: AttemptFactory,
): Endpoint {
  return {
    id: createHash("sha256").update(new URL(config.url).href).digest("hex"),
    url: config.url,
    name: config.name,
    pacing: pacingFor(config.limits, requests.pacingMarginPercent),
    unserved: config.unservedMethods,
    attempt: attemptFor(config.url, requests.timeoutMs),
    redact: (text) => redact(text, config.url, config.name),
  };
}
