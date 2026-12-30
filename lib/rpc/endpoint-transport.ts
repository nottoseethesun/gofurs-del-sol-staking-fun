/**
 * The rpc decider sends each attempt of an rpc call through an
 * endpoint's transport. One endpoint's HTTP transport: a single
 * JSON-RPC request to one URL, bounded in time. Also the redaction that
 * keeps a URL's key out of every message.
 *
 * It does what kit's own HTTP transport does, with kit's JSON, which
 * keeps large integers intact, and with kit's error for an HTTP status.
 * It is written here for four things that kit's has no setting for:
 *
 * - **A redirect is not followed.** The other address could be anyone's,
 *   and need not be https. Then someone on the way could change what is
 *   answered. So an answer that sends the app on is a fault.
 * - **Each attempt is bounded by `timeoutMs`.** An endpoint can accept a
 *   connection and never answer, and a request to it would wait for
 *   ever. The caller's own signal still aborts the attempt. The decider
 *   tells the two apart by the caller's signal.
 * - **An answer is read up to `maxAnswerBytes`.** A person can add a
 *   provider at any address, and what is sent from there may have no
 *   end. A larger answer is a fault.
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
 * And {@link keepNoAddresses} has Node keep no record of the addresses
 * that were asked.
 *
 * So each attempt is one HTTP request, bounded in time and in size. No
 * message shows an endpoint's URL.
 *
 * @module
 */
import { STATUS_CODES } from "node:http";
import { performance } from "node:perf_hooks";
import {
  SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR,
  SolanaError,
} from "@solana/kit";
import {
  parseJsonWithBigInts,
  stringifyJsonWithBigInts,
} from "@solana/rpc-spec-types";
import type { RequestSettings } from "../config/rpc-settings.ts";
import { readCapped } from "../http/read-capped.ts";
import { NOT_RPC } from "./rpc-errors.ts";

/** What one attempt is kept within. */
export type AttemptLimits = Pick<
  RequestSettings,
  "timeoutMs" | "maxAnswerBytes"
>;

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
 * Reads an endpoint's answer.
 *
 * @param response - The response.
 * @param maxBytes - The most bytes to accept.
 * @returns The answer, its integers as `bigint`.
 * @throws When it is larger than that, or is not JSON.
 */
async function answerOf(
  response: Response,
  maxBytes: number,
): Promise<unknown> {
  const body = await readCapped(response.body, maxBytes);
  if (body === null) {
    throw new Error(
      `its answer is larger than ${Math.round(maxBytes / 1_000_000)} MB`,
    );
  }
  try {
    return parseJsonWithBigInts(new TextDecoder().decode(body));
  } catch {
    throw new Error(NOT_RPC);
  }
}

/**
 * Makes an endpoint's transport.
 *
 * @param url - The endpoint's URL.
 * @param limits - The longest one attempt may take, and the largest
 *   answer it may read.
 * @returns A function that sends one payload and returns its answer.
 */
export function createEndpointTransport(
  url: string,
  limits: AttemptLimits,
): Attempt {
  return async (payload, signal) => {
    const timeout = AbortSignal.timeout(limits.timeoutMs);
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
    return answerOf(response, limits.maxAnswerBytes);
  };
}

/**
 * Has Node keep no address of the requests that the program makes.
 *
 * Node's `fetch` notes how long each request took, with its address, for
 * a program that measures itself. It holds the first 250 notes until the
 * program ends. An address can carry a person's key, which the app must
 * not hold once their request is over. So the app's entry point calls
 * this before the first request.
 */
export function keepNoAddresses(): void {
  performance.setResourceTimingBufferSize(0);
}

/** The shortest part of a URL that may be a key, in characters. */
const SHORTEST_KEY = 8;

/**
 * Decodes a piece of a URL's path.
 *
 * @param piece - The piece, as the URL writes it.
 * @returns What it stands for; the piece itself when it stands for
 *   nothing, as `%zz` does.
 */
function decoded(piece: string): string {
  try {
    return decodeURIComponent(piece);
  } catch {
    return piece;
  }
}

/**
 * Lists the parts of a URL that may be a key: each piece of its path,
 * and each value of its query, that is long enough. Each is given as
 * the URL writes it, and as it reads once decoded.
 *
 * @param url - The URL.
 * @returns The parts.
 */
function keysIn(url: URL): ReadonlyArray<string> {
  const pieces = url.pathname.split("/");
  const written = [
    ...pieces,
    ...url.search
      .slice(1)
      .split("&")
      .map((pair) => pair.slice(pair.indexOf("=") + 1)),
  ];
  return [
    ...written,
    ...pieces.map(decoded),
    ...url.searchParams.values(),
  ].filter((part) => part.length >= SHORTEST_KEY);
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
