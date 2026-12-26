/**
 * The page's calls to its server. No other page code sends a request
 * (`eslint.config.ts` forbids it).
 *
 * Every POST carries the `X-Gofurs` header, which the server demands. A
 * page on another origin cannot send it without a preflight the server
 * never grants. A POST changes something, or brings along what the person
 * set in the app. After each action the page reads the state back from
 * here.
 *
 * Every way a call can fail ends as an {@link ApiError} whose message
 * is a sentence for the person at the page: the server's own sentence
 * when it sent one, and a plain one when the app could not be reached
 * or its answer could not be read. The error's cause then says why.
 *
 * Each call is one `verbose` line of the page's log: its method and its
 * path, how it ended, and how long it took. A path is logged without its
 * query, since a person may have typed what is in it.
 *
 * @module
 */
import { reasonOf } from "../error-message.ts";
import { pageLog } from "./page-log.ts";

/** The header the server requires on every POST. */
const ACTION_HEADERS = { "x-gofurs": "1" } as const;

/**
 * What the client says when the app's server does not answer. The server
 * may run on the person's own computer, or be hosted by someone else.
 */
export const NOT_ANSWERING =
  "The app's server is not answering. If you run it on this computer, " +
  "check that the window it runs in is still open, and start the app " +
  "again if it is not. Then try again.";

/** A failed call, with a message for the person at the page. */
export class ApiError extends Error {
  override readonly name = "ApiError";

  /**
   * @param message - The message, worded for the person at the page.
   * @param status - The answer's HTTP status; 0 when there was none.
   * @param options - The error's cause, where another error led to it.
   */
  constructor(
    message: string,
    readonly status: number,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

/**
 * Whether an error only says that the page itself ended the call, as
 * when a newer call replaced it.
 *
 * @param error - What the call threw.
 * @returns `true` for an abort.
 */
export function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

/**
 * Logs that what the page asked of the app did not come about.
 *
 * The app's refusal, or its silence, is trouble the page deals with: a
 * warning. Anything else is a fault in what the page did with a good
 * answer, so it is an error, and its stack is kept.
 *
 * @param line - What did not come about, starting with its tag.
 * @param error - What was thrown.
 */
export function logFailed(line: string, error: unknown): void {
  const said = `${line}: ${reasonOf(error)}`;
  if (error instanceof ApiError) {
    pageLog.warn(said);
  } else {
    pageLog.error(said, error);
  }
}

/**
 * Reads a response: its JSON on success, or its error message.
 *
 * The page and the server ship together. So a successful body has the
 * shape the caller names. The assertion records that, and does not
 * check it.
 *
 * @param response - The server's response.
 * @returns The parsed body.
 * @throws {ApiError} When the status is not 2xx, or the body is not JSON.
 */
export async function readJson<T>(response: Response): Promise<T> {
  let body: unknown;
  try {
    body = await response.json();
  } catch (error) {
    if (isAbort(error)) {
      throw error;
    }
    throw new ApiError(
      `The app sent an answer the page could not read (status ` +
        `${response.status}). Reload the page and try again.`,
      response.status,
      { cause: error },
    );
  }
  if (!response.ok) {
    const message = (body as { error?: unknown } | null)?.error;
    throw new ApiError(
      typeof message === "string"
        ? message
        : `The app answered with status ${response.status}.`,
      response.status,
    );
  }
  return body as T;
}

/**
 * Sends a request, and words a failure to reach the app.
 *
 * @param path - The API path.
 * @param init - The request.
 * @returns The response.
 * @throws {ApiError} When the app cannot be reached.
 */
async function send(path: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(path, init);
  } catch (error) {
    if (isAbort(error)) {
      throw error;
    }
    throw new ApiError(NOT_ANSWERING, 0, { cause: error });
  }
}

/**
 * Says how a call ended, for the log.
 *
 * @param error - What it threw.
 * @returns The words.
 */
function endedText(error: unknown): string {
  if (isAbort(error)) {
    return "the page ended it";
  }
  const status =
    error instanceof ApiError && error.status !== 0 ? `${error.status}, ` : "";
  return `${status}${reasonOf(error)}`;
}

/**
 * Makes one call: sends it, reads its answer, and logs how it ended.
 *
 * @param path - The API path.
 * @param init - The request.
 * @returns The parsed body.
 * @throws {ApiError} When the call fails in any way but an abort.
 */
async function call<T>(path: string, init: RequestInit): Promise<T> {
  const from = performance.now();
  const [bare = path] = path.split("?", 1);
  const log = (ended: string): void => {
    const ms = Math.round(performance.now() - from);
    pageLog.verbose(
      `[api] ${init.method ?? "GET"} ${bare}, ${ms} ms: ${ended}`,
    );
  };
  try {
    const response = await send(path, init);
    const body = await readJson<T>(response);
    log(String(response.status));
    return body;
  } catch (error) {
    log(endedText(error));
    throw error;
  }
}

/**
 * Reads from the server.
 *
 * @param path - The API path.
 * @param signal - Ends the read early, as when a newer one replaces it.
 * @returns The parsed body.
 * @throws {ApiError} When the call fails in any way but an abort.
 */
export async function getJson<T>(
  path: string,
  signal?: AbortSignal,
): Promise<T> {
  return call<T>(path, signal === undefined ? {} : { signal });
}

/**
 * Sends JSON to the server.
 *
 * @param path - The API path.
 * @param body - The value to send.
 * @param signal - Ends the call early, as when a newer one replaces it.
 * @returns The parsed answer.
 * @throws {ApiError} When the call fails in any way but an abort.
 */
export async function postJson<T>(
  path: string,
  body: unknown,
  signal?: AbortSignal,
): Promise<T> {
  return call<T>(path, {
    method: "POST",
    headers: { ...ACTION_HEADERS, "content-type": "application/json" },
    body: JSON.stringify(body),
    ...(signal === undefined ? {} : { signal }),
  });
}
