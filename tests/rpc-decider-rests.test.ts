/**
 * Tests of the rpc decider (`lib/rpc/rpc-decider.ts`) when an endpoint
 * asks for a long rest, and of the health check's own turn at an
 * endpoint. A long rest is not waited out while another endpoint can
 * answer. With no other, the request waits for it. A short one is waited
 * out, by a health check too, which is told apart from a fault that way.
 * They also cover the methods of a transaction, which go ahead of the
 * others that wait for their turn.
 *
 * Fake endpoints answer each JSON-RPC payload, and record when each
 * request reached them. A fake clock moves time. A rest is long here
 * once it is over 30 seconds.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { RpcDecider } from "../lib/rpc/rpc-decider.ts";
import { settleAll } from "./helpers/fake-clock.ts";
import {
  UNLIMITED,
  anAccount,
  deciderFixture,
  failOnce,
  gapsOf,
  httpError,
  linesWith,
  soon,
  timesOf,
  warmUp,
} from "./helpers/rpc-fakes.ts";
import { sharedFixture } from "./helpers/rpc-shared.ts";

/**
 * Reads an account's balance.
 *
 * @param decider - The decider.
 * @returns The balance the endpoint told: 5 lamports.
 */
async function balance(decider: RpcDecider): Promise<bigint> {
  return (await decider.rpc.getBalance(anAccount()).send()).value;
}

/**
 * Makes a handler that refuses a method's first request with a rest.
 *
 * @param seconds - The rest the endpoint asks for.
 * @param method - The method refused.
 * @returns The handler.
 */
function asksForRest(
  seconds: number,
  method = "getBalance",
): ReturnType<typeof failOnce> {
  return failOnce(httpError(429, { "Retry-After": String(seconds) }), method);
}

describe("createRpcDecider: an endpoint that asks for a long rest", () => {
  test("is left at once, whatever its rate, and the next one is asked without any wait", async () => {
    const fixture = deciderFixture();
    const { decider, fake, lines } = fixture;
    await warmUp(fixture);
    fake("a").handle = asksForRest(1_800);
    assert.equal(await soon(balance(decider)), 5n);
    assert.deepEqual(lines.slice(-3), [
      "[rpc] getBalance on a failed (attempt 1): HTTP 429, too many requests for now",
      "[rpc] FAILOVER: a asks for a rest of 30 min; now using b for 30 min",
      "[rpc] getBalance answered by b after 1 failed attempt(s), after a failed",
    ]);
    assert.deepEqual(decider.status().endpoints, [
      {
        name: "a",
        primary: true,
        state: "down",
        why: "it asks for a rest of 30 min",
      },
      { name: "b", primary: false, state: "in use", why: null },
    ]);
  });

  test("is left by every other order of the endpoints too, before it is asked again", async () => {
    const { deciderOf, fake } = sharedFixture();
    const lines: Array<string> = [];
    const [one, other] = [deciderOf(["a"]), deciderOf(["a"], lines)];
    await soon(Promise.all([balance(one), balance(other)]));
    fake("a").handle = asksForRest(1_800);
    await soon(balance(one));
    const asked = fake("a").seen.length;
    assert.equal(await soon(balance(other)), 5n);
    assert.equal(fake("a").seen.length, asked);
    assert.equal(other.status().current, "b");
    assert.equal(
      lines.at(-1),
      "[rpc] FAILOVER: a asks for a rest of 30 min; now using b for 30 min",
    );
  });

  test("is waited for where it is the only one, and asked again once the rest is over", async () => {
    const { decider, fake, drive } = deciderFixture({ names: ["a"] });
    await decider.start();
    fake("a").handle = asksForRest(150);
    assert.equal(await drive(balance(decider), 1_000), 5n);
    assert.deepEqual(gapsOf(timesOf(fake("a"), "getBalance")), [150_000]);
    assert.equal(decider.status().current, "a");
  });

  test("is waited for by a method that no other one serves", async () => {
    const fixture = deciderFixture({
      unserved: new Map([["b", ["getBalance"]]]),
    });
    const { decider, fake, drive } = fixture;
    await warmUp(fixture);
    fake("a").handle = asksForRest(150);
    assert.equal(await drive(balance(decider), 1_000), 5n);
    assert.deepEqual(
      gapsOf(timesOf(fake("a"), "getBalance")).slice(-1),
      [150_000],
    );
    assert.deepEqual(timesOf(fake("b"), "getBalance"), []);
  });

  test("while no other answers, has every request held, and the others are tried again after the hold", async () => {
    const fixture = deciderFixture();
    const { decider, fake, lines, advance } = fixture;
    await warmUp(fixture);
    fake("a").handle = asksForRest(1_800);
    fake("b").down = true;
    const read = balance(decider);
    await settleAll();
    const asked = fake("a").seen.length;
    assert.equal(linesWith(lines, "HOLDING EVERY RPC REQUEST").length, 1);
    fake("b").down = false;
    /*- The hold is 7 minutes here. The rest still lasts 23 then. */
    await advance(7 * 60_000);
    assert.equal(await soon(read), 5n);
    assert.equal(fake("a").seen.length, asked);
    assert.equal(
      linesWith(lines, "FAILOVER").at(-1),
      "[rpc] FAILOVER: a asks for a rest of 23 min; now using b for 30 min",
    );
  });
});

describe("createRpcDecider: a health check, and an endpoint's rest", () => {
  test("a short rest is waited out: it is no fault of the endpoint", async () => {
    const { deciderOf, fake, clock, drive } = sharedFixture();
    const one = deciderOf(["a"]);
    for (let n = 0; n < 3; n += 1) {
      await soon(balance(one));
    }
    fake("a").handle = asksForRest(5);
    const refusedAt = clock.now();
    const read = balance(one);
    await settleAll();
    const other = deciderOf(["a"]);
    await drive(Promise.all([read, other.begin()]));
    assert.equal(other.status().current, "a");
    assert.deepEqual(
      timesOf(fake("a"), "getGenesisHash").map((time) => time - refusedAt),
      [0, 5_000],
    );
  });

  test("a long one is not: the check fails, the endpoint is asked nothing, and the next one is used", async () => {
    const { deciderOf, fake } = sharedFixture();
    const one = deciderOf(["a"]);
    await soon(balance(one));
    fake("a").handle = asksForRest(1_800);
    await soon(balance(one));
    const asked = fake("a").seen.length;
    const lines: Array<string> = [];
    const other = deciderOf(["a"], lines);
    await soon(other.begin());
    assert.equal(fake("a").seen.length, asked);
    assert.deepEqual(lines, [
      "[rpc] a: unreachable: it asks for a rest of 30 min",
      "[rpc] b: healthy, slot 90",
      "[rpc] using b",
    ]);
  });

  test("a rest that the check itself is refused with is one for every request", async () => {
    const { deciderOf, fake } = sharedFixture();
    fake("a").handle = asksForRest(1_800, "getGenesisHash");
    const one = deciderOf(["a"]);
    await soon(one.begin());
    assert.equal(one.status().current, "b");
    await soon(deciderOf(["a"]).begin());
    assert.deepEqual(
      fake("a").seen.map(({ payload }) => payload.method),
      ["getGenesisHash"],
    );
  });
});

describe("createRpcDecider: the methods of a transaction", () => {
  test("go ahead of the others that wait for their turn at the endpoint", async () => {
    const { decider, fake, drive } = deciderFixture({
      names: ["a"],
      limits: {
        ...UNLIMITED,
        shortBurst: { windowSeconds: 1, maxRequests: 1 },
      },
    });
    await drive(decider.start());
    const before = fake("a").seen.length;
    const reads = [1, 2, 3].map(() => balance(decider));
    await settleAll();
    const blockhash = decider.rpc.getLatestBlockhash().send();
    await drive(Promise.all([...reads, blockhash]));
    const asked = fake("a").seen.slice(before);
    /*- No read has had its turn before: the last request of the start is
        less than a second old. */
    assert.deepEqual(
      asked.map(({ payload }) => payload.method),
      ["getLatestBlockhash", "getBalance", "getBalance", "getBalance"],
    );
    assert.deepEqual(
      gapsOf(asked.map(({ atMs }) => atMs)),
      [1_000, 1_000, 1_000],
    );
  });
});
