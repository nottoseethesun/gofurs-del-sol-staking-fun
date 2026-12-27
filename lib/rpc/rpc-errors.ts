/**
 * The errors the rpc decider raises of its own. They are not the errors
 * a request's endpoint answered with.
 *
 * Each is a {@link UserError} with status 503. A server answers them
 * with their message. The message says what happened in words an
 * operator can act on.
 *
 * And the words for an endpoint that answers, though not as an rpc
 * service does ({@link NOT_RPC}).
 *
 * @module
 */
import { UserError } from "../user-error.ts";

/**
 * What is said of an endpoint whose answer is no JSON, or is JSON with
 * neither a result nor an error in it.
 */
export const NOT_RPC = "it does not answer as an rpc service does";

/**
 * No endpoint answered as a healthy node, with the network's genesis
 * hash: as the app started, or as the first request was made in an order
 * that a person set.
 */
export class RpcUnavailableError extends UserError {
  override readonly name = "RpcUnavailableError";
  constructor(message: string) {
    super(message, 503);
  }
}

/**
 * The decider was stopped, for a shutdown, while this request would
 * have waited. The request would have waited in a hold, or to be asked
 * again. Its last failure is the cause.
 */
export class RpcStoppedError extends UserError {
  override readonly name = "RpcStoppedError";
  constructor(cause?: unknown) {
    super("rpc requests have stopped: the app is shutting down.", 503);
    this.cause = cause;
  }
}

/**
 * The list of the past's providers that a read went through is no longer
 * in use: the person changed it, or many other lists were used since
 * (`lib/chain/past-lists.ts`).
 */
export class PastListEndedError extends UserError {
  override readonly name = "PastListEndedError";
  constructor() {
    super(
      "This read of the network's past was ended, since its list of history " +
        "providers is no longer in use. Try it again.",
      503,
    );
  }
}

/**
 * No endpoint that is in use serves the method a request asked for. A
 * public endpoint often refuses the methods that list accounts.
 * `rpc.json` names what each endpoint does not serve, and an endpoint
 * can say so itself (`classify.ts`, a capability).
 */
export class RpcMethodUnservedError extends UserError {
  override readonly name = "RpcMethodUnservedError";

  /**
   * @param method - The rpc method no endpoint serves.
   */
  constructor(readonly method: string) {
    super(
      `None of the rpc endpoints that can be used now serves ${method}. ` +
        "Try again later. If you run the app yourself, you can also add an " +
        "endpoint that does, in an override of rpc.json.",
      503,
    );
  }
}
