/**
 * Test helper: requests as a browser and the app's own page send them,
 * to a server that listens where the tests say.
 *
 * A browser names the server it asks in `Host`. On a change it also
 * names the page that asked, in `Origin`, and the page's script adds
 * the `X-Gofurs` header (`lib/ui/api.ts`). A handler under test is
 * called directly, with no browser. So these builders write those
 * headers as a browser and the page would. The action header's name
 * and value are written out here. They are not read from the code
 * under test, so a test fails when the code stops asking for them.
 *
 * What every answer must carry is written out here too: the shared
 * headers, those of a file that a browser may keep, and the policy of a
 * page.
 *
 * @module
 */
import type { ServerSettings } from "../../lib/config/settings.ts";
import type { Handler } from "../../lib/http/node-adapter.ts";

/** Where the tests' server is said to listen: not the shipped port. */
export const LISTEN: ServerSettings = { host: "127.0.0.1", port: 5151 };

/** What a browser names that server by, in `Host`. */
export const HOST = "127.0.0.1:5151";

/** That server's origin, as a browser writes it. */
export const ORIGIN = "http://127.0.0.1:5151";

/** Headers, by name. */
export type HeaderMap = Readonly<Record<string, string>>;

/**
 * The headers every answer of the server carries, and what each says:
 * no sniffing of a type, no framing, no referrer, no opener shared
 * with another origin, and no copy kept in the browser. A file with a
 * fingerprint in its address has {@link KEPT_HEADERS} instead.
 */
export const SHARED_HEADERS: ReadonlyArray<readonly [string, string]> = [
  ["x-content-type-options", "nosniff"],
  ["x-frame-options", "DENY"],
  ["referrer-policy", "no-referrer"],
  ["cross-origin-opener-policy", "same-origin"],
  ["cache-control", "no-cache, no-store, must-revalidate"],
];

/**
 * The headers of a file whose address has a fingerprint of its content:
 * the same, but that a browser may keep it for a year, and need not ask
 * for it again.
 */
export const KEPT_HEADERS: ReadonlyArray<readonly [string, string]> = [
  ...SHARED_HEADERS.filter(([name]) => name !== "cache-control"),
  ["cache-control", "public, max-age=31536000, immutable"],
];

/**
 * The Content Security Policy every page is served under: scripts,
 * styles, images and requests from the page's own origin alone, or an
 * image that the page has in memory, and no form target, `<base>` or
 * frame.
 */
export const PAGE_POLICY =
  "default-src 'none'; script-src 'self'; style-src 'self'; " +
  "img-src 'self' data:; connect-src 'self'; form-action 'none'; " +
  "base-uri 'none'; frame-ancestors 'none'";

/**
 * The headers of a change, as the app's page sends one.
 *
 * @param origin - The origin of the page that asks.
 * @returns The origin, the action header, and the body's type.
 */
function changeHeaders(origin: string): Record<string, string> {
  return {
    origin,
    "x-gofurs": "1",
    "content-type": "application/json",
  };
}

/**
 * A read, as a browser sends one to the tests' server.
 *
 * @param path - The path, with its query.
 * @param headers - Headers to add, or to send in place of the usual.
 * @returns The request.
 */
export function pageRead(path: string, headers: HeaderMap = {}): Request {
  return new Request(`${ORIGIN}${path}`, {
    headers: { host: HOST, ...headers },
  });
}

/**
 * A change whose body is text of the test's own, which need not be
 * JSON, sent as the app's page sends a change.
 *
 * @param path - The path.
 * @param text - The body, exactly as sent.
 * @param headers - Headers to add, or to send in place of the usual.
 * @returns The request.
 */
export function pagePost(
  path: string,
  text: string,
  headers: HeaderMap = {},
): Request {
  return new Request(`${ORIGIN}${path}`, {
    method: "POST",
    headers: { host: HOST, ...changeHeaders(ORIGIN), ...headers },
    body: text,
  });
}

/**
 * A change, as the app's page sends one to the tests' server.
 *
 * @param path - The path.
 * @param body - The body, sent as JSON.
 * @param headers - Headers to add, or to send in place of the usual.
 * @returns The request.
 */
export function pageChange(
  path: string,
  body: unknown,
  headers: HeaderMap = {},
): Request {
  return pagePost(path, JSON.stringify(body), headers);
}

/**
 * Reads the sentence an answer gives for an error.
 *
 * @param response - The answer, whose body is JSON.
 * @returns What its `error` field says; `null` when it has none.
 */
export async function errorOf(response: Response): Promise<string | null> {
  const body: unknown = await response.json();
  if (typeof body !== "object" || body === null || !("error" in body)) {
    return null;
  }
  return typeof body.error === "string" ? body.error : null;
}

/**
 * Asks a handler a list of reads, one after another.
 *
 * @param handler - The handler.
 * @param paths - Each read's path, with its query.
 * @returns Each answer's status, in order.
 */
export async function statusesOf(
  handler: Handler,
  paths: ReadonlyArray<string>,
): Promise<Array<number>> {
  const statuses: Array<number> = [];
  for (const path of paths) {
    statuses.push((await handler(pageRead(path))).status);
  }
  return statuses;
}
