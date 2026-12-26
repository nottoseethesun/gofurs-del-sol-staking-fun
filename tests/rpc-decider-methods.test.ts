/**
 * Tests for how the rpc decider (`lib/rpc/rpc-decider.ts`) treats a
 * method an endpoint does not serve. An endpoint may answer that it
 * cannot serve the method. Or `rpc.json` may say so, and then the
 * endpoint is not asked. Either way the next endpoint is asked, for
 * that request alone, and selection stays where it is. When no endpoint
 * in use serves the method, the request fails with a message that says
 * so.
 *
 * Fake endpoints answer each JSON-RPC payload, on a fake clock.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { RpcMethodUnservedError } from "../lib/rpc/rpc-errors.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import {
  anAccount,
  deciderFixture,
  failOnce,
  gapsOf,
  httpError,
  linesWith,
  result,
  rpcError,
  soon,
  timesOf,
  type Payload,
} from "./helpers/rpc-fakes.ts";

/** An account to read. */
const ACCOUNT = anAccount();

/**
 * Answers one method with a JSON-RPC error, and every other as a
 * healthy endpoint does.
 *
 * @param method - The method refused.
 * @param code - The error's code.
 * @param message - The error's message.
 * @returns The handler.
 */
function refusing(
  method: string,
  code: number,
  message: string,
): (payload: Payload) => unknown {
  return (payload) =>
    payload.method === method ? rpcError(payload, code, message) : undefined;
}

/**
 * Answers one method with an empty list, and every other as a healthy
 * endpoint does.
 *
 * @param method - The method answered.
 * @returns The handler.
 */
function listingNothing(method: string): (payload: Payload) => unknown {
  return (payload) =>
    payload.method === method ? result(payload, []) : undefined;
}

/**
 * Asserts a request failed because no endpoint in use serves its
 * method, with the message a person reads.
 *
 * @param pending - The request.
 * @param method - Its method.
 */
async function assertUnserved(
  pending: Promise<unknown>,
  method: string,
): Promise<void> {
  await assert.rejects(soon(pending), (error: unknown) => {
    assert.ok(error instanceof RpcMethodUnservedError, String(error));
    assert.equal(error.method, method);
    assert.equal(error.status, 503);
    assert.equal(
      error.message,
      `No rpc endpoint in use serves ${method} right now. Try again ` +
        "later, or add an endpoint that does, in an override of rpc.json.",
    );
    return true;
  });
}

describe("createRpcDecider: a method an endpoint answers it cannot serve", () => {
  test("asks the next endpoint, for that request alone, and blames no one", async () => {
    const { decider, fake, lines } = deciderFixture();
    await decider.start();
    fake("a").handle = refusing("getBalance", -32601, "Method not found");
    const { value } = await soon(decider.rpc.getBalance(ACCOUNT).send());
    assert.equal(value, 5n);
    assert.equal(
      lines.at(-1),
      "[rpc] getBalance not served by a (JSON-RPC -32601: method not served); asking another",
    );
    /*- The next request asks the endpoint in use first, as before. */
    await soon(decider.rpc.getBalance(ACCOUNT).send());
    assert.equal(timesOf(fake("a"), "getBalance").length, 2);
    assert.equal(timesOf(fake("b"), "getBalance").length, 2);
    /*- Every other method stays on the endpoint in use. */
    await soon(decider.rpc.getSlot().send());
    assert.equal(timesOf(fake("a"), "getSlot").length, 2);
    assert.equal(timesOf(fake("b"), "getSlot").length, 1);
    assert.deepEqual(decider.status().endpoints, [
      { name: "a", primary: true, state: "in use", why: null },
      { name: "b", primary: false, state: "standby", why: null },
    ]);
    assert.deepEqual(linesWith(lines, "failed (attempt"), []);
  });

  test("an endpoint that keeps no index for an account listing is passed over the same way", async () => {
    const { decider, fake, lines } = deciderFixture();
    await decider.start();
    fake("a").handle = refusing(
      "getProgramAccounts",
      -32010,
      "The program is excluded from account secondary indexes",
    );
    fake("b").handle = listingNothing("getProgramAccounts");
    const listed = await soon(
      decider.rpc.getProgramAccounts(ACCOUNT, { encoding: "base64" }).send(),
    );
    assert.deepEqual(listed, []);
    assert.equal(
      lines.at(-1),
      "[rpc] getProgramAccounts not served by a (JSON-RPC -32010: key excluded from the endpoint's account indexes); asking another",
    );
    assert.equal(decider.status().current, "a");
    assert.deepEqual(linesWith(lines, "failed (attempt"), []);
  });

  test("a node without transaction history is passed over the same way", async () => {
    const { decider, fake, lines } = deciderFixture();
    await decider.start();
    fake("a").handle = refusing(
      "getSignaturesForAddress",
      -32011,
      "Transaction history is not available from this node",
    );
    fake("b").handle = listingNothing("getSignaturesForAddress");
    const listed = await soon(
      decider.rpc.getSignaturesForAddress(ACCOUNT).send(),
    );
    assert.deepEqual(listed, []);
    assert.equal(
      lines.at(-1),
      "[rpc] getSignaturesForAddress not served by a (JSON-RPC -32011: transaction history not available); asking another",
    );
    assert.equal(decider.status().current, "a");
  });
});

describe("createRpcDecider: a method rpc.json says an endpoint does not serve", () => {
  test("goes to the next endpoint, and the first is not asked", async () => {
    const { decider, fake, lines } = deciderFixture({
      unserved: new Map([["a", ["getBalance"]]]),
    });
    await decider.start();
    const logged = lines.length;
    const { value } = await soon(decider.rpc.getBalance(ACCOUNT).send());
    assert.equal(value, 5n);
    assert.equal(timesOf(fake("a"), "getBalance").length, 0);
    assert.equal(timesOf(fake("b"), "getBalance").length, 1);
    assert.equal(decider.status().current, "a");
    assert.equal(lines.length, logged);
  });

  test("is asked of the first endpoint that serves it, in use or not", async () => {
    const { decider, fake } = deciderFixture({
      unserved: new Map([["b", ["getBalance"]]]),
    });
    await decider.start();
    /*- The first endpoint fails one method only, and selection moves
        off it. It still answers the method the second does not serve. */
    fake("a").handle = (payload) => {
      if (payload.method === "getSlot") {
        throw httpError(503);
      }
      return undefined;
    };
    await soon(decider.rpc.getSlot().send());
    assert.equal(decider.status().current, "b");
    const { value } = await soon(decider.rpc.getBalance(ACCOUNT).send());
    assert.equal(value, 5n);
    assert.equal(timesOf(fake("a"), "getBalance").length, 1);
    assert.equal(timesOf(fake("b"), "getBalance").length, 0);
    assert.equal(decider.status().current, "b");
  });
});

describe("createRpcDecider: a method no endpoint in use serves", () => {
  test("fails at once, unsent, when rpc.json says so of each, and says what to do", async () => {
    const { decider, fake } = deciderFixture({
      unserved: new Map([
        ["a", ["getBalance"]],
        ["b", ["getBalance"]],
      ]),
    });
    await decider.start();
    await assertUnserved(decider.rpc.getBalance(ACCOUNT).send(), "getBalance");
    assert.equal(timesOf(fake("a"), "getBalance").length, 0);
    assert.equal(timesOf(fake("b"), "getBalance").length, 0);
  });

  test("an endpoint set aside for another network is not asked in its place", async () => {
    const { decider, fake } = deciderFixture({
      unserved: new Map([["a", ["getBalance"]]]),
    });
    fake("b").handle = (payload) =>
      payload.method === "getGenesisHash"
        ? result(payload, dummyAddress(8))
        : undefined;
    await decider.start();
    await assertUnserved(decider.rpc.getBalance(ACCOUNT).send(), "getBalance");
    assert.equal(timesOf(fake("b"), "getBalance").length, 0);
  });

  test("fails the same way when the one endpoint rpc.json leaves answers it cannot serve it", async () => {
    const { decider, fake, lines } = deciderFixture({
      unserved: new Map([["b", ["getProgramAccounts"]]]),
    });
    await decider.start();
    fake("a").handle = refusing(
      "getProgramAccounts",
      -32010,
      "The program is excluded from account secondary indexes",
    );
    await assertUnserved(
      decider.rpc.getProgramAccounts(ACCOUNT, { encoding: "base64" }).send(),
      "getProgramAccounts",
    );
    assert.equal(
      lines.at(-1),
      "[rpc] getProgramAccounts not served by a (JSON-RPC -32010: key excluded from the endpoint's account indexes); no endpoint serves it",
    );
    assert.equal(timesOf(fake("a"), "getProgramAccounts").length, 1);
    assert.equal(timesOf(fake("b"), "getProgramAccounts").length, 0);
    assert.equal(decider.status().current, "a");
  });

  test("fails the same way when every endpoint answers it cannot serve it, each asked once", async () => {
    const { decider, fake, lines } = deciderFixture();
    await decider.start();
    fake("a").handle = refusing("getBalance", -32601, "Method not found");
    fake("b").handle = refusing("getBalance", -32601, "Method not found");
    await assertUnserved(decider.rpc.getBalance(ACCOUNT).send(), "getBalance");
    assert.deepEqual(lines.slice(-2), [
      "[rpc] getBalance not served by a (JSON-RPC -32601: method not served); asking another",
      "[rpc] getBalance not served by b (JSON-RPC -32601: method not served); no endpoint serves it",
    ]);
    assert.equal(timesOf(fake("a"), "getBalance").length, 1);
    assert.equal(timesOf(fake("b"), "getBalance").length, 1);
    assert.equal(decider.status().current, "a");
  });
});

describe("createRpcDecider: a fault on an endpoint asked in another's place", () => {
  test("is asked again on that endpoint, the retry delay later", async () => {
    const { decider, fake, lines, drive } = deciderFixture({
      unserved: new Map([["a", ["getBalance"]]]),
    });
    await decider.start();
    fake("b").handle = failOnce(httpError(503));
    const { value } = await drive(decider.rpc.getBalance(ACCOUNT).send());
    assert.equal(value, 5n);
    assert.deepEqual(lines.slice(-2), [
      "[rpc] getBalance on b failed (attempt 1): HTTP 503",
      "[rpc] getBalance answered by b after 1 failed attempt(s); b recovered",
    ]);
    /*- Selection did not move: the endpoint in use never failed. So
        the endpoint that failed is asked again `retryDelayMs` later. */
    assert.equal(decider.status().current, "a");
    assert.deepEqual(gapsOf(timesOf(fake("b"), "getBalance")), [250]);
  });

  test("counts against that endpoint, which is reported failing at the rate", async () => {
    const { decider, fake, drive } = deciderFixture({
      unserved: new Map([["a", ["getBalance"]]]),
    });
    await decider.start();
    fake("b").handle = failOnce(httpError(503));
    await drive(decider.rpc.getBalance(ACCOUNT).send());
    /*- One failure and one answer: half of its requests failed. */
    assert.deepEqual(decider.status().endpoints, [
      { name: "a", primary: true, state: "in use", why: null },
      { name: "b", primary: false, state: "failing", why: null },
    ]);
  });
});
