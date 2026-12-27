/**
 * Tests for an rpc endpoint's health check (`lib/rpc/health.ts`). They
 * cover the right network, and a node that calls itself healthy. They
 * also cover a slot that is current and moving, and the questions a
 * provider of the chain's past is asked on top: whether it keeps the
 * whole of it, with each transaction's time and outcome, and lists
 * enough of it at a time. Each check's requests are answered by a fake.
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
import { NOT_RPC } from "../lib/rpc/rpc-errors.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import { CLOCK_START } from "./helpers/fake-clock.ts";

/*- A dummy genesis hash: the secret scanner flags a real one's entropy. */
const GENESIS = dummyAddress(7);

/** How far behind the highest slot seen an endpoint may be, in these tests. */
const MAX_LAG = 40;

/**
 * A fake endpoint: each method answers, or throws, as given.
 *
 * @param answers - By method: a result, what works one out from the
 *   request's parameters, or something to throw.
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
    return typeof answer === "function"
      ? (answer as (params: ReadonlyArray<unknown>) => unknown)(params)
      : answer;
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
    past: null,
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
    const other = dummyAddress(8);
    const { ask, asked } = endpoint({ ...HEALTHY, getGenesisHash: other });
    const { health, reading } = await checkHealth(ask, expect(), null);
    assert.deepEqual(health, { kind: "wrong-network", genesis: other });
    assert.equal(reading, null);
    assert.deepEqual(
      asked.map(({ method }) => method),
      ["getGenesisHash"],
    );
  });

  test("an answer that is no genesis hash says nothing of the network: no rpc service answered", async () => {
    for (const answer of [undefined, null, "other", 7, { hash: GENESIS }]) {
      const { ask } = endpoint({ ...HEALTHY, getGenesisHash: answer });
      const { health, reading } = await checkHealth(ask, expect(), null);
      assert.deepEqual(health, { kind: "unreachable", reason: NOT_RPC });
      assert.equal(reading, null);
    }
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

  test("a node whose health is anything but ok is unhealthy, and what it answered is not repeated", async () => {
    for (const getHealth of ["behind", "", null, { status: "ok" }]) {
      const { ask } = endpoint({ ...HEALTHY, getHealth });
      const { health, reading } = await checkHealth(ask, expect(), null);
      assert.deepEqual(health, {
        kind: "unhealthy",
        reason: "it does not call itself healthy",
      });
      assert.equal(reading, null);
    }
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

  test("an answer that names no slot makes it unhealthy, and is not repeated", async () => {
    for (const getSlot of [null, "1000", -1, 0, { slot: 1_000 }]) {
      const { ask } = endpoint({ ...HEALTHY, getSlot });
      const { health, reading } = await checkHealth(ask, expect(), null);
      assert.deepEqual(health, {
        kind: "unhealthy",
        reason: "it does not say which slot it has got to",
      });
      assert.equal(reading, null);
    }
  });

  test("a node that has shown no newer slot for a minute is stuck", async () => {
    const { ask } = endpoint(HEALTHY);
    const first = { slot: 1_000n, atMs: CLOCK_START - 60_000 };
    const { health, reading } = await checkHealth(ask, expect(), first);
    assert.deepEqual(health, {
      kind: "unhealthy",
      reason: "slot stuck at 1000",
    });
    /*- What is kept is when it first showed that slot: checks that
        follow one another do not start the minute again. */
    assert.deepEqual(reading, first);
  });

  test("a node that went back stays at the highest slot it has shown, and is stuck there after a minute", async () => {
    const { ask } = endpoint(HEALTHY);
    const highest = { slot: 1_003n, atMs: CLOCK_START - 60_000 };
    const { health, reading } = await checkHealth(ask, expect(), highest);
    assert.deepEqual(health, {
      kind: "unhealthy",
      reason: "slot stuck at 1003",
    });
    assert.deepEqual(reading, highest);
  });

  test("in less than a minute, a slot that has not moved or went back says nothing of the node", async () => {
    const { ask } = endpoint(HEALTHY);
    for (const slot of [1_000n, 1_003n]) {
      const recent = { slot, atMs: CLOCK_START - 59_999 };
      const { health, reading } = await checkHealth(ask, expect(), recent);
      assert.deepEqual(health, { kind: "healthy", slot: 1_000n });
      assert.deepEqual(reading, recent);
    }
  });

  test("a slot that has moved passes however long ago the last check was, and is the one kept", async () => {
    const { ask } = endpoint(HEALTHY);
    const earlier = { slot: 999n, atMs: CLOCK_START - 3_600_000 };
    const { health, reading } = await checkHealth(ask, expect(), earlier);
    assert.deepEqual(health, { kind: "healthy", slot: 1_000n });
    assert.deepEqual(reading, { slot: 1_000n, atMs: CLOCK_START });
  });
});

describe("checkHealth, of a provider of the chain's past", () => {
  /** An address, its first two transactions, and how a list is read. */
  const PAST = {
    address: dummyAddress(8),
    firstTransactions: ["oldest", "second"],
    page: { asked: 100, fewest: 3 },
  } as const;

  /** The address's first transaction, as a list gives it. */
  const OLDEST = { signature: "oldest", blockTime: 1_000n };

  /** A provider that keeps the whole past. */
  const KEEPER = {
    ...HEALTHY,
    getSignaturesForAddress: [OLDEST],
    getTransaction: { slot: 5n, meta: { err: null } },
  };

  /** What is said of one that keeps only a part of the past. */
  const PARTLY = {
    kind: "unhealthy",
    reason: "it does not keep the pool's whole past",
  };

  /**
   * Checks a provider of the past.
   *
   * @param answers - What it answers, by method.
   * @returns What the check found, and what was asked.
   */
  const checkPast = async (answers: Record<string, unknown>) => {
    const { ask, asked } = endpoint(answers);
    const { health, reading } = await checkHealth(
      ask,
      { ...expect(), past: PAST },
      null,
    );
    assert.deepEqual(reading, { slot: 1_000n, atMs: CLOCK_START });
    return { health, asked };
  };

  /**
   * Makes a provider that lists a number of transactions of the address
   * at a time.
   *
   * @param listed - How many.
   * @returns What it answers when it is asked for a list: the first
   *   transaction where that is asked for, or a page of the list.
   */
  const listing =
    (listed: number) =>
    (params: ReadonlyArray<unknown>): unknown => {
      const { before } = params[1] as { readonly before?: string };
      return before === "second"
        ? [OLDEST]
        : Array.from({ length: listed }, (_, at) => ({
            signature: `newer-${at}`,
            blockTime: 2_000n,
          }));
    };

  test("one that lists the first transaction, and holds it, passes", async () => {
    const { health, asked } = await checkPast(KEEPER);
    assert.deepEqual(health, { kind: "healthy", slot: 1_000n });
    assert.deepEqual(asked.slice(3), [
      {
        method: "getSignaturesForAddress",
        params: [
          dummyAddress(8),
          { before: "second", limit: 1, commitment: "finalized" },
        ],
      },
      {
        method: "getTransaction",
        params: [
          "oldest",
          { commitment: "finalized", maxSupportedTransactionVersion: 0 },
        ],
      },
      {
        method: "getSignaturesForAddress",
        params: [dummyAddress(8), { limit: 100, commitment: "finalized" }],
      },
    ]);
  });

  test("one that lists nothing before the second transaction, or another one, keeps only a part", async () => {
    for (const listed of [[], [{ signature: "other" }], [null], null, "ok"]) {
      const { health, asked } = await checkPast({
        ...KEEPER,
        getSignaturesForAddress: listed,
      });
      assert.deepEqual(health, PARTLY);
      assert.equal(asked.length, 4, "the transaction is not asked for");
    }
  });

  test("one that lists the first transaction and holds it no longer keeps only a part", async () => {
    const gone = await checkPast({ ...KEEPER, getTransaction: null });
    assert.deepEqual(gone.health, PARTLY);
    for (const code of [-32011, -32020]) {
      const refused = await checkPast({
        ...KEEPER,
        getTransaction: new RpcAnswerError("history not available", code),
      });
      assert.deepEqual(refused.health, PARTLY, String(code));
    }
  });

  test("one that lists the first transaction without its time cannot tell when anything was", async () => {
    for (const entry of [
      { signature: "oldest", blockTime: null },
      { signature: "oldest" },
    ]) {
      const { health } = await checkPast({
        ...KEEPER,
        getSignaturesForAddress: [entry],
      });
      assert.deepEqual(health, {
        kind: "unhealthy",
        reason: "it does not say when the pool's transactions were",
      });
    }
  });

  test("one that holds the first transaction without its outcome cannot tell what was paid", async () => {
    for (const held of [{ slot: 5n, meta: null }, { slot: 5n }]) {
      const { health } = await checkPast({ ...KEEPER, getTransaction: held });
      assert.deepEqual(health, {
        kind: "unhealthy",
        reason: "it does not say what the pool's transactions did",
      });
    }
  });

  test("one that lists too few at a time would hide the rest of a long list, and is not used", async () => {
    const few = await checkPast({
      ...KEEPER,
      getSignaturesForAddress: listing(2),
    });
    assert.deepEqual(few.health, {
      kind: "unhealthy",
      reason: "it lists 2 transactions at a time, and the app needs 3 or more",
    });
    const enough = await checkPast({
      ...KEEPER,
      getSignaturesForAddress: listing(3),
    });
    assert.deepEqual(enough.health, { kind: "healthy", slot: 1_000n });
  });

  test("one that answers the question with another error is told by its words", async () => {
    const { health } = await checkPast({
      ...KEEPER,
      getSignaturesForAddress: new RpcAnswerError("not on your plan", -32600),
    });
    assert.deepEqual(health, {
      kind: "unhealthy",
      reason:
        "asked for the pool's first transaction, it answered: not on your plan",
    });
  });

  test("one that does not answer the question is unreachable", async () => {
    for (const method of ["getSignaturesForAddress", "getTransaction"]) {
      const { health } = await checkPast({
        ...KEEPER,
        [method]: new Error("HTTP 502"),
      });
      assert.deepEqual(health, { kind: "unreachable", reason: "HTTP 502" });
    }
  });

  test("one that fails an earlier question is not asked for the past", async () => {
    const { ask, asked } = endpoint({ ...KEEPER, getSlot: 900n });
    const { health } = await checkHealth(
      ask,
      { ...expect(1_000n), past: PAST },
      null,
    );
    assert.deepEqual(health, { kind: "unhealthy", reason: "100 slots behind" });
    assert.equal(asked.length, 3);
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
