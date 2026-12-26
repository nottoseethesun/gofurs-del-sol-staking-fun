/**
 * The rpc decider sends each attempt of an rpc call through an
 * endpoint's transport. One endpoint's HTTP transport: a single
 * JSON-RPC request to one URL, bounded in time. Also the redaction that
 * keeps a URL's key out of every message.
 *
 * Built on kit's `createHttpTransportForSolanaRpc`, with the
 * compression kit's default transport asks for. That function parses
 * Solana responses with their large integers intact, as the default
 * transport does. Unlike the default, nothing coalesces requests here.
 * Each call is one HTTP request. So each outcome the decider counts is
 * one real answer from the endpoint.
 *
 * Kit sets no time limit. An endpoint can accept a connection and never
 * answer. So a request to it would wait for ever. Each attempt is
 * bounded by `timeoutMs`. The caller's own signal still aborts the
 * attempt. The decider tells the two apart by the caller's signal.
 *
 * A URL can carry a provider's key, in its path or its query. Only an
 * endpoint's name ever reaches a log line, an error or a page.
 * {@link redact} replaces the URL, and its path and query. It does so
 * in any text that may hold them, such as an error's message.
 *
 * So each attempt is one HTTP request, bounded by `timeoutMs`. No
 * message shows an endpoint's URL.
 *
 * @module
 */
import { createHttpTransportForSolanaRpc } from "@solana/rpc-transport-http";

/** Sends one JSON-RPC payload to the endpoint, and returns its answer. */
export type Attempt = (
  payload: unknown,
  signal: AbortSignal | undefined,
) => Promise<unknown>;

/** The headers kit's default transport adds that matter here. */
const HEADERS = { "accept-encoding": "br,gzip,deflate" } as const;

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
  const transport = createHttpTransportForSolanaRpc({
    url,
    headers: HEADERS,
  });
  return (payload, signal) => {
    const timeout = AbortSignal.timeout(timeoutMs);
    return transport({
      payload,
      signal:
        signal === undefined ? timeout : AbortSignal.any([signal, timeout]),
    });
  };
}

/**
 * Removes a URL, and the key it may carry, from a text.
 *
 * @param text - A message that may hold the URL.
 * @param url - The endpoint's URL.
 * @param name - What to say instead.
 * @returns The text, with the URL, and its path and query, replaced by
 *   `name`.
 */
export function redact(text: string, url: string, name: string): string {
  const parsed = URL.canParse(url) ? new URL(url) : null;
  const secrets = [url, parsed === null ? "" : parsed.href];
  if (parsed !== null) {
    const rest = `${parsed.pathname}${parsed.search}`;
    if (rest !== "/" && rest !== "") {
      secrets.push(rest);
    }
  }
  return secrets
    .filter((secret) => secret !== "")
    .sort((a, b) => b.length - a.length)
    .reduce((out, secret) => out.split(secret).join(name), text);
}
