/**
 * Whether a value from outside is an object with keys.
 *
 * JSON that comes from a file, a browser or a request can be anything:
 * a number, a list, or `null`, which JavaScript calls an object too. So
 * whatever reads fields out of such a value asks this first.
 *
 * @module
 */

/**
 * Tells whether a value is an object with keys. A list is not one, and
 * neither is `null`.
 *
 * @param value - Any value.
 * @returns Whether it is.
 */
export function isRecord(
  value: unknown,
): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
