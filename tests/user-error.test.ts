/**
 * Tests for the base class of errors whose message is written for the
 * person using the app (`lib/user-error.ts`). A server answers such an
 * error with its own message and its HTTP status.
 *
 * @module
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { UserError } from "../lib/user-error.ts";

test("keeps its message, and reports a request to correct by default", () => {
  const error = new UserError("Enter the amount to stake.");
  assert.equal(error.message, "Enter the amount to stake.");
  assert.equal(error.status, 400);
});

test("takes the status that reports it", () => {
  assert.equal(new UserError("The saved file is damaged.", 500).status, 500);
  assert.equal(new UserError("No such stake.", 404).status, 404);
});

test("is an Error, named for what it is", () => {
  const error = new UserError("No such stake.");
  assert.ok(error instanceof Error);
  assert.equal(error.name, "UserError");
  assert.equal(String(error), "UserError: No such stake.");
});

test("a module's own error class extends it, under its own name", () => {
  class StakeError extends UserError {
    override readonly name = "StakeError";
  }
  const error = new StakeError("The stake is still locked.", 409);
  assert.ok(error instanceof UserError);
  assert.equal(error.name, "StakeError");
  assert.equal(error.status, 409);
  assert.equal(error.message, "The stake is still locked.");
});
