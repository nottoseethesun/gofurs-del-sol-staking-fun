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
 * No endpoint answered at startup as a healthy node, with the network's
 * genesis hash.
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
      `No rpc endpoint in use serves ${method} right now. Try again ` +
        "later, or add an endpoint that does, in an override of rpc.json.",
      503,
    );
  }
}
