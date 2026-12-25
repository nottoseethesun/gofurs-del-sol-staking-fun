/**
 * Reads request bodies, each limited in size before it is read. So no
 * request can make an app's server hold more than the limit allows.
 *
 * @module
 */
import { HttpError } from "./respond.ts";

/** The largest JSON body accepted, in bytes. */
export const MAX_JSON_BYTES = 16 * 1024;

/**
 * Reads a body, refusing one larger than the limit.
 *
 * @param request - The request.
 * @param limit - The most bytes accepted.
 * @returns The body's bytes.
 * @throws {HttpError} 413 when the body is too large.
 */
export async function readBody(
  request: Request,
  limit: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > limit) {
    throw new HttpError("That upload is too large.", 413);
  }
  const chunks: Array<Uint8Array> = [];
  let total = 0;
  const reader = request.body?.getReader();
  for (let next = await reader?.read(); next && !next.done;) {
    total += next.value.length;
    if (total > limit) {
      await reader?.cancel();
      throw new HttpError("That upload is too large.", 413);
    }
    chunks.push(next.value);
    next = await reader?.read();
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.length;
  }
  return body;
}

/**
 * Reads a JSON object body. JSON that is not an object, such as `null`,
 * reads as an empty object. So each field a caller needs reads as
 * missing.
 *
 * @param request - The request.
 * @returns The object; its fields are unchecked.
 * @throws {HttpError} 400 when the body is not JSON; 413 when it is too
 *   large.
 */
export async function readJsonObject(
  request: Request,
): Promise<Readonly<Record<string, unknown>>> {
  const parsed = await readJson(request, MAX_JSON_BYTES);
  return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : {};
}

/**
 * Reads a JSON body, whatever value it holds; the caller checks it.
 *
 * @param request - The request.
 * @param limit - The most bytes accepted.
 * @returns The parsed value.
 * @throws {HttpError} 400 when the body is not JSON; 413 when it is too
 *   large.
 */
export async function readJson(
  request: Request,
  limit: number,
): Promise<unknown> {
  const text = new TextDecoder().decode(await readBody(request, limit));
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError("The request is not JSON.");
  }
}
