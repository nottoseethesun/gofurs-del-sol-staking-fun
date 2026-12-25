/**
 * Fetches the coin's logo, for the build to save
 * (`scripts/build-page/`).
 *
 * The logo is never part of the code. The build asks the address in
 * `config/defaults/token-logo.json` for it, at install and at every
 * `npm run build`. What comes back is data from the internet. So the
 * fetch has a time limit, stops reading at the size limit, and accepts
 * only a PNG image of a sensible size (`png.ts`). Any failure is a
 * {@link LogoError} that says why, and the build goes on without a
 * logo: the page then writes the token's symbol as text.
 *
 * The request carries nothing about this computer or its user but what
 * any request for a file carries.
 *
 * @module
 */
import { messageOf } from "../error-message.ts";
import { logoProblem, type LogoLimits } from "./png.ts";

/** Why the logo could not be fetched, as the end of a sentence. */
export class LogoError extends Error {
  override readonly name = "LogoError";
}

/** How the logo is fetched. */
export interface LogoFetch extends LogoLimits {
  /** Where the logo is fetched from. */
  readonly url: string;
  /** How long the fetch may take, in milliseconds. */
  readonly timeoutMs: number;
}

/** The part of `fetch` the logo's fetch uses; tests pass their own. */
export type Fetcher = (
  url: string,
  init: { readonly signal: AbortSignal; readonly headers: HeadersInit },
) => Promise<Response>;

/**
 * Reads a response's body, and stops at the size limit.
 *
 * @param response - The response.
 * @param maxBytes - The most bytes to accept.
 * @returns The body's bytes.
 * @throws {LogoError} When the body is larger than the limit.
 */
async function readCapped(
  response: Response,
  maxBytes: number,
): Promise<Uint8Array> {
  const reader = response.body?.getReader();
  if (reader === undefined) {
    throw new LogoError("the answer has no content");
  }
  const chunks: Array<Uint8Array> = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    length += value.length;
    if (length > maxBytes) {
      await reader.cancel();
      throw new LogoError(`it is larger than ${maxBytes} bytes`);
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(length);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.length;
  }
  return bytes;
}

/**
 * Fetches the logo and checks it.
 *
 * @param settings - Where it is, and what it must keep within.
 * @param fetcher - Sends the request; `fetch` when omitted.
 * @returns The logo's bytes: a PNG image within the limits.
 * @throws {LogoError} When the address cannot be reached, does not
 *   answer with the file, or answers with something that is not an
 *   acceptable PNG.
 */
export async function fetchLogo(
  settings: LogoFetch,
  fetcher: Fetcher = fetch,
): Promise<Uint8Array> {
  let bytes: Uint8Array;
  try {
    const response = await fetcher(settings.url, {
      signal: AbortSignal.timeout(settings.timeoutMs),
      headers: { accept: "image/png" },
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new LogoError(
        `the address answered with status ${response.status}`,
      );
    }
    bytes = await readCapped(response, settings.maxBytes);
  } catch (error) {
    if (error instanceof LogoError) {
      throw error;
    }
    throw new LogoError(
      error instanceof Error && error.name === "TimeoutError"
        ? `the address did not answer within ${settings.timeoutMs / 1_000} seconds`
        : `the address could not be reached (${messageOf(error)})`,
    );
  }
  const problem = logoProblem(bytes, settings);
  if (problem !== null) {
    throw new LogoError(problem);
  }
  return bytes;
}
