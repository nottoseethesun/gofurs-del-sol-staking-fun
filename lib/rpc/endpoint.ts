/**
 * An rpc endpoint as the decider holds it. That covers what it is
 * called, and how its requests are paced. It covers how one request is
 * sent. It also covers how its URL is kept out of every message.
 *
 * An endpoint's URL can carry an api key. The endpoint's id is a
 * SHA-256 hash of that URL. Its failure tallies and its queue lane are
 * kept under the id, so no map holds the URL as a key. Logs, errors and
 * the page use the endpoint's name.
 *
 * An endpoint can repeat the key itself, in what it says is wrong. Kit
 * makes an error of those words, and the error's message can reach the
 * log and the page. So the key is taken out of them as the answer comes
 * in, and only so much of them is kept as a line of the log has room for.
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
  type AttemptLimits,
} from "./endpoint-transport.ts";
import { pacingFor, type Pacing } from "./lanes.ts";

/** An endpoint, ready to take requests. */
export interface Endpoint {
  /** A hash of its URL: what its outcomes and lane are kept under. */
  readonly id: string;
  /** What logs and the page call it. */
  readonly name: string;
  /** How its requests are spaced. */
  readonly pacing: Pacing;
  /** The methods it does not serve, as `rpc.json` names them. */
  readonly unserved: ReadonlySet<string>;
  /**
   * Sends one request to it. What the answer says is wrong names the
   * endpoint wherever it held the URL or its key.
   */
  readonly attempt: Attempt;
  /**
   * Replaces its URL, and any key in it, with its name. A long text is
   * cut.
   */
  readonly redact: (text: string) => string;
}

/** Builds how one request is sent to a URL; tests pass fakes. */
export type AttemptFactory = (url: string, limits: AttemptLimits) => Attempt;

/** The real one: one HTTP request for each attempt. */
export const HTTP_ATTEMPTS: AttemptFactory = createEndpointTransport;

/** The most characters that are kept of an endpoint's words. */
const LONGEST_WORDS = 300;

/**
 * Names an endpoint in the app's memory, by a hash of its URL. So
 * nothing that is kept under the name holds a key.
 *
 * @param url - The endpoint's URL.
 * @returns Its id.
 */
export function endpointId(url: string): string {
  return createHash("sha256").update(new URL(url).href).digest("hex");
}

/**
 * Takes an endpoint's key out of the words an answer's error holds.
 *
 * @param response - The answer, a JSON-RPC envelope or not.
 * @param clean - Takes the key out of a text, and cuts a long one.
 * @returns The answer. It is the one that came unless those words were
 *   changed.
 */
function withoutKey(
  response: unknown,
  clean: (text: string) => string,
): unknown {
  if (
    typeof response !== "object" ||
    response === null ||
    !("error" in response)
  ) {
    return response;
  }
  const { error } = response;
  if (
    typeof error !== "object" ||
    error === null ||
    !("message" in error) ||
    typeof error.message !== "string"
  ) {
    return response;
  }
  const message = clean(error.message);
  return message === error.message
    ? response
    : { ...response, error: { ...error, message } };
}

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
  const send = attemptFor(config.url, requests);
  /*- The key goes first: a cut could leave a part of it. */
  const clean = (text: string): string => {
    const words = redact(text, config.url, config.name);
    return words.length > LONGEST_WORDS
      ? `${words.slice(0, LONGEST_WORDS)}…`
      : words;
  };
  return {
    id: endpointId(config.url),
    name: config.name,
    pacing: pacingFor(config.limits, requests.pacingMarginPercent),
    unserved: config.unservedMethods,
    attempt: async (payload, signal) =>
      withoutKey(await send(payload, signal), clean),
    redact: clean,
  };
}
