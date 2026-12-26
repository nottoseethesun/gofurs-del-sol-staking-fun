/**
 * What the app answers from the moment it has its port until it is
 * ready. That takes a few seconds, in which it finds an rpc endpoint
 * that answers and reads the pool.
 *
 * The page and its files are served as always. So a page opened or
 * loaded again meanwhile is the app's own, and shows its Disclosure.
 * Every request of the API is answered 503, with a sentence for the
 * page's status line. The page asks again by itself until the app is
 * ready.
 *
 * Each such answer also names the app. A second start of the app reads
 * that name, and knows that a copy runs already
 * (`lib/launcher/one-copy.ts`).
 *
 * @module
 */
import { ALLOWED_METHODS } from "../../../lib/http/guard.ts";
import type { Handler } from "../../../lib/http/node-adapter.ts";
import {
  createPageHandler,
  type PageHandlerDeps,
} from "../../../lib/http/page-handler.ts";
import { json } from "../../../lib/http/respond.ts";

/** What the page says while the app starts. */
export const STILL_STARTING =
  "The app is still starting. The page goes on by itself once it is ready.";

/** Any path of the API. */
const API = /^\/api\//;

/**
 * Builds what answers until the app is ready.
 *
 * @param name - The app's name.
 * @param page - The address, the page's files and the log.
 * @returns The handler.
 */
export function startingHandler(
  name: string,
  page: Omit<PageHandlerDeps, "routes">,
): Handler {
  return createPageHandler({
    ...page,
    routes: ALLOWED_METHODS.map((method) => ({
      method,
      path: API,
      handle: async () => json(503, { name, error: STILL_STARTING }),
    })),
  });
}
