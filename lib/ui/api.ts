/**
 * The page's calls to its server. No other page code sends a request
 * (`eslint.config.ts` forbids it).
 *
 * Every request that changes anything carries the `X-Gofurs` header,
 * which the server demands. A page on another origin cannot send it
 * without a preflight the server never grants. After each action the
 * page reads the state back from here.
 *
 * Every way a call can fail ends as an {@link ApiError} whose message
 * is a sentence for the person at the page: the server's own sentence
 * when it sent one, and a plain one when the app could not be reached
 * or its answer could not be read.
 *
 * @module
 */

/** The header the server requires on every state-changing request. */
const ACTION_HEADERS = { "x-gofurs": "1" } as const;

/** What the page says when the app on this computer does not answer. */
export const NOT_ANSWERING =
  "The app on this computer is not answering. Check that it is still " +
  "running in its terminal window, then try again.";

/** A failed call, with a message for the person at the page. */
export class ApiError extends Error {
  override readonly name = "ApiError";

  /**
   * @param message - The message, worded for the person at the page.
   * @param status - The answer's HTTP status; 0 when there was none.
   */
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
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
    throw new ApiError(NOT_ANSWERING, 0);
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
  return readJson<T>(await send(path, signal === undefined ? {} : { signal }));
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
  return readJson<T>(
    await send(path, {
      method: "POST",
      headers: { ...ACTION_HEADERS, "content-type": "application/json" },
      body: JSON.stringify(body),
      ...(signal === undefined ? {} : { signal }),
    }),
  );
}
