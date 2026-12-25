/**
 * The message of anything thrown, for a log line or a reply. JavaScript
 * lets any value be thrown. So it is an `Error`'s own message, or the
 * message of an object that carries one, or the value as text.
 *
 * A browser wallet often throws a plain object with a `message` and a
 * `code`, and no `Error` at all. As text such an object says nothing:
 * `[object Object]`. Its message is what a person can read.
 *
 * @module
 */

/**
 * Describes a thrown value as text.
 *
 * @param error - Anything thrown.
 * @returns An `Error`'s message, or the `message` of an object that has
 *   one as text, or the value as text.
 */
export function messageOf(error: unknown): string {
  if (
    typeof error === "object" &&
    error !== null &&
    "message" in error &&
    typeof error.message === "string"
  ) {
    return error.message;
  }
  return String(error);
}
