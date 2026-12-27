/**
 * Checks who sent a request to the app's server, before anything is
 * routed. The server is a local one, which answers this machine only. Who
 * hosts the app for others has a web server on this machine pass their
 * requests on.
 *
 * - `Host` must name the server: its address, or this machine. That
 *   defeats DNS rebinding, where a hostile page's domain is re-pointed
 *   at 127.0.0.1.
 * - Only the {@link ALLOWED_METHODS} are answered. GET reads. POST
 *   changes something, or brings along what the person set in the app.
 *   Any other method is refused with a 405. So no request reaches a
 *   route by a method these checks were not written for.
 * - A POST must come from the server's own page. Its `Origin` must be
 *   the server, and it must carry the {@link ACTION_HEADER}. A page on
 *   another origin cannot send that header without a CORS preflight.
 *   This server never grants one.
 *
 * @module
 */
import type { ServerSettings } from "../config/settings.ts";
import { authorityOf } from "./authority.ts";
import { HttpError } from "./respond.ts";

/** The header every POST must carry, set to `1`. */
export const ACTION_HEADER = "x-gofurs";

/** The methods the server answers. */
export const ALLOWED_METHODS: ReadonlyArray<string> = ["GET", "POST"];

/**
 * Checks the headers that say who sent a request.
 *
 * @param request - The request.
 * @param listen - The server's address.
 * @throws {HttpError} 421 for a foreign `Host`, and 405 for a method
 *   other than GET or POST. 403 for a POST that did not come from the
 *   server's page.
 */
export function checkSender(request: Request, listen: ServerSettings): void {
  const hosts = new Set([
    authorityOf(listen),
    `127.0.0.1:${listen.port}`,
    `localhost:${listen.port}`,
  ]);
  if (!hosts.has(request.headers.get("host") ?? "")) {
    throw new HttpError("This server answers only on this machine.", 421);
  }
  if (!ALLOWED_METHODS.includes(request.method)) {
    throw new HttpError("This server does not answer that method.", 405, {
      allow: ALLOWED_METHODS.join(", "),
    });
  }
  if (request.method === "GET") {
    return;
  }
  const origins = new Set([...hosts].map((host) => `http://${host}`));
  const fromPage =
    origins.has(request.headers.get("origin") ?? "") &&
    request.headers.get(ACTION_HEADER) === "1";
  if (!fromPage) {
    throw new HttpError("That request did not come from the app itself.", 403);
  }
}
