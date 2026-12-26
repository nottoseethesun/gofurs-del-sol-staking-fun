/**
 * Tests for the rpc decider (`lib/rpc/rpc-decider.ts`), through kit's
 * real RPC layer. They cover the start, and what the page may know of
 * the decider. They cover a result, and the slot floor it raises. They
 * cover a fault asked again on the same endpoint while under the rate,
 * and failover once the rate says so. They cover the request's own
 * answer handed back untouched, and a resend carrying identical bytes.
 * No api key is in any log line.
 *
 * Fake endpoints answer each JSON-RPC payload. A fake clock drives
 * retries and waits. Methods an endpoint does not serve are tested in
 * `rpc-decider-methods.test.ts`; rate limits, the hold, a caller that
 * gives up and a shutdown in `rpc-decider-waits.test.ts`.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  SOLANA_ERROR__JSON_RPC__SERVER_ERROR_SEND_TRANSACTION_PREFLIGHT_FAILURE,
  SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR,
  fetchEncodedAccount,
  isSolanaError,
  type Base64EncodedWireTransaction,
} from "@solana/kit";
import { messageOf, traceOf } from "../lib/error-message.ts";
import { NOT_RPC, RpcUnavailableError } from "../lib/rpc/rpc-errors.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import {
  FIRST_SLOT,
  READ_SLOT,
  anAccount,
  answerOnce,
  assertNoKeys,
  deciderFixture,
  failOnce,
  gapsOf,
  httpError,
  linesWith,
  result,
  rpcError,
  soon,
  timesOf,
  type FakeEndpoint,
  type Payload,
} from "./helpers/rpc-fakes.ts";

/** An account to read. */
const ACCOUNT = anAccount();

/** A transaction's bytes, as base64; the fakes never decode them. */
const WIRE = "AQID" as Base64EncodedWireTransaction;

/** The code of a send the network's check before sending refused. */
const PREFLIGHT_FAILURE =
  SOLANA_ERROR__JSON_RPC__SERVER_ERROR_SEND_TRANSACTION_PREFLIGHT_FAILURE;

/**
 * The parameters of each send an endpoint was given.
 *
 * @param fake - The endpoint.
 * @returns Each `sendTransaction` request's parameters, in order.
 */
function sendsOf(fake: FakeEndpoint): Array<ReadonlyArray<unknown>> {
  return fake.seen
    .filter(({ payload }) => payload.method === "sendTransaction")
    .map(({ payload }) => payload.params);
}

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

describe("createRpcDecider: the start", () => {
  test("starts on the first healthy endpoint, and reports names only", async () => {
    const { decider, lines } = deciderFixture();
    assert.equal(decider.slotFloor(), 0n);
    await decider.start();
    assert.deepEqual(decider.status(), {
      network: "test-net",
      current: "a",
      holdRemainingMs: 0,
      endpoints: [
        { name: "a", primary: true, state: "in use", why: null },
        { name: "b", primary: false, state: "standby", why: null },
      ],
    });
    assert.ok(!JSON.stringify(decider.status()).includes("key-"));
    assert.deepEqual(lines, [
      "[rpc] a: healthy, slot 90",
      "[rpc] b: healthy, slot 90",
      "[rpc] using a",
    ]);
  });

  test("refuses to start when no endpoint answers as a healthy node", async () => {
    const { decider, fake, lines } = deciderFixture();
    fake("a").down = true;
    fake("b").down = true;
    await assert.rejects(decider.start(), (error: unknown) => {
      assert.ok(error instanceof RpcUnavailableError);
      assert.equal(
        error.message,
        "No rpc endpoint for test-net answered as a healthy node of that " +
          "network: tried 2. Check this machine's connection, then the " +
          "endpoints in config/defaults/rpc.json.",
      );
      return true;
    });
    assert.deepEqual(lines, [
      "[rpc] a: unreachable: fetch failed: connect ECONNREFUSED a",
      "[rpc] b: unreachable: fetch failed: connect ECONNREFUSED b",
    ]);
  });

  test("sets aside an endpoint that answers another genesis hash", async () => {
    const { decider, fake, lines } = deciderFixture();
    const other = dummyAddress(8);
    fake("b").handle = (payload) =>
      payload.method === "getGenesisHash" ? result(payload, other) : undefined;
    await decider.start();
    assert.deepEqual(lines, [
      "[rpc] a: healthy, slot 90",
      `[rpc] b serves another network (genesis ${other}), not test-net: not used`,
      "[rpc] using a",
    ]);
    assert.deepEqual(decider.status().endpoints, [
      { name: "a", primary: true, state: "in use", why: null },
      { name: "b", primary: false, state: "other network", why: null },
    ]);
  });

  test("an endpoint that no rpc service answers at is down, and not one of another network", async () => {
    const { decider, fake } = deciderFixture();
    fake("a").handle = () => ({ message: "Service temporarily unavailable" });
    await decider.start();
    assert.deepEqual(decider.status().endpoints, [
      { name: "a", primary: true, state: "down", why: NOT_RPC },
      { name: "b", primary: false, state: "in use", why: null },
    ]);
  });

  test("an endpoint far behind what was seen elsewhere fails its check, and the reads are not held to that slot", async () => {
    /*- The fixture allows an endpoint to trail by 50 slots. */
    const behind = deciderFixture({ seenElsewhere: FIRST_SLOT + 51n });
    await assert.rejects(behind.decider.start(), RpcUnavailableError);
    assert.equal(behind.decider.status().endpoints[0]?.why, "51 slots behind");
    const near = deciderFixture({ seenElsewhere: FIRST_SLOT + 50n });
    await near.decider.start();
    assert.equal(near.decider.slotFloor(), FIRST_SLOT);
  });

  test("a node that says it is unhealthy is not used; a gateway without getHealth is", async () => {
    const { decider, fake, lines } = deciderFixture();
    fake("a").handle = refusing(
      "getHealth",
      -32005,
      "Node is behind by 300 slots",
    );
    fake("b").handle = refusing("getHealth", -32601, "Method not found");
    await decider.start();
    assert.deepEqual(lines, [
      "[rpc] a: unhealthy: Node is behind by 300 slots",
      "[rpc] b: healthy, slot 90",
      "[rpc] using b",
    ]);
    assert.deepEqual(decider.status().endpoints, [
      {
        name: "a",
        primary: true,
        state: "down",
        why: "Node is behind by 300 slots",
      },
      { name: "b", primary: false, state: "in use", why: null },
    ]);
  });

  test("a health check's failure names the endpoint, never its URL", async () => {
    const { decider, fake, lines, settings } = deciderFixture();
    const url = settings.endpoints[0]?.url ?? "";
    assert.ok(url.includes("key-a"));
    fake("a").handle = () => {
      throw new Error(`connect ECONNREFUSED ${url}`);
    };
    await decider.start();
    assert.equal(lines[0], "[rpc] a: unreachable: connect ECONNREFUSED a");
    assertNoKeys(lines);
  });

  test("health checks are paced by the endpoint's published limits", async () => {
    /*- Twenty requests in two seconds is one each 100 ms. */
    const { decider, fake, drive } = deciderFixture({
      limits: {
        shortBurst: { windowSeconds: 2, maxRequests: 20 },
        sustained: null,
        heavyMethods: null,
        concurrentConnections: null,
      },
    });
    await drive(decider.start(), 50);
    for (const name of ["a", "b"]) {
      assert.deepEqual(
        fake(name).seen.map(({ payload }) => payload.method),
        ["getGenesisHash", "getHealth", "getSlot"],
      );
      assert.deepEqual(
        gapsOf(fake(name).seen.map(({ atMs }) => atMs)),
        [100, 100],
      );
    }
  });
});

describe("createRpcDecider: a result", () => {
  test("answers through kit, and raises the slot floor from a confirmed read", async () => {
    const { decider } = deciderFixture();
    await decider.start();
    assert.equal(decider.slotFloor(), FIRST_SLOT);
    const { value } = await decider.rpc.getBalance(ACCOUNT).send();
    assert.equal(value, 5n);
    assert.equal(decider.slotFloor(), READ_SLOT);
  });

  test("a read below confirmed raises no floor", async () => {
    const { decider } = deciderFixture();
    await decider.start();
    await decider.rpc.getBalance(ACCOUNT, { commitment: "processed" }).send();
    assert.equal(decider.slotFloor(), FIRST_SLOT);
  });

  test("the slot floor follows the highest slot answered, and never goes down", async () => {
    const { decider, fake } = deciderFixture();
    await decider.start();
    let slot = 130n;
    fake("a").handle = (payload) =>
      payload.method === "getBalance"
        ? result(payload, { context: { slot }, value: 7n })
        : undefined;
    await decider.rpc.getBalance(ACCOUNT).send();
    assert.equal(decider.slotFloor(), 130n);
    slot = 95n;
    const { value } = await decider.rpc.getBalance(ACCOUNT).send();
    assert.equal(value, 7n);
    assert.equal(decider.slotFloor(), 130n);
  });

  test("kit's account helpers pass through it too", async () => {
    const { decider, fake } = deciderFixture();
    await decider.start();
    const account = await fetchEncodedAccount(decider.rpc, ACCOUNT);
    assert.equal(account.exists, false);
    assert.equal(timesOf(fake("a"), "getAccountInfo").length, 1);
  });

  test("every request goes to the endpoint in use", async () => {
    const { decider, fake } = deciderFixture();
    await decider.start();
    for (let n = 0; n < 3; n += 1) {
      await decider.rpc.getBalance(ACCOUNT).send();
    }
    assert.equal(timesOf(fake("a"), "getBalance").length, 3);
    assert.equal(timesOf(fake("b"), "getBalance").length, 0);
  });
});

describe("createRpcDecider: an endpoint's fault", () => {
  test("asks the same endpoint again, the retry delay later, while it is under the rate", async () => {
    const { decider, fake, lines, drive } = deciderFixture();
    await decider.start();
    for (let n = 0; n < 3; n += 1) {
      await decider.rpc.getBalance(ACCOUNT).send();
    }
    fake("a").handle = failOnce(httpError(503));
    const { value } = await drive(decider.rpc.getBalance(ACCOUNT).send());
    assert.equal(value, 5n);
    assert.deepEqual(gapsOf(timesOf(fake("a"), "getBalance").slice(-2)), [250]);
    assert.equal(timesOf(fake("b"), "getBalance").length, 0);
    assert.equal(decider.status().current, "a");
    assert.deepEqual(lines.slice(-2), [
      "[rpc] getBalance on a failed (attempt 1): HTTP 503",
      "[rpc] getBalance answered by a after 1 failed attempt(s); a recovered",
    ]);
  });

  test("an answer that blames the node is a fault too", async () => {
    const { decider, fake, lines, drive } = deciderFixture();
    await decider.start();
    for (let n = 0; n < 3; n += 1) {
      await decider.rpc.getBalance(ACCOUNT).send();
    }
    fake("a").handle = answerOnce((payload) =>
      rpcError(payload, -32005, "Node is behind by 42 slots"),
    );
    const { value } = await drive(decider.rpc.getBalance(ACCOUNT).send());
    assert.equal(value, 5n);
    assert.deepEqual(lines.slice(-2), [
      "[rpc] getBalance on a failed (attempt 1): JSON-RPC -32005: node unhealthy",
      "[rpc] getBalance answered by a after 1 failed attempt(s); a recovered",
    ]);
  });

  test("an answer that is JSON, and no rpc service's, is a fault and never a result", async () => {
    const { decider, fake, lines } = deciderFixture();
    await decider.start();
    fake("a").handle = (payload) =>
      payload.method === "getBalance" ? { error: "Overloaded" } : undefined;
    const { value } = await soon(decider.rpc.getBalance(ACCOUNT).send());
    assert.equal(value, 5n);
    assert.equal(decider.status().current, "b");
    assert.deepEqual(linesWith(lines, "failed (attempt"), [
      `[rpc] getBalance on a failed (attempt 1): ${NOT_RPC}`,
    ]);
  });

  test("fails over once the rate says so, and asks the next endpoint at once", async () => {
    const { decider, fake, lines } = deciderFixture();
    await decider.start();
    fake("a").down = true;
    const { value } = await soon(decider.rpc.getBalance(ACCOUNT).send());
    assert.equal(value, 5n);
    assert.deepEqual(lines.slice(3), [
      "[rpc] getBalance on a failed (attempt 1): fetch failed: connect ECONNREFUSED a",
      "[rpc] FAILOVER: a failed 1 of 1 requests (100%) in 3 min; now using b for 30 min",
      "[rpc] getBalance answered by b after 1 failed attempt(s), after a failed",
    ]);
    assert.deepEqual(decider.status(), {
      network: "test-net",
      current: "b",
      holdRemainingMs: 0,
      endpoints: [
        {
          name: "a",
          primary: true,
          state: "down",
          why: "fetch failed: connect ECONNREFUSED a",
        },
        { name: "b", primary: false, state: "in use", why: null },
      ],
    });
    assertNoKeys(lines);
  });

  test("ten requests that fail together move selection once", async () => {
    const { decider, fake, lines } = deciderFixture();
    await decider.start();
    fake("a").down = true;
    const answers = await soon(
      Promise.all(
        Array.from({ length: 10 }, () =>
          decider.rpc.getBalance(ACCOUNT).send(),
        ),
      ),
    );
    assert.deepEqual(
      answers.map(({ value }) => value),
      Array.from({ length: 10 }, () => 5n),
    );
    assert.equal(linesWith(lines, "FAILOVER").length, 1);
    /*- One check of the endpoint moved to, beside the one at the start. */
    assert.equal(timesOf(fake("b"), "getGenesisHash").length, 2);
    assert.equal(decider.status().current, "b");
  });

  test("logs a request's first five failed attempts, then each fiftieth", async () => {
    const { decider, fake, lines, drive } = deciderFixture({ names: ["a"] });
    await decider.start();
    let failures = 0;
    fake("a").handle = (payload) => {
      if (payload.method === "getBalance" && failures < 50) {
        failures += 1;
        throw httpError(503);
      }
      return undefined;
    };
    const { value } = await drive(decider.rpc.getBalance(ACCOUNT).send());
    assert.equal(value, 5n);
    assert.deepEqual(
      linesWith(lines, "failed (attempt"),
      [1, 2, 3, 4, 5, 50].map(
        (attempt) =>
          `[rpc] getBalance on a failed (attempt ${attempt}): HTTP 503`,
      ),
    );
    assert.equal(
      lines.at(-1),
      "[rpc] getBalance answered by a after 50 failed attempt(s); a recovered",
    );
  });

  test("a send asked again on the same endpoint carries identical bytes", async () => {
    const { decider, fake, drive } = deciderFixture();
    await decider.start();
    for (let n = 0; n < 3; n += 1) {
      await decider.rpc.getBalance(ACCOUNT).send();
    }
    fake("a").handle = failOnce(httpError(502), "sendTransaction");
    const signature = await drive(
      decider.rpc.sendTransaction(WIRE, { encoding: "base64" }).send(),
    );
    assert.equal(signature, "sig");
    const [first, second, ...rest] = sendsOf(fake("a"));
    assert.equal(first?.[0], WIRE);
    assert.deepEqual(second, first);
    assert.deepEqual(rest, []);
  });

  test("a send that fails over carries identical bytes to the next endpoint", async () => {
    const { decider, fake } = deciderFixture();
    await decider.start();
    fake("a").down = true;
    const signature = await soon(
      decider.rpc.sendTransaction(WIRE, { encoding: "base64" }).send(),
    );
    assert.equal(signature, "sig");
    const [refused, ...others] = sendsOf(fake("a"));
    const [answered, ...more] = sendsOf(fake("b"));
    assert.equal(refused?.[0], WIRE);
    assert.deepEqual(answered, refused);
    assert.deepEqual([others, more], [[], []]);
  });
});

describe("createRpcDecider: the request's own answer", () => {
  test("hands back the request's own answer untouched, asks once, and blames no endpoint", async () => {
    const { decider, fake, lines, drive } = deciderFixture();
    await decider.start();
    for (let n = 0; n < 3; n += 1) {
      await decider.rpc.getBalance(ACCOUNT).send();
    }
    fake("a").handle = (payload) =>
      payload.method === "sendTransaction"
        ? rpcError(payload, -32002, "Transaction simulation failed", {
            err: "BlockhashNotFound",
            logs: [],
            accounts: null,
            unitsConsumed: 0n,
            returnData: null,
          })
        : undefined;
    for (let n = 0; n < 2; n += 1) {
      await assert.rejects(
        soon(decider.rpc.sendTransaction(WIRE, { encoding: "base64" }).send()),
        (error: unknown) => isSolanaError(error, PREFLIGHT_FAILURE),
      );
    }
    assert.equal(sendsOf(fake("a")).length, 2);
    assert.equal(sendsOf(fake("b")).length, 0);
    assert.deepEqual(linesWith(lines, "failed (attempt"), []);
    /*- Had the two answers counted as failures, this fault would make
        three failures in six requests, and selection would move. */
    fake("a").handle = failOnce(httpError(503));
    await drive(decider.rpc.getBalance(ACCOUNT).send());
    assert.equal(decider.status().current, "a");
  });

  test("an answer that repeats the endpoint's key is told with the endpoint's name in its place", async () => {
    const { decider, fake } = deciderFixture({ names: ["keyed-node"] });
    await decider.start();
    fake("keyed-node").handle = refusing(
      "getBalance",
      -32052,
      "API key key-keyed-node may not call this method",
    );
    await assert.rejects(
      soon(decider.rpc.getBalance(ACCOUNT).send()),
      (error: unknown) => {
        const told = `${messageOf(error)}\n${traceOf(error)}`;
        assert.ok(told.includes("API key keyed-node may not call"), told);
        assert.equal(told.includes("key-keyed-node"), false, told);
        return true;
      },
    );
  });

  test("hands back an HTTP 400 as it came, and asks once", async () => {
    const { decider, fake, lines } = deciderFixture();
    await decider.start();
    fake("a").handle = failOnce(httpError(400));
    await assert.rejects(
      soon(decider.rpc.getBalance(ACCOUNT).send()),
      (error: unknown) => {
        assert.ok(
          isSolanaError(error, SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR),
        );
        assert.equal(error.context.statusCode, 400);
        return true;
      },
    );
    assert.equal(timesOf(fake("a"), "getBalance").length, 1);
    assert.equal(timesOf(fake("b"), "getBalance").length, 0);
    assert.deepEqual(linesWith(lines, "failed (attempt"), []);
    assert.equal(decider.status().current, "a");
  });
});
