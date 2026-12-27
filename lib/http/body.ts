/**
 * Reads request bodies, each limited in size before it is read. So no
 * request can make an app's server hold more than the limit allows.
 *
 * @module
 */
import { isRecord } from "../is-record.ts";
import { readCapped } from "./read-capped.ts";
import { HttpError } from "./respond.ts";

/**
 * Reads a body, refusing one larger than the limit.
 *
 * @param request - The request.
 * @param limit - The most bytes accepted.
 * @returns The body's bytes.
 * @throws {HttpError} 413 when the body is too large; 400 when it broke
 *   off, as when the browser went away.
 */
export async function readBody(
  request: Request,
  limit: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  let body: Uint8Array<ArrayBuffer> | null = null;
  if (!(declared > limit)) {
    try {
      body = await readCapped(request.body, limit);
    } catch {
      throw new HttpError("The request broke off before its end.");
    }
  }
  if (body === null) {
    throw new HttpError("That upload is too large.", 413);
  }
  return body;
}

/**
 * Parses a JSON body, whatever value it holds.
 *
 * @param body - The body's bytes.
 * @returns The parsed value.
 * @throws {HttpError} 400 when the body is not JSON.
 */
function parsedJson(body: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder().decode(body));
  } catch {
    throw new HttpError("The request is not JSON.");
  }
}

/**
 * Reads a JSON object body. JSON that is not an object, such as `null`,
 * reads as an empty object. So each field a caller needs reads as
 * missing.
 *
 * @param request - The request.
 * @param limit - The most bytes accepted.
 * @returns The object; its fields are unchecked.
 * @throws {HttpError} 400 when the body is not JSON, or broke off; 413
 *   when it is too large.
 */
export async function readJsonObject(
  request: Request,
  limit: number,
): Promise<Readonly<Record<string, unknown>>> {
  const parsed = parsedJson(await readBody(request, limit));
  return isRecord(parsed) ? parsed : {};
}
