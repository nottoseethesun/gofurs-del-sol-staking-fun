/**
 * Reads what comes over the network, up to a limit.
 *
 * What is sent may have no end, or may grow to many times its size as
 * it is unpacked. So the bytes are counted as they come out, and
 * nothing is read past the limit.
 *
 * @module
 */

/**
 * Reads a body, and stops at the limit.
 *
 * @param body - The body of a request or of an answer; `null` for none.
 * @param maxBytes - The most bytes to accept.
 * @returns The bytes; `null` when there are more of them than that.
 * @throws When the body breaks off.
 */
export async function readCapped(
  body: ReadableStream<Uint8Array> | null,
  maxBytes: number,
): Promise<Uint8Array<ArrayBuffer> | null> {
  const chunks: Array<Uint8Array> = [];
  let length = 0;
  const reader = body?.getReader();
  for (let next = await reader?.read(); next && !next.done;) {
    length += next.value.length;
    if (length > maxBytes) {
      await reader?.cancel();
      return null;
    }
    chunks.push(next.value);
    next = await reader?.read();
  }
  const bytes = new Uint8Array(length);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.length;
  }
  return bytes;
}
