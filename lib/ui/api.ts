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
 * or its answer could not be read. The error's cause then says why. Two
 * cases have a sentence of their own. A tab and a server of different
 * versions are told by the server not knowing an address. And the web
 * server that a host puts in front of the app answers in its own words
 * when the app itself does not.
 *
 * Each call is one `verbose` line of the page's log: its method and its
 * path, how it ended, and how long it took. A path is logged without its
 * query, since a person may have typed what is in it.
 *
 * @module
 */
import { reasonOf } from "../error-message.ts";
import { UNKNOWN_ADDRESS } from "../http/unknown-address.ts";
import { isRecord } from "../is-record.ts";
import { pageLog } from "./page-log.ts";

/** The header the server requires on every POST. */
const ACTION_HEADERS = { "x-gofurs": "1" } as const;

/**
 * What the client says when the app's server does not answer. The server
 * may run on the person's own computer, or be hosted by someone else.
 */
export const NOT_ANSWERING =
  "The app's server is not answering. If you run it on this computer, " +
  "check that the terminal window it runs in is still open, and start " +
  "the app again if it is not. Then try again.";

/** What the client says when its server does not know what it asks for. */
export const OTHER_VERSION =
  "This tab and the app's server are of different versions. If you run " +
  "the app on this computer, stop it and start it again. Then reload " +
  "this tab.";

/**
 * The statuses by which a web server in front of the app says that the
 * app itself did not answer.
 */
const IN_FRONT: ReadonlySet<number> = new Set([502, 503, 504]);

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
 * Reads an answer's body.
 *
 * @param response - The server's response.
 * @param read - Reads the body.
 * @returns The body.
 * @throws {ApiError} When it cannot be read. The app's own refusals can
 *   always be read. So one of a web server in front of it, which cannot,
 *   says that the app did not answer.
 */
async function bodyOf<T>(
  response: Response,
  read: () => Promise<T>,
): Promise<T> {
  try {
    return await read();
  } catch (error) {
    if (isAbort(error)) {
      throw error;
    }
    if (IN_FRONT.has(response.status)) {
      throw new ApiError(NOT_ANSWERING, 0, { cause: error });
    }
    throw new ApiError(
      `The app's server sent an answer that could not be read (status ` +
        `${response.status}). Reload this tab and try again.`,
      response.status,
      { cause: error },
    );
  }
}

/**
 * Words the server's refusal.
 *
 * @param status - The answer's status.
 * @param body - The answer's body.
 * @returns The message for the person at the page.
 */
function refusalText(status: number, body: unknown): string {
  const message = isRecord(body) ? body.error : undefined;
  if (message === UNKNOWN_ADDRESS) {
    return OTHER_VERSION;
  }
  return typeof message === "string"
    ? message
    : `The app answered with status ${status}.`;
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
  const body = await bodyOf<unknown>(response, () => response.json());
  if (!response.ok) {
    throw new ApiError(refusalText(response.status, body), response.status);
  }
  return body as T;
}

/**
 * Reads a response that is a file.
 *
 * @param response - The server's response.
 * @returns The file's bytes.
 * @throws {ApiError} When the status is not 2xx, or the bytes did not all
 *   come.
 */
async function readBytes(response: Response): Promise<Uint8Array> {
  if (!response.ok) {
    /*- It throws: a refusal is JSON, whatever was asked for. */
    return readJson<never>(response);
  }
  return new Uint8Array(await bodyOf(response, () => response.arrayBuffer()));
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
 * @param path - The path.
 * @param init - The request.
 * @param read - Reads the answer.
 * @returns What was read.
 * @throws {ApiError} When the call fails in any way but an abort.
 */
async function call<T>(
  path: string,
  init: RequestInit,
  read: (response: Response) => Promise<T>,
): Promise<T> {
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
    const body = await read(response);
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
  return call(path, signal === undefined ? {} : { signal }, readJson<T>);
}

/**
 * Reads one of the app's files from the server, such as an image.
 *
 * @param path - The file's path.
 * @returns The file's bytes.
 * @throws {ApiError} When the call fails.
 */
export async function getBytes(path: string): Promise<Uint8Array> {
  return call(path, {}, readBytes);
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
  return call(
    path,
    {
      method: "POST",
      headers: { ...ACTION_HEADERS, "content-type": "application/json" },
      body: JSON.stringify(body),
      ...(signal === undefined ? {} : { signal }),
    },
    readJson<T>,
  );
}
