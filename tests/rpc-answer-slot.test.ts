/**
 * Tests of how far an answer shows its rpc endpoint to have got
 * (`lib/rpc/answer-slot.ts`): a read at a commitment that counts, the
 * status of a transaction, and every other answer, which shows nothing.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { confirmedSlotOf } from "../lib/rpc/answer-slot.ts";

/**
 * Makes a JSON-RPC envelope with a result that names its slot.
 *
 * @param slot - The slot the answer was given at.
 * @param value - The rest of the result.
 * @returns The envelope.
 */
function answer(slot: unknown, value: unknown = null): unknown {
  return { jsonrpc: "2.0", id: "1", result: { context: { slot }, value } };
}

/**
 * Makes a request.
 *
 * @param method - Its method.
 * @param params - Its parameters.
 * @returns The request.
 */
function request(method: string, ...params: ReadonlyArray<unknown>): unknown {
  return { jsonrpc: "2.0", id: "1", method, params };
}

/** A request for the status of a transaction. */
const STATUS = request("getSignatureStatuses", ["made-up-signature"], {
  searchTransactionHistory: true,
});

/**
 * Makes a transaction's status.
 *
 * @param slot - The slot of its block.
 * @param confirmationStatus - How settled that block is.
 * @returns The status.
 */
function status(slot: unknown, confirmationStatus: unknown): unknown {
  return { slot, confirmations: 1, err: null, confirmationStatus };
}

describe("how far an answer shows its endpoint to have got", () => {
  test("is the slot of a read at confirmed or finalized", () => {
    for (const commitment of ["confirmed", "finalized"]) {
      const asked = request("getMultipleAccounts", ["a"], { commitment });
      assert.equal(confirmedSlotOf(asked, answer(120n)), 120n);
      assert.equal(confirmedSlotOf(asked, answer(120)), 120n);
    }
  });

  test("is not known from a read at processed, or from one that names no commitment", () => {
    for (const config of [{ commitment: "processed" }, {}, null]) {
      const asked = request("getMultipleAccounts", ["a"], config);
      assert.equal(confirmedSlotOf(asked, answer(120n)), 0n);
    }
  });

  test("is the slot of a transaction's block, once that block is confirmed", () => {
    for (const settled of ["confirmed", "finalized"]) {
      assert.equal(
        confirmedSlotOf(STATUS, answer(150n, [status(118n, settled)])),
        118n,
      );
    }
  });

  test("is the newest of several transactions' blocks", () => {
    const statuses = [
      status(118n, "confirmed"),
      null,
      status(121, "finalized"),
      status(140n, "processed"),
    ];
    assert.equal(confirmedSlotOf(STATUS, answer(150n, statuses)), 121n);
  });

  test("is not known from a status whose block is not confirmed, nor from the slot of that answer", () => {
    for (const value of [
      [status(118n, "processed")],
      [status(118n, null)],
      [null],
      [],
      null,
    ]) {
      assert.equal(confirmedSlotOf(STATUS, answer(150n, value)), 0n);
    }
  });

  test("is not known from an answer with no slot, or of another shape", () => {
    const asked = request("getMultipleAccounts", ["a"], {
      commitment: "confirmed",
    });
    for (const response of [
      null,
      undefined,
      "busy",
      {},
      { result: null },
      { result: 7 },
      { result: { value: 7 } },
      answer("120"),
      answer(1.5),
      answer(-3),
    ]) {
      assert.equal(confirmedSlotOf(asked, response), 0n);
      assert.equal(confirmedSlotOf(null, response), 0n);
      assert.equal(confirmedSlotOf(STATUS, response), 0n);
    }
  });
});
