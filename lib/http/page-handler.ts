/**
 * A local app's page and its API, as one handler. The handler goes from
 * a `Request` to a `Response`.
 *
 * Every request is checked before it is routed (`guard.ts`). The check
 * allows only GET and POST. A request's `Host` must name this machine.
 * The check allows a change only from the app's own page. Then the
 * page's files are served. Each page carries a Content Security Policy.
 * The policy admits scripts, styles and images from this origin. A
 * browser may keep a file whose address has a fingerprint of its content
 * (`page-files.ts`), and nothing else that is answered here. Then
 * the API's routes are tried in order. Anything else is a 404. A thrown
 * error becomes its response (`respond.ts`).
 *
 * A log that takes the `verbose` lines has one for every request, with
 * its answer's status and how long that took. A refusal that no one is
 * left to read, since the browser is gone, is such a line too, and no
 * warning. The log names a request by its method and its path alone. A
 * person may have typed what comes after the path. That could be a private
 * key, pasted where a wallet's address belongs, and the log never holds
 * one.
 *
 * @module
 */
import type { ServerSettings } from "../config/settings.ts";
import type { Log } from "../log/log.ts";
import { checkSender } from "./guard.ts";
import type { Handler } from "./node-adapter.ts";
import { PAGE_CSP, failure, json, secured } from "./respond.ts";
import { UNKNOWN_ADDRESS } from "./unknown-address.ts";

/** One API route: a method, a path, and what answers it. */
export interface Route {
  readonly method: string;
  readonly path: RegExp;
  readonly handle: (
    request: Request,
    match: RegExpExecArray,
    url: URL,
  ) => Promise<Response>;
}

/** One of the page's files: what it is called, and its type. */
export interface PageFile {
  /** The name the app reads it by. */
  readonly file: string;
  /** Its content type. */
  readonly type: string;
  /** Whether it is the page itself, which carries the CSP. */
  readonly page?: boolean;
  /**
   * Whether a browser asks for it by itself too, where no page names it.
   * It is then served at its plain address as well.
   */
  readonly unnamed?: boolean;
  /**
   * Whether it is fetched from elsewhere, and so is not the app's own, as
   * a token's logo is. It has its plain name on the disk.
   */
  readonly fetched?: boolean;
  /**
   * Whether its address has the fingerprint of its content, so that a
   * browser may keep it for good.
   */
  readonly kept?: boolean;
}

/** What a page handler serves. */
export interface PageHandlerDeps {
  /** The address the server listens on, which requests must name. */
  readonly listen: ServerSettings;
  /** The page's files, by path. */
  readonly files: ReadonlyMap<string, PageFile>;
  /** Reads one of the page's files. */
  readonly read: (file: string) => Promise<Uint8Array<ArrayBuffer>>;
  /** The API's routes, tried in order. */
  readonly routes: ReadonlyArray<Route>;
  /** The log. */
  readonly log: Log;
}

/**
 * Answers a request, or throws what becomes its response.
 *
 * @param request - The request.
 * @param url - Its address.
 * @param deps - The address, the page's files and the routes.
 * @returns The response.
 */
async function answerTo(
  request: Request,
  url: URL,
  deps: PageHandlerDeps,
): Promise<Response> {
  checkSender(request, deps.listen);
  const served = deps.files.get(url.pathname);
  if (served !== undefined && request.method === "GET") {
    const headers: Record<string, string> = { "content-type": served.type };
    if (served.page === true) {
      headers["content-security-policy"] = PAGE_CSP;
    }
    return new Response(await deps.read(served.file), {
      headers: secured(headers, served.kept),
    });
  }
  for (const route of deps.routes) {
    const match = route.path.exec(url.pathname);
    if (match !== null && route.method === request.method) {
      return route.handle(request, match, url);
    }
  }
  return json(404, { error: UNKNOWN_ADDRESS });
}

/**
 * Builds the handler.
 *
 * @param deps - The address, the page's files, the routes, the log.
 * @returns A function from each request to its response.
 */
export function createPageHandler(deps: PageHandlerDeps): Handler {
  return async (request) => {
    const began = performance.now();
    const url = new URL(request.url);
    const asked = `${request.method} ${url.pathname}`;
    let response: Response;
    try {
      response = await answerTo(request, url, deps);
    } catch (error) {
      const { log } = deps;
      const isGone = request.signal.aborted;
      response = failure(
        error,
        asked,
        isGone ? { ...log, warn: log.verbose } : log,
      );
    }
    deps.log.verbose(
      `[http] ${asked}: ${response.status} in ` +
        `${Math.round(performance.now() - began)} ms`,
    );
    return response;
  };
}
