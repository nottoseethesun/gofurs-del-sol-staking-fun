/**
 * Classifies one rpc attempt: whether the endpoint failed, or the
 * request got its own answer.
 *
 * The decider (`rpc-decider.ts`) acts on the verdict. So this module is
 * where two cases are told apart. One is "the endpoint is the problem".
 * The other is "the request is the problem". The two must never be
 * confused. Counting a request's own answer against an endpoint retires
 * healthy endpoints for a bad transaction. Passing an endpoint's
 * failure back as an answer fails an action another try would serve.
 *
 * - **fault**: the endpoint failed. The failure may be no connection,
 *   TLS, or a timeout. It may be an HTTP 5xx, 401, 402, 403, 404, 405,
 *   408, 410 or 421, or a 3xx, which sends the app on to another
 *   address. It may be a body that is not JSON, or one that holds
 *   neither a result nor an error with a code, as a gateway sends one
 *   that has no node behind it. It may be a JSON-RPC
 *   answer that blames the node. One such answer is -32005 node
 *   unhealthy. Another is -32016 minimum context slot not reached (the
 *   node is behind). Others are -32019 long-term storage unreachable,
 *   and -32603 internal error. Each of these is a fault. It counts
 *   against the endpoint, and the request is asked again.
 * - **capability**: the endpoint cannot serve this method. It answers
 *   -32601 method not found, from a gateway that restricts methods. Or
 *   it answers -32010 key excluded from account secondary indexes, as
 *   an endpoint does that keeps no index for the accounts a listing
 *   asks for. Or it answers -32011 transaction history unavailable.
 *   Asking it again cannot help, so the request alone tries another
 *   endpoint; nothing is counted.
 * - **rate-limited**: HTTP 429, -32429, or a message saying so. The
 *   endpoint is up but this process is too fast. The decider waits
 *   before asking it again. The wait doubles with each such answer in a
 *   row, up to a cap. Each also counts against the endpoint, as a fault
 *   does. So a long run of them can move the decider to another
 *   endpoint.
 * - **answer**: the request's own result. It may be HTTP 400 or 413, a
 *   preflight failure (-32002), or invalid params. It may be a block or
 *   slot not available, or any code not named above. Handed back
 *   untouched, so kit raises the right error with its data; nothing is
 *   counted.
 * - **ok**: a result.
 * - **aborted**: the caller gave up; rethrown, nothing counted.
 *
 * JSON-RPC errors arrive inside a 200 response. They are read from the
 * envelope here, before kit turns them into errors. Kit parses Solana
 * responses with integers as `bigint`, so a code is read with `Number`.
 *
 * @module
 */
import {
  SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR,
  isSolanaError,
} from "@solana/kit";
import { reasonOf } from "../error-message.ts";
import { NOT_RPC } from "./rpc-errors.ts";

/** What one attempt says about its endpoint. */
export type Verdict =
  | { readonly kind: "ok" }
  | { readonly kind: "answer" }
  | { readonly kind: "fault"; readonly reason: string }
  | { readonly kind: "capability"; readonly reason: string }
  | {
      readonly kind: "rate-limited";
      readonly reason: string;
      /** The wait the endpoint asked for, or `null` when it named none. */
      readonly retryAfterMs: number | null;
    }
  | { readonly kind: "aborted" };

/** JSON-RPC codes that blame the node, with what they mean. */
const FAULT_CODES: ReadonlyMap<number, string> = new Map([
  [-32005, "node unhealthy"],
  [-32016, "node behind: minimum context slot not reached"],
  [-32019, "long-term storage unreachable"],
  [-32603, "internal error"],
]);

/** JSON-RPC codes that say the endpoint cannot serve the method. */
const CAPABILITY_CODES: ReadonlyMap<number, string> = new Map([
  [-32601, "method not served"],
  [-32010, "key excluded from the endpoint's account indexes"],
  [-32011, "transaction history not available"],
]);

/** A gateway's own rate-limit code. */
const RATE_LIMIT_CODE = -32429;

/** HTTP statuses, other than 5xx, that are the endpoint's fault. */
const FAULT_STATUSES: ReadonlySet<number> = new Set([
  401, 402, 403, 404, 405, 408, 410, 421,
]);

/** A message that says the caller is too fast. */
const RATE_LIMIT_MESSAGE = /rate.?limit|too many requests/i;

/** What an HTTP status says of an address, for a person who typed it. */
const STATUS_WORDS: ReadonlyMap<number, string> = new Map([
  [401, "the key or the address was not accepted"],
  [402, "the provider asks for a payment"],
  [403, "the key or the address was not accepted"],
  [404, "no rpc service answers at that address"],
  [405, "no rpc service answers at that address"],
  [429, "too many requests for now"],
]);

/**
 * Tells whether an HTTP status sends the app on to another address.
 * That one could be anyone's, and need not be https, so no attempt
 * follows it (`endpoint-transport.ts`).
 *
 * @param status - The status.
 * @returns Whether it does.
 */
function isRedirect(status: number): boolean {
  return status >= 300 && status < 400;
}

/**
 * Tells whether a response holds a result.
 *
 * @param response - What the transport returned.
 * @returns Whether it does. A result can be `null`.
 */
export function holdsResult(
  response: unknown,
): response is { readonly result: unknown } {
  return (
    typeof response === "object" && response !== null && "result" in response
  );
}

/**
 * Reads a JSON-RPC error out of a response envelope.
 *
 * @param response - What the transport returned.
 * @returns The error's code and message; `null` when the response holds
 *   no error with a code.
 */
export function rpcErrorOf(
  response: unknown,
): { readonly code: number; readonly message: string } | null {
  if (typeof response !== "object" || response === null) {
    return null;
  }
  const error: unknown = (response as { readonly error?: unknown }).error;
  if (typeof error !== "object" || error === null) {
    return null;
  }
  const { code, message } = error as {
    readonly code?: unknown;
    readonly message?: unknown;
  };
  if (typeof code !== "number" && typeof code !== "bigint") {
    return null;
  }
  return {
    code: Number(code),
    message: typeof message === "string" ? message : "",
  };
}

/**
 * Classifies a response the endpoint sent.
 *
 * @param response - The JSON-RPC envelope, as the transport returned it.
 * @returns The verdict.
 */
export function classifyResponse(response: unknown): Verdict {
  const error = rpcErrorOf(response);
  if (error === null) {
    return holdsResult(response)
      ? { kind: "ok" }
      : { kind: "fault", reason: NOT_RPC };
  }
  const fault = FAULT_CODES.get(error.code);
  if (fault !== undefined) {
    return { kind: "fault", reason: `JSON-RPC ${error.code}: ${fault}` };
  }
  const capability = CAPABILITY_CODES.get(error.code);
  if (capability !== undefined) {
    return {
      kind: "capability",
      reason: `JSON-RPC ${error.code}: ${capability}`,
    };
  }
  if (
    error.code === RATE_LIMIT_CODE ||
    RATE_LIMIT_MESSAGE.test(error.message)
  ) {
    return {
      kind: "rate-limited",
      reason: `JSON-RPC ${error.code}: rate limited`,
      retryAfterMs: null,
    };
  }
  return { kind: "answer" };
}

/**
 * Reads a `Retry-After` header: seconds, or an HTTP date.
 *
 * @param value - The header's value, if any.
 * @param now - The clock, for a date.
 * @returns The wait in milliseconds, or `null` when absent or unreadable.
 */
export function retryAfterMs(
  value: string | null | undefined,
  now: () => number,
): number | null {
  if (value === null || value === undefined || value.trim() === "") {
    return null;
  }
  const seconds = Number(value);
  if (Number.isFinite(seconds)) {
    return seconds >= 0 ? Math.round(seconds * 1000) : null;
  }
  const at = Date.parse(value);
  return Number.isNaN(at) ? null : Math.max(0, at - now());
}

/**
 * Describes what an attempt threw, in words a person can use. An HTTP
 * status is said with what it means. Anything else is said with its
 * cause: undici says only "fetch failed", and the cause says why.
 *
 * @param error - What the attempt threw.
 * @returns The words, with no full stop.
 */
export function thrownText(error: unknown): string {
  if (isSolanaError(error, SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR)) {
    const { statusCode } = error.context;
    const words = isRedirect(statusCode)
      ? "it sends the app on to another address"
      : STATUS_WORDS.get(statusCode);
    return words === undefined
      ? `HTTP ${statusCode}`
      : `HTTP ${statusCode}, ${words}`;
  }
  if (error instanceof DOMException && error.name === "TimeoutError") {
    return "it did not answer in time";
  }
  return reasonOf(error);
}

/**
 * Classifies an error the attempt threw.
 *
 * @param error - What the attempt threw.
 * @param callerAborted - Whether the caller's own signal has fired.
 *   That tells the caller's abort apart from the attempt's timeout.
 * @param now - The clock, for a `Retry-After` date.
 * @returns The verdict.
 */
export function classifyThrown(
  error: unknown,
  callerAborted: boolean,
  now: () => number,
): Verdict {
  if (callerAborted) {
    return { kind: "aborted" };
  }
  if (isSolanaError(error, SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR)) {
    const { statusCode, headers } = error.context;
    if (statusCode === 429) {
      return {
        kind: "rate-limited",
        reason: thrownText(error),
        retryAfterMs: retryAfterMs(headers.get("retry-after"), now),
      };
    }
    if (
      statusCode >= 500 ||
      isRedirect(statusCode) ||
      FAULT_STATUSES.has(statusCode)
    ) {
      return { kind: "fault", reason: thrownText(error) };
    }
    return { kind: "answer" };
  }
  return { kind: "fault", reason: thrownText(error) };
}
