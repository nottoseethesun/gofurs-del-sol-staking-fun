/**
 * Tests for rpc deciders that ask the same endpoints, each in an order
 * of its own (`lib/rpc/rpc-decider.ts` with `records`).
 *
 * What is so of an endpoint is shared: its limits, the wait it asked
 * for, how it stands, and the highest slot seen. What a decider decides
 * is its own: the endpoint in use, the hold, and the slot its reads must
 * not go behind. Such a decider starts itself with its first request.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { RpcDecider } from "../lib/rpc/rpc-decider.ts";
import { RpcStoppedError, RpcUnavailableError } from "../lib/rpc/rpc-errors.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import { settleAll } from "./helpers/fake-clock.ts";
import {
  READ_SLOT,
  UNLIMITED,
  anAccount,
  failOnce,
  gapsOf,
  httpError,
  linesWith,
  result,
  soon,
  timesOf,
  type FakeEndpoint,
} from "./helpers/rpc-fakes.ts";
import { sharedFixture } from "./helpers/rpc-shared.ts";

/** The genesis hash of another network. */
const ELSEWHERE = dummyAddress(8);

/**
 * Reads an account's balance through a decider.
 *
 * @param decider - The decider.
 * @param signal - The caller's signal, if it has one.
 * @returns The balance the endpoint told.
 */
async function balance(
  decider: RpcDecider,
  signal?: AbortSignal,
): Promise<bigint> {
  const { value } = await decider.rpc
    .getBalance(anAccount(), { commitment: "confirmed" })
    .send(signal === undefined ? {} : { abortSignal: signal });
  return value;
}

/**
 * The methods an endpoint was asked, in order.
 *
 * @param fake - The endpoint.
 * @returns Their names.
 */
function askedOf(fake: FakeEndpoint): ReadonlyArray<string> {
  return fake.seen.map(({ payload }) => payload.method);
}

/** What a check of an endpoint's health asks. */
const CHECK = ["getGenesisHash", "getHealth", "getSlot"];

/**
 * How each endpoint stands, as a decider tells it.
 *
 * @param decider - The decider.
 * @returns Each endpoint and its state, in the decider's order.
 */
function statesOf(decider: RpcDecider): ReadonlyArray<string> {
  return decider
    .status()
    .endpoints.map(({ name, state }) => `${name}: ${state}`);
}

describe("createRpcDecider: a start with the first request", () => {
  test("checks the endpoints from the top, only until one is healthy, and uses that one", async () => {
    const { deciderOf, fake, drive } = sharedFixture({
      names: ["a", "b", "c"],
    });
    const lines: Array<string> = [];
    const decider = deciderOf(["c", "b"], lines);
    fake("c").down = true;
    assert.equal(await drive(balance(decider)), 5n);
    assert.deepEqual(askedOf(fake("b")), [...CHECK, "getBalance"]);
    assert.deepEqual(askedOf(fake("a")), []);
    assert.equal(decider.status().current, "b");
    assert.deepEqual(linesWith(lines, "using"), ["[rpc] using b"]);
  });

  test("is one for all requests that arrive together, and is not made again", async () => {
    const { deciderOf, fake } = sharedFixture();
    const decider = deciderOf(["b"]);
    await soon(Promise.all([1, 2, 3].map(() => balance(decider))));
    await soon(balance(decider));
    assert.deepEqual(askedOf(fake("b")), [
      ...CHECK,
      ...[1, 2, 3, 4].map(() => "getBalance"),
    ]);
  });

  test("is not made by a request once the decider was started another way", async () => {
    const { deciderOf, fake } = sharedFixture();
    const decider = deciderOf([]);
    await soon(decider.start());
    await soon(decider.begin());
    await soon(balance(decider));
    assert.deepEqual(askedOf(fake("a")), [...CHECK, "getBalance"]);
    assert.deepEqual(askedOf(fake("b")), CHECK);
  });

  test("that finds no endpoint healthy fails its requests, and the next request makes another", async () => {
    const { deciderOf, fake, drive } = sharedFixture();
    const decider = deciderOf(["b"]);
    fake("a").down = true;
    fake("b").down = true;
    const refused = await drive(
      Promise.allSettled([balance(decider), balance(decider)]),
    );
    for (const end of refused) {
      assert.ok(end.status === "rejected");
      assert.ok(end.reason instanceof RpcUnavailableError);
      assert.equal(
        end.reason.message,
        "None of the network's rpc endpoints answers as it should right " +
          "now. Settings, Network Connection, says what is wrong with each. " +
          "They are asked again with the next request.",
      );
    }
    assert.deepEqual(askedOf(fake("b")), ["getGenesisHash"], "one start");
    fake("b").down = false;
    assert.equal(await drive(balance(decider)), 5n);
    assert.equal(decider.status().current, "b");
  });

  test("gives a caller that gives up its own reason at once, and goes on for the others", async () => {
    const { deciderOf, fake } = sharedFixture();
    const decider = deciderOf(["b"]);
    let answer: () => void = () => undefined;
    fake("b").handle = (payload) =>
      payload.method === "getGenesisHash"
        ? new Promise((resolve) => {
            answer = () => {
              fake("b").handle = null;
              resolve(result(payload, ELSEWHERE));
            };
          })
        : undefined;
    const controller = new AbortController();
    const leaving = balance(decider, controller.signal);
    const staying = balance(decider);
    await settleAll();
    const reason = new Error("gave up");
    controller.abort(reason);
    await assert.rejects(soon(leaving), reason);
    const late = balance(decider, AbortSignal.abort(reason));
    await assert.rejects(soon(late), reason);
    answer();
    assert.equal(await soon(staying), 5n);
    assert.equal(decider.status().current, "a");
  });

  test("ends with the app's shutdown, before it or during it", async () => {
    const { deciderOf, fake } = sharedFixture();
    const during = deciderOf(["b"]);
    fake("b").handle = () => new Promise(() => {});
    const waiting = balance(during);
    await settleAll();
    during.stopWaiting();
    await assert.rejects(soon(waiting), RpcStoppedError);
    const after = deciderOf(["b"]);
    after.stopWaiting();
    await assert.rejects(soon(balance(after)), RpcStoppedError);
  });
});

describe("createRpcDecider: what several deciders share", () => {
  test("together they stay under an endpoint's limits", async () => {
    const { deciderOf, fake, drive } = sharedFixture({
      limits: {
        ...UNLIMITED,
        shortBurst: { windowSeconds: 1, maxRequests: 2 },
      },
    });
    const [one, other] = [deciderOf(["a", "b"]), deciderOf(["a"])];
    await drive(Promise.all([balance(one), balance(other), balance(one)]));
    const times = fake("a").seen.map(({ atMs }) => atMs);
    assert.equal(times.length, 2 * CHECK.length + 3);
    for (const gap of gapsOf(times)) {
      assert.ok(gap >= 500, `${gap} ms`);
    }
  });

  test("the wait an endpoint asked one for is waited out by the other", async () => {
    const { deciderOf, fake, clock, drive } = sharedFixture();
    const [one, other] = [deciderOf(["a"]), deciderOf(["a"])];
    /*- Some requests that went well: one failure is then no reason to
        leave the endpoint. */
    for (let n = 0; n < 3; n += 1) {
      await soon(Promise.all([balance(one), balance(other)]));
    }
    const before = timesOf(fake("a"), "getBalance").length;
    fake("a").handle = failOnce(httpError(429, { "retry-after": "9" }));
    const refusedAt = clock.now();
    const first = balance(one);
    await settleAll();
    await drive(Promise.all([first, balance(other)]));
    const [refused, ...later] = timesOf(fake("a"), "getBalance").slice(before);
    assert.equal(refused, refusedAt);
    assert.equal(later.length, 2);
    assert.ok(later.every((time) => time >= refusedAt + 9_000));
  });

  test("what one found wrong with an endpoint is in the status of the other", async () => {
    const { deciderOf, fake, drive } = sharedFixture();
    const one = deciderOf(["a"]);
    const other = deciderOf(["b"]);
    fake("b").down = true;
    await drive(one.start());
    assert.deepEqual(statesOf(other), ["b: down", "a: standby"]);
    fake("b").down = false;
    await drive(balance(other));
    assert.deepEqual(statesOf(one), ["a: in use", "b: standby"]);
  });

  test("an endpoint of another network, found by one, is not asked by one that is opened later", async () => {
    const { deciderOf, fake, drive } = sharedFixture();
    fake("b").handle = (payload) =>
      payload.method === "getGenesisHash"
        ? result(payload, ELSEWHERE)
        : undefined;
    await drive(deciderOf([]).start());
    const asked = fake("b").seen.length;
    const later = deciderOf(["b"]);
    await drive(balance(later));
    assert.equal(fake("b").seen.length, asked);
    assert.deepEqual(statesOf(later), ["b: other network", "a: in use"]);
  });

  test("an endpoint far behind what any of them has seen fails its check", async () => {
    const { deciderOf, fake, drive } = sharedFixture();
    fake("a").slot = 1_000n;
    fake("b").slot = 900n;
    await drive(balance(deciderOf(["a"])));
    const other = deciderOf(["b"]);
    await drive(balance(other));
    assert.equal(other.status().current, "a");
    const [first] = other.status().endpoints;
    assert.equal(first?.state, "down");
  });
});

describe("createRpcDecider: what each decider has of its own", () => {
  test("the slot its reads must not go behind: another's endpoint is often a moment ahead", async () => {
    const { deciderOf, records, fake, drive } = sharedFixture();
    fake("a").slot = 120n;
    fake("b").slot = 95n;
    const [one, other] = [deciderOf(["a"]), deciderOf(["b"])];
    await drive(one.begin());
    await drive(other.begin());
    assert.deepEqual([one.slotFloor(), other.slotFloor()], [120n, 95n]);
    await drive(balance(other));
    assert.deepEqual([one.slotFloor(), other.slotFloor()], [120n, READ_SLOT]);
    assert.equal(records.slotSeen(), 120n);
  });

  test("the endpoint in use: one's failover leaves the other where it is", async () => {
    const { deciderOf, fake, drive } = sharedFixture();
    const [one, other] = [deciderOf(["a"]), deciderOf(["b"])];
    await drive(Promise.all([one.begin(), other.begin()]));
    fake("a").down = true;
    await drive(balance(one));
    assert.equal(one.status().current, "b");
    fake("a").down = false;
    fake("b").down = true;
    await drive(balance(other));
    assert.equal(other.status().current, "a");
    assert.equal(one.status().current, "b");
  });

  test("the endpoint in use: another that finds it on another network later does not set it aside", async () => {
    const { deciderOf, fake, drive } = sharedFixture();
    const one = deciderOf(["b"]);
    await drive(one.begin());
    fake("b").handle = (payload) =>
      payload.method === "getGenesisHash"
        ? result(payload, ELSEWHERE)
        : undefined;
    const other = deciderOf(["b"]);
    await drive(balance(other));
    assert.deepEqual(statesOf(other), ["b: other network", "a: in use"]);
    assert.deepEqual(statesOf(one), ["b: in use", "a: standby"]);
    const asked = timesOf(fake("b"), "getBalance").length;
    assert.equal(await soon(balance(one)), 5n);
    assert.equal(timesOf(fake("b"), "getBalance").length, asked + 1);
  });

  test("the hold: one that holds its requests keeps none of the other's waiting", async () => {
    const { deciderOf, fake, advance } = sharedFixture();
    const [one, other] = [deciderOf(["a"]), deciderOf(["b"])];
    await soon(Promise.all([one.begin(), other.begin()]));
    fake("a").down = true;
    fake("b").down = true;
    const held = balance(one);
    for (let step = 0; step < 40; step += 1) {
      await advance(250);
    }
    assert.ok(one.status().holdRemainingMs > 0);
    assert.equal(other.status().holdRemainingMs, 0);
    fake("a").down = false;
    fake("b").down = false;
    assert.equal(await soon(balance(other)), 5n);
    one.stopWaiting();
    held.catch(() => undefined);
    await settleAll();
  });
});
