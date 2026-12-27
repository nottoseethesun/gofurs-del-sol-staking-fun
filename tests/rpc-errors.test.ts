/**
 * Tests for the errors the rpc decider raises of its own
 * (`lib/rpc/rpc-errors.ts`). A server answers each with its message and
 * the status 503. So each must be a {@link UserError}, carry that
 * status, and say what an operator can do.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  RpcMethodUnservedError,
  RpcStoppedError,
  RpcUnavailableError,
} from "../lib/rpc/rpc-errors.ts";
import { UserError } from "../lib/user-error.ts";

describe("the rpc decider's own errors", () => {
  test("no endpoint available is a 503 with the message it was given", () => {
    const error = new RpcUnavailableError("No rpc endpoint answered.");
    assert.ok(error instanceof UserError);
    assert.equal(error.name, "RpcUnavailableError");
    assert.equal(error.status, 503);
    assert.equal(error.message, "No rpc endpoint answered.");
  });

  test("a stop is a 503 that says the app is shutting down", () => {
    const error = new RpcStoppedError();
    assert.ok(error instanceof UserError);
    assert.equal(error.name, "RpcStoppedError");
    assert.equal(error.status, 503);
    assert.equal(
      error.message,
      "rpc requests have stopped: the app is shutting down.",
    );
    assert.equal(error.cause, undefined);
  });

  test("a stop keeps the request's last failure as its cause", () => {
    const last = new Error("HTTP 503");
    assert.equal(new RpcStoppedError(last).cause, last);
  });

  test("an unserved method is a 503 that names it, and what to do", () => {
    const error = new RpcMethodUnservedError("getProgramAccounts");
    assert.ok(error instanceof UserError);
    assert.equal(error.name, "RpcMethodUnservedError");
    assert.equal(error.status, 503);
    assert.equal(error.method, "getProgramAccounts");
    assert.equal(
      error.message,
      "None of the rpc endpoints that can be used now serves " +
        "getProgramAccounts. Try again later. If you run the app yourself, " +
        "you can also add an endpoint that does, in an override of rpc.json.",
    );
  });
});
