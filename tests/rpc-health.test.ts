/**
 * Tests for an rpc endpoint's health check (`lib/rpc/health.ts`). They
 * cover the right network, and a node that calls itself healthy. They
 * also cover a slot that is current and moving. Each check's requests
 * are answered by a fake.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  RpcAnswerError,
  checkHealth,
  describeHealth,
  type Ask,
  type HealthExpectations,
} from "../lib/rpc/health.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import { CLOCK_START } from "./helpers/fake-clock.ts";

/*- A dummy genesis hash: the secret scanner flags a real one's entropy. */
const GENESIS = dummyAddress(7);

/** How far behind the highest slot seen an endpoint may be, in these tests. */
const MAX_LAG = 40;

/**
 * A fake endpoint: each method answers, or throws, as given.
 *
 * @param answers - By method: a result, or something to throw.
 * @param thrown - The methods whose answer is thrown, not returned.
 * @returns The ask, and each request made, in order.
 */
function endpoint(
  answers: Record<string, unknown>,
  thrown: ReadonlyArray<string> = [],
) {
  const asked: Array<{
    readonly method: string;
    readonly params: ReadonlyArray<unknown>;
  }> = [];
  const ask: Ask = async (method, params) => {
    asked.push({ method, params });
    const answer = answers[method];
    if (answer instanceof Error || thrown.includes(method)) {
      throw answer;
    }
    return answer;
  };
  return { ask, asked };
}

/** A healthy node at slot 1,000. */
const HEALTHY = { getGenesisHash: GENESIS, getHealth: "ok", getSlot: 1_000n };

/**
 * The expectations of a check.
 *
 * @param floor - The highest slot seen.
 * @returns The expectations.
 */
function expect(floor = 990n): HealthExpectations {
  return {
    genesisHash: GENESIS,
    maxSlotLag: MAX_LAG,
    floor,
    now: () => CLOCK_START,
  };
}

describe("checkHealth", () => {
  test("a node on the network, healthy and current, passes", async () => {
    const { ask, asked } = endpoint(HEALTHY);
    const { health, reading } = await checkHealth(ask, expect(), null);
    assert.deepEqual(health, { kind: "healthy", slot: 1_000n });
    assert.deepEqual(reading, { slot: 1_000n, atMs: CLOCK_START });
    assert.deepEqual(asked, [
      { method: "getGenesisHash", params: [] },
      { method: "getHealth", params: [] },
      { method: "getSlot", params: [{ commitment: "confirmed" }] },
    ]);
  });

  test("another network fails at once, and nothing more is asked", async () => {
    const { ask, asked } = endpoint({ ...HEALTHY, getGenesisHash: "other" });
    const { health, reading } = await checkHealth(ask, expect(), null);
    assert.deepEqual(health, { kind: "wrong-network", genesis: "other" });
    assert.equal(reading, null);
    assert.deepEqual(
      asked.map(({ method }) => method),
      ["getGenesisHash"],
    );
  });

  test("a node that says it is behind is unhealthy", async () => {
    const { ask, asked } = endpoint({
      ...HEALTHY,
      getHealth: new RpcAnswerError("Node is behind by 300 slots", -32005),
    });
    const { health, reading } = await checkHealth(ask, expect(), null);
    assert.deepEqual(health, {
      kind: "unhealthy",
      reason: "Node is behind by 300 slots",
    });
    assert.equal(reading, null);
    assert.deepEqual(
      asked.map(({ method }) => method),
      ["getGenesisHash", "getHealth"],
    );
  });

  test("a node whose health is anything but ok is unhealthy", async () => {
    const { ask } = endpoint({ ...HEALTHY, getHealth: "behind" });
    assert.deepEqual((await checkHealth(ask, expect(), null)).health, {
      kind: "unhealthy",
      reason: "getHealth answered behind",
    });
  });

  test("a gateway that does not serve getHealth still passes", async () => {
    const { ask } = endpoint({
      ...HEALTHY,
      getHealth: new RpcAnswerError("Method not found", -32601),
    });
    assert.deepEqual((await checkHealth(ask, expect(), null)).health, {
      kind: "healthy",
      slot: 1_000n,
    });
  });

  test("a first request that fails makes it unreachable", async () => {
    const { ask, asked } = endpoint({
      getGenesisHash: new Error("fetch failed"),
    });
    const { health, reading } = await checkHealth(ask, expect(), null);
    assert.deepEqual(health, { kind: "unreachable", reason: "fetch failed" });
    assert.equal(reading, null);
    assert.equal(asked.length, 1);
  });

  test("a health request that fails outright makes it unreachable", async () => {
    const { ask } = endpoint({ ...HEALTHY, getHealth: new Error("HTTP 502") });
    assert.deepEqual((await checkHealth(ask, expect(), null)).health, {
      kind: "unreachable",
      reason: "HTTP 502",
    });
  });

  test("a slot request that fails makes it unreachable", async () => {
    const { ask } = endpoint({
      ...HEALTHY,
      getSlot: new Error("socket hang up"),
    });
    const { health, reading } = await checkHealth(ask, expect(), null);
    assert.deepEqual(health, { kind: "unreachable", reason: "socket hang up" });
    assert.equal(reading, null);
  });

  test("a failure that is no Error is still described", async () => {
    const { ask } = endpoint({ getGenesisHash: "the line dropped" }, [
      "getGenesisHash",
    ]);
    assert.deepEqual((await checkHealth(ask, expect(), null)).health, {
      kind: "unreachable",
      reason: "the line dropped",
    });
  });

  test("a node may trail the highest slot seen by the lag allowed", async () => {
    const { ask } = endpoint(HEALTHY);
    const atTheLimit = await checkHealth(ask, expect(1_040n), null);
    assert.deepEqual(atTheLimit.health, { kind: "healthy", slot: 1_000n });
  });

  test("a node one slot further behind is unhealthy, and its slot is kept", async () => {
    const { ask } = endpoint(HEALTHY);
    const { health, reading } = await checkHealth(ask, expect(1_041n), null);
    assert.deepEqual(health, {
      kind: "unhealthy",
      reason: "41 slots behind",
    });
    assert.deepEqual(reading, { slot: 1_000n, atMs: CLOCK_START });
  });

  test("a node ahead of the highest slot seen passes", async () => {
    const { ask } = endpoint({ ...HEALTHY, getSlot: 5_000n });
    assert.deepEqual((await checkHealth(ask, expect(990n), null)).health, {
      kind: "healthy",
      slot: 5_000n,
    });
  });

  test("a slot read as a number counts as that slot", async () => {
    const { ask } = endpoint({ ...HEALTHY, getSlot: 1_000 });
    assert.deepEqual((await checkHealth(ask, expect(), null)).health, {
      kind: "healthy",
      slot: 1_000n,
    });
  });

  test("a slot that has not moved in a second or more is stuck", async () => {
    const { ask } = endpoint(HEALTHY);
    const stale = { slot: 1_000n, atMs: CLOCK_START - 1_000 };
    const { health, reading } = await checkHealth(ask, expect(), stale);
    assert.deepEqual(health, {
      kind: "unhealthy",
      reason: "slot stuck at 1000",
    });
    assert.deepEqual(reading, { slot: 1_000n, atMs: CLOCK_START });
  });

  test("a slot that went back in a second or more is stuck too", async () => {
    const { ask } = endpoint(HEALTHY);
    const ahead = { slot: 1_003n, atMs: CLOCK_START - 5_000 };
    assert.deepEqual((await checkHealth(ask, expect(), ahead)).health, {
      kind: "unhealthy",
      reason: "slot stuck at 1000",
    });
  });

  test("a slot read again within a second need not have moved", async () => {
    const { ask } = endpoint(HEALTHY);
    const recent = { slot: 1_000n, atMs: CLOCK_START - 999 };
    assert.deepEqual((await checkHealth(ask, expect(), recent)).health, {
      kind: "healthy",
      slot: 1_000n,
    });
  });

  test("a slot that moved since its last check passes", async () => {
    const { ask } = endpoint(HEALTHY);
    const earlier = { slot: 997n, atMs: CLOCK_START - 1_200 };
    assert.deepEqual((await checkHealth(ask, expect(), earlier)).health, {
      kind: "healthy",
      slot: 1_000n,
    });
  });
});

describe("describeHealth", () => {
  test("says what the check found", () => {
    assert.equal(
      describeHealth({ kind: "healthy", slot: 193_579_786n }),
      "healthy, slot 193579786",
    );
    assert.equal(
      describeHealth({ kind: "wrong-network", genesis: "x" }),
      "serves another network (genesis x)",
    );
    assert.equal(
      describeHealth({ kind: "unhealthy", reason: "41 slots behind" }),
      "unhealthy: 41 slots behind",
    );
    assert.equal(
      describeHealth({ kind: "unreachable", reason: "HTTP 503" }),
      "unreachable: HTTP 503",
    );
  });
});

describe("RpcAnswerError", () => {
  test("keeps the JSON-RPC error's code beside its message", () => {
    const error = new RpcAnswerError("Node is behind", -32005);
    assert.equal(error.name, "RpcAnswerError");
    assert.equal(error.message, "Node is behind");
    assert.equal(error.code, -32005);
  });
});
