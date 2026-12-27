/**
 * Responses from the app's local server: the headers every one
 * carries, and JSON bodies. Also how an error becomes a response.
 *
 * Every response forbids framing and content sniffing. A browser keeps
 * no copy of one, but of a file whose address has a fingerprint of its
 * content (`fingerprints.ts`). An error made for the user, a
 * {@link UserError}, is answered with its message and status, and the log
 * has the same sentence. Any other error is a bug. It is logged with its
 * stack, and answered with a 500, which says where to look and nothing
 * more. So no internal detail reaches a page.
 *
 * @module
 */
import { messageOf } from "../error-message.ts";
import type { Log } from "../log/log.ts";
import { UserError } from "../user-error.ts";

/** What a page says of an error that the app was not built for. */
export const UNEXPECTED =
  "Something went wrong in the app. Its error log says what: the User " +
  "Manual, under Troubleshooting, says where that is.";

/**
 * The Content Security Policy for a page. It admits scripts, styles,
 * images and requests from the page's own origin only. An image may also
 * be one that the page has in memory (`data:`), as each token's logo is.
 * It forbids inline scripts and styles, forms that post anywhere, a
 * `<base>`, and framing.
 */
export const PAGE_CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "form-action 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join("; ");

/**
 * What tells a browser to keep no copy. `no-cache` alone would not do for
 * a page: a browser that opens its last tabs again shows such a page from
 * its cache, and asks nobody. After an update, that would be the app's
 * old version.
 */
const NOT_KEPT = "no-cache, no-store, must-revalidate";

/** What tells it to keep a copy for a year, and not to ask again. */
const KEPT = "public, max-age=31536000, immutable";

/** A response status and message, thrown from deep in a handler. */
export class HttpError extends UserError {
  override readonly name = "HttpError";

  /**
   * @param message - What went wrong, in the user's terms.
   * @param status - The HTTP status that reports it; 400 when omitted.
   * @param headers - Headers the answer must carry, such as the `Allow`
   *   header of a 405.
   */
  constructor(
    message: string,
    status?: number,
    readonly headers: Readonly<Record<string, string>> = {},
  ) {
    super(message, status);
  }
}

/**
 * Adds the headers every response carries.
 *
 * @param headers - The response's own headers.
 * @param kept - Whether a browser may keep the response for good. Only
 *   what never changes under its address may be kept so. When omitted, a
 *   browser keeps no copy.
 * @returns The headers, with the shared ones added.
 */
export function secured(
  headers: Record<string, string>,
  kept = false,
): Headers {
  const all = new Headers(headers);
  all.set("x-content-type-options", "nosniff");
  all.set("x-frame-options", "DENY");
  all.set("referrer-policy", "no-referrer");
  all.set("cross-origin-opener-policy", "same-origin");
  all.set("cache-control", kept ? KEPT : NOT_KEPT);
  return all;
}

/**
 * Answers with JSON. A `bigint` is sent as a decimal string. The chain
 * uses `bigint` for amounts, and `JSON.stringify` refuses it.
 *
 * @param status - The HTTP status.
 * @param body - The value to send.
 * @param headers - Headers of its own, such as a 405's `Allow`.
 * @returns The response.
 */
export function json(
  status: number,
  body: unknown,
  headers: Readonly<Record<string, string>> = {},
): Response {
  const text = JSON.stringify(body, (_key, value: unknown) =>
    typeof value === "bigint" ? value.toString() : value,
  );
  return new Response(text, {
    status,
    headers: secured({
      ...headers,
      "content-type": "application/json; charset=utf-8",
    }),
  });
}

/**
 * Turns an error into a response. The response is the error's own
 * message for the user, or a generic 500. The log has either.
 *
 * @param error - What a handler threw.
 * @param asked - What was asked for, such as `GET /api/overview`.
 * @param log - Where the details go.
 * @returns The response.
 */
export function failure(error: unknown, asked: string, log: Log): Response {
  if (error instanceof UserError) {
    log.warn(`[http] ${asked}: answered ${error.status}: ${error.message}`);
    const headers = error instanceof HttpError ? error.headers : {};
    return json(error.status, { error: error.message }, headers);
  }
  log.error(`[http] ${asked}: an internal error: ${messageOf(error)}`, error);
  return json(500, { error: UNEXPECTED });
}
