/**
 * The rpc decider sends each attempt of an rpc call through an
 * endpoint's transport. One endpoint's HTTP transport: a single
 * JSON-RPC request to one URL, bounded in time. Also the redaction that
 * keeps a URL's key out of every message.
 *
 * It does what kit's own HTTP transport does, with kit's JSON, which
 * keeps large integers intact, and with kit's error for an HTTP status.
 * It is written here for three things that kit's has no setting for:
 *
 * - **A redirect is not followed.** The other address could be anyone's,
 *   and need not be https. Then someone on the way could change what is
 *   answered. So an answer that sends the app on is a fault.
 * - **Each attempt is bounded by `timeoutMs`.** An endpoint can accept a
 *   connection and never answer, and a request to it would wait for
 *   ever. The caller's own signal still aborts the attempt. The decider
 *   tells the two apart by the caller's signal.
 * - **An endpoint's own words stay out of the errors.** An HTTP status
 *   is told by its standard name, and an answer that is no JSON is not
 *   quoted: either could repeat the key.
 *
 * Nothing coalesces requests here, as kit's default transport does.
 * Each call is one HTTP request. So each outcome the decider counts is
 * one real answer from the endpoint.
 *
 * A URL can carry a provider's key, in its path or its query. Only an
 * endpoint's name ever reaches a log line, an error or a page.
 * {@link redact} replaces the URL, its path and query, and any part of
 * those long enough to be a key. It does so in any text that may hold
 * them, such as an error's message, or an answer that repeats the key.
 *
 * So each attempt is one HTTP request, bounded by `timeoutMs`. No
 * message shows an endpoint's URL.
 *
 * @module
 */
import { STATUS_CODES } from "node:http";
import {
  SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR,
  SolanaError,
} from "@solana/kit";
import {
  parseJsonWithBigInts,
  stringifyJsonWithBigInts,
} from "@solana/rpc-spec-types";
import { NOT_RPC } from "./rpc-errors.ts";

/** Sends one JSON-RPC payload to the endpoint, and returns its answer. */
export type Attempt = (
  payload: unknown,
  signal: AbortSignal | undefined,
) => Promise<unknown>;

/** The headers of every request. */
const HEADERS = {
  accept: "application/json",
  "accept-encoding": "br,gzip,deflate",
  "content-type": "application/json; charset=utf-8",
} as const;

/**
 * Reads the body of an endpoint's answer.
 *
 * @param text - The body.
 * @returns The answer, its integers as `bigint`.
 * @throws When it is not JSON.
 */
function parsed(text: string): unknown {
  try {
    return parseJsonWithBigInts(text);
  } catch {
    throw new Error(NOT_RPC);
  }
}

/**
 * Makes an endpoint's transport.
 *
 * @param url - The endpoint's URL.
 * @param timeoutMs - The longest one attempt may take.
 * @returns A function that sends one payload and returns its answer.
 */
export function createEndpointTransport(
  url: string,
  timeoutMs: number,
): Attempt {
  return async (payload, signal) => {
    const timeout = AbortSignal.timeout(timeoutMs);
    const response = await fetch(url, {
      method: "POST",
      headers: HEADERS,
      body: stringifyJsonWithBigInts(payload),
      /*- Node's `fetch` then answers with the redirect itself. */
      redirect: "manual",
      signal:
        signal === undefined ? timeout : AbortSignal.any([signal, timeout]),
    });
    const { ok, status, headers } = response;
    if (!ok) {
      /*- An answer that no one reads to its end would keep its
          connection busy. */
      await response.body?.cancel();
      throw new SolanaError(SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR, {
        headers,
        message: STATUS_CODES[status] ?? "no standard status",
        statusCode: status,
      });
    }
    return parsed(await response.text());
  };
}

/** The shortest part of a URL that may be a key, in characters. */
const SHORTEST_KEY = 8;

/**
 * Lists the parts of a URL that may be a key: each piece of its path,
 * and each value of its query, that is long enough. Each is given as
 * the URL writes it, and as it reads once decoded.
 *
 * @param url - The URL.
 * @returns The parts.
 */
function keysIn(url: URL): ReadonlyArray<string> {
  const written = [
    ...url.pathname.split("/"),
    ...url.search
      .slice(1)
      .split("&")
      .map((pair) => pair.slice(pair.indexOf("=") + 1)),
  ];
  return [...written, ...url.searchParams.values()].filter(
    (part) => part.length >= SHORTEST_KEY,
  );
}

/**
 * Removes a URL, and the key it may carry, from a text.
 *
 * @param text - A message that may hold the URL.
 * @param url - The endpoint's URL.
 * @param name - What to say instead.
 * @returns The text, with the URL, its path and query, and any key in
 *   them, replaced by `name`.
 */
export function redact(text: string, url: string, name: string): string {
  const address = URL.canParse(url) ? new URL(url) : null;
  const secrets = [url, address === null ? "" : address.href];
  if (address !== null) {
    const rest = `${address.pathname}${address.search}`;
    if (rest !== "/" && rest !== "") {
      secrets.push(rest);
    }
    secrets.push(...keysIn(address));
  }
  return secrets
    .filter((secret) => secret !== "")
    .sort((a, b) => b.length - a.length)
    .reduce((out, secret) => out.split(secret).join(name), text);
}
