/**
 * A request's body, checked against its JSON Schema, compiled by Ajv.
 * The check gives the body, typed, or a plain 400. The 400 says the
 * first thing wrong. Every request the page sends with a body is
 * checked this way (`lib/staking/api-schema.ts`).
 *
 * A message never repeats a value the caller sent, only a field's name.
 * So nothing a caller typed reaches an answer or a log by this path.
 *
 * @module
 */
import type { ErrorObject, ValidateFunction } from "ajv/dist/2020.js";
import { HttpError } from "./respond.ts";

/** The longest field name a message repeats back. */
const NAME_SHOWN = 64;

/**
 * Quotes a name the caller sent, as JSON does. Its control characters
 * are escaped. So a caller's text cannot write terminal codes into the
 * log a message goes to. At most {@link NAME_SHOWN} characters of the
 * name are quoted.
 *
 * @param name - The name, as sent.
 * @returns It, quoted.
 */
function quoted(name: unknown): string {
  return JSON.stringify(String(name).slice(0, NAME_SHOWN));
}

/**
 * Says what one schema error means, plainly.
 *
 * @param error - Ajv's first error.
 * @param formatWords - What each of the api's formats means, by name.
 * @returns A sentence for the caller.
 */
export function describeSchemaError(
  error: ErrorObject,
  formatWords: Readonly<Record<string, string>> = {},
): string {
  const field = error.instancePath.replace(/^\//, "");
  const params = error.params as Record<string, unknown>;
  switch (error.keyword) {
    case "additionalProperties":
      return `The request has a field it does not take: ${quoted(params.additionalProperty)}.`;
    case "required":
      return `The request needs "${String(params.missingProperty)}".`;
    case "format":
      return `"${field}" must be ${formatWords[String(params.format)] ?? String(params.format)}.`;
    case "type":
      return `"${field || "The request"}" must be ${String(params.type)}.`;
    default:
      return `"${field || "The request"}" ${error.message ?? "is not valid"}.`;
  }
}

/**
 * Checks a body against one schema.
 *
 * @param validate - The schema, compiled.
 * @param body - The parsed JSON.
 * @param formatWords - What each of the api's formats means, by name.
 * @returns The body, typed.
 * @throws {HttpError} 400, saying the first thing wrong.
 */
export function validBody<T>(
  validate: ValidateFunction<T>,
  body: unknown,
  formatWords: Readonly<Record<string, string>> = {},
): T {
  if (validate(body)) {
    return body;
  }
  const [first] = validate.errors ?? [];
  throw new HttpError(
    first === undefined
      ? "The request is not valid."
      : describeSchemaError(first, formatWords),
  );
}
