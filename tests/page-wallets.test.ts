/**
 * Tests of how the page tells a person's own "no" from any other
 * failure of a browser wallet (`isRejection` of
 * `app/staking/ui/wallets.ts`).
 *
 * A wallet says that the person turned a request down with the code
 * 4001, or with a message that says it was rejected, denied, declined
 * or canceled, in whatever capitals. The page then says so gently,
 * and does not report a failure. Anything else a wallet throws is a
 * failure, and is shown as one.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { isRejection } from "../app/staking/ui/wallets.ts";

/**
 * Makes an error with a code, as a wallet throws one.
 *
 * @param message - What it says.
 * @param code - Its code.
 * @returns The error.
 */
function coded(message: string, code: unknown): Error {
  return Object.assign(new Error(message), { code });
}

describe("isRejection", () => {
  test("takes the code 4001 as the person's no, whatever the message says", () => {
    assert.equal(isRejection(coded("Something went wrong", 4001)), true);
    assert.equal(isRejection({ code: 4001 }), true);
    assert.equal(isRejection({ code: 4001, message: "" }), true);
  });

  test("takes a message that says rejected, denied, declined or canceled as the person's no", () => {
    const messages = [
      "User rejected the request.",
      "The request was denied",
      "Transaction declined by the user",
      "Signing was canceled.",
      "Plugin Closed: the user did reject it",
    ];
    for (const message of messages) {
      assert.equal(isRejection(new Error(message)), true, message);
    }
  });

  test("reads canceled as a wallet spells it, with one l or with two", () => {
    for (const message of ["Request canceled", "Request cancelled"]) {
      assert.equal(isRejection(new Error(message)), true, message);
    }
  });

  test("reads the message in whatever capitals it is written", () => {
    for (const message of ["USER REJECTED", "Denied", "DECLINED", "Cancel"]) {
      assert.equal(isRejection(new Error(message)), true, message);
    }
  });

  test("reads a message that was thrown as plain text", () => {
    assert.equal(isRejection("Canceled by user"), true);
    assert.equal(isRejection("The wallet is locked"), false);
  });

  test("takes any other failure as a failure", () => {
    const failures = [
      new Error("Insufficient funds for the fee"),
      new Error("The wallet is locked"),
      new Error("Network request failed"),
      new Error(""),
      coded("Unauthorized", 4100),
      coded("Internal error", -32_603),
    ];
    for (const failure of failures) {
      assert.equal(isRejection(failure), false, failure.message);
    }
  });

  test("takes only the number 4001 as the code, and not a text that reads the same", () => {
    assert.equal(isRejection(coded("Something went wrong", "4001")), false);
    assert.equal(isRejection({ code: "4001" }), false);
  });

  test("takes a thrown value that says nothing as a failure", () => {
    for (const nothing of [null, undefined, 0, {}, []]) {
      assert.equal(isRejection(nothing), false, String(nothing));
    }
  });

  test("reads the message of a thrown value that is no Error", () => {
    const thrown = { code: -32_603, message: "User rejected the request." };
    assert.equal(isRejection(thrown), true);
  });
});
