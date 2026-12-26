/**
 * What anything thrown says, for a log line or a reply: its message,
 * the messages of what caused it, or its whole trace; and which of the
 * system's errors it is. JavaScript lets any value be thrown. So the
 * message is an `Error`'s own, or that of an object that carries one, or
 * the value as text.
 *
 * A browser wallet often throws a plain object with a `message` and a
 * `code`, and no `Error` at all. As text such an object says nothing:
 * `[object Object]`. Its message is what a person can read.
 *
 * Node tries each address of a host in turn. When none takes the
 * connection, it throws one error that gathers the error of each, and
 * whose own message is empty. What those say is then the message.
 *
 * @module
 */

/**
 * Says what an error whose message is empty stands for.
 *
 * @param error - The error.
 * @returns The messages of the errors it gathers, each once, or else
 *   the system's code for it; empty when it has neither.
 */
function insteadOfMessage(error: object): string {
  const gathered: ReadonlyArray<unknown> =
    error instanceof AggregateError ? error.errors : [];
  const told = new Set(gathered.map(messageOf));
  told.delete("");
  if (told.size > 0) {
    return [...told].join("; ");
  }
  return "code" in error && typeof error.code === "string" ? error.code : "";
}

/**
 * Describes a thrown value as text.
 *
 * @param error - Anything thrown.
 * @returns An `Error`'s message, or the `message` of an object that has
 *   one as text, or the value as text. Where the message is empty, it is
 *   what the errors it gathers say, or its code.
 */
export function messageOf(error: unknown): string {
  if (
    typeof error === "object" &&
    error !== null &&
    "message" in error &&
    typeof error.message === "string"
  ) {
    return error.message === "" ? insteadOfMessage(error) : error.message;
  }
  return String(error);
}

/**
 * Tells whether a thrown value is one certain error of the system's.
 *
 * @param error - Anything thrown.
 * @param code - The error's code, such as `ENOENT` for "no such file".
 * @returns Whether it is.
 */
export function hasCode(error: unknown, code: string): boolean {
  return error instanceof Error && "code" in error && error.code === code;
}

/**
 * Lists a thrown value, and each error that caused it.
 *
 * @param error - Anything thrown.
 * @returns The value, then its cause, then that one's, each once.
 */
export function withCauses(error: unknown): Array<unknown> {
  const seen = new Set<unknown>();
  let cause = error;
  do {
    seen.add(cause);
    cause = cause instanceof Error ? cause.cause : undefined;
  } while (cause !== undefined && !seen.has(cause));
  return [...seen];
}

/**
 * Says why something failed, in one line: a thrown value's message, and
 * the message of each error that caused it. The first alone can say too
 * little: `fetch` says only that it failed, and its cause says why.
 *
 * @param error - Anything thrown.
 * @returns Such as `fetch failed: connect ECONNREFUSED 127.0.0.1:80`. A
 *   sentence loses its full stop where a cause follows it.
 */
export function reasonOf(error: unknown): string {
  const messages = withCauses(error).map(messageOf);
  return messages
    .map((message, at) =>
      at < messages.length - 1 ? message.replace(/\.$/, "") : message,
    )
    .join(": ");
}

/**
 * Tells where a thrown value came from: its stack, and the stack of
 * each error that caused it.
 *
 * @param error - Anything thrown.
 * @returns The stacks, on as many lines as they take. A value that is
 *   no `Error` has none, and is described as {@link messageOf} does.
 */
export function traceOf(error: unknown): string {
  return withCauses(error)
    .map((cause) =>
      cause instanceof Error
        ? (cause.stack ?? String(cause))
        : messageOf(cause),
    )
    .join("\ncaused by: ");
}
