/**
 * Responses from the app's local server: the headers every one
 * carries, and JSON bodies. Also how an error becomes a response.
 *
 * Every response forbids framing and content sniffing, and is never
 * cached. An error made for the user, a {@link UserError}, is answered
 * with its message and status. Any other error is a bug. It is logged
 * with its stack, and answered with a 500. The 500 says nothing more.
 * So no internal detail reaches a page.
 *
 * @module
 */
import { UserError } from "../user-error.ts";

/**
 * The Content Security Policy for a page. It admits scripts, styles,
 * images and requests from the page's own origin only. It forbids
 * inline scripts and styles, forms that post anywhere, a `<base>`, and
 * framing.
 */
export const PAGE_CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self'",
  "connect-src 'self'",
  "form-action 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join("; ");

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
 * @returns The headers, with the shared ones added.
 */
export function secured(headers: Record<string, string>): Headers {
  const all = new Headers(headers);
  all.set("x-content-type-options", "nosniff");
  all.set("x-frame-options", "DENY");
  all.set("referrer-policy", "no-referrer");
  all.set("cross-origin-opener-policy", "same-origin");
  all.set("cache-control", "no-cache, no-store, must-revalidate");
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
 * message for the user, or a generic 500.
 *
 * @param error - What a handler threw.
 * @param log - Where server-side details go.
 * @returns The response.
 */
export function failure(error: unknown, log: (line: string) => void): Response {
  if (error instanceof UserError) {
    if (error.status >= 500) {
      log(`[http] ${error.message}`);
    }
    const headers = error instanceof HttpError ? error.headers : {};
    return json(error.status, { error: error.message }, headers);
  }
  const detail =
    error instanceof Error ? (error.stack ?? error.message) : String(error);
  log(`[http] internal error: ${detail}`);
  return json(500, {
    error: "Something went wrong; the server log has details.",
  });
}
