/**
 * Test helper: checks that what was thrown is a refusal written for the
 * person using the app, a {@link UserError}, with the message and the
 * status a test expects.
 *
 * @module
 */
import assert from "node:assert/strict";
import { UserError } from "../../lib/user-error.ts";

/**
 * A check for `assert.throws` and `assert.rejects`. A failure names
 * what differed: the kind of error, its message or its status.
 *
 * @param message - The whole message the person must read.
 * @param status - The HTTP status that must report it.
 * @returns The check, which passes or throws the assertion that failed.
 */
export function refusal(
  message: string,
  status: number,
): (error: unknown) => true {
  return (error) => {
    assert.ok(
      error instanceof UserError,
      `an error for the person was expected, not ${String(error)}`,
    );
    assert.equal(error.message, message);
    assert.equal(error.status, status);
    return true;
  };
}

/**
 * A check that the app refuses what the chain holds at a configured
 * address. Such a refusal is for the person who configured the app, so
 * it says where to look, and it is reported as the server's own fault.
 *
 * @param what - What is wrong, as the message begins.
 * @returns The check.
 */
export function misconfigured(what: string): (error: unknown) => true {
  return refusal(
    `${what}. Check program, stakePool and mint in ` +
      "config/defaults/staking.json, and any override of them.",
    500,
  );
}

/**
 * A copy of a body without one of its fields.
 *
 * @param body - The body.
 * @param field - The field to leave out.
 * @returns The copy.
 */
export function without(
  body: Readonly<Record<string, unknown>>,
  field: string,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(body).filter(([name]) => name !== field),
  );
}

/**
 * A check that a body is refused for one of its fields: with status
 * 400, and a sentence that opens with the field's name.
 *
 * @param field - The field.
 * @param sent - What the caller sent in it, which must not be repeated.
 * @returns The check, for `assert.throws`.
 */
export function refusedFor(
  field: string,
  sent?: string,
): (error: unknown) => true {
  return (error) => {
    assert.ok(error instanceof UserError, String(error));
    assert.equal(error.status, 400);
    assert.ok(error.message.startsWith(`"${field}" `), error.message);
    if (sent !== undefined) {
      assert.ok(!error.message.includes(sent), error.message);
    }
    return true;
  };
}
