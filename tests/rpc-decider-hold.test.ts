/**
 * Tests for the times the rpc decider (`lib/rpc/rpc-decider.ts`) stops
 * asking. Every request is held only once no endpoint passes its check
 * (`spec/rpc-failover.pml`), and the list starts over when the hold is
 * done. After a failover's sticky window, a request starts the first
 * endpoint's check. A caller that gives up gets its own reason back, at
 * once. A shutdown ends every hold and every retry.
 *
 * Fake endpoints answer each JSON-RPC payload, on a fake clock.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { RpcStoppedError } from "../lib/rpc/rpc-errors.ts";
import { settleAll } from "./helpers/fake-clock.ts";
import {
  anAccount,
  answerOnce,
  assertNoKeys,
  deciderFixture,
  failOnce,
  httpError,
  linesWith,
  soon,
  timesOf,
  type DeciderFixture,
  type Payload,
} from "./helpers/rpc-fakes.ts";

/** An account to read. */
const ACCOUNT = anAccount();

/** The fixture's hold, in milliseconds. */
const HOLD_MS = 7 * 60_000;

/** The fixture's sticky window, in milliseconds. */
const STICKY_MS = 30 * 60_000;

/**
 * Fails every balance request of an endpoint, and answers its health
 * checks as a healthy one.
 *
 * @param payload - The request.
 * @returns Nothing, for the healthy answer.
 */
function noBalances(payload: Payload): unknown {
  if (payload.method === "getBalance") {
    throw httpError(503);
  }
  return undefined;
}

/**
 * Starts a decider, and reads three balances. So one failure after
 * them is under the rate, and selection stays where it is.
 *
 * @param fixture - The decider's fixture.
 */
async function warmUp(fixture: DeciderFixture): Promise<void> {
  await fixture.decider.start();
  for (let n = 0; n < 3; n += 1) {
    await fixture.decider.rpc.getBalance(ACCOUNT).send();
  }
}

/**
 * Starts a request a test will settle later.
 *
 * @param fixture - The decider's fixture.
 * @param signal - The caller's signal, if it has one.
 * @returns The request, whose rejection is the test's to read.
 */
function ask(
  fixture: DeciderFixture,
  signal?: AbortSignal,
): Promise<{ readonly value: bigint }> {
  const pending = fixture.decider.rpc
    .getBalance(ACCOUNT)
    .send(signal === undefined ? undefined : { abortSignal: signal });
  pending.catch(() => undefined);
  return pending;
}

describe("createRpcDecider: the hold", () => {
  test("holds every request once no endpoint passes its check, and resumes when it is over", async () => {
    const fixture = deciderFixture();
    const { decider, fake, lines, advance } = fixture;
    await decider.start();
    fake("a").down = true;
    fake("b").down = true;
    const first = ask(fixture);
    await settleAll();
    assert.equal(decider.status().holdRemainingMs, HOLD_MS);
    assert.deepEqual(lines.slice(3), [
      "[rpc] getBalance on a failed (attempt 1): fetch failed: connect ECONNREFUSED a",
      "[rpc] b cannot take over: unreachable: fetch failed: connect ECONNREFUSED b",
      "[rpc] ALL 2 RPC ENDPOINT(S) FAILED; LAST WAS a. HOLDING EVERY RPC " +
        "REQUEST FOR 7 MIN, UNTIL 2026-10-07T12:07:00.000Z, THEN STARTING " +
        "OVER FROM a.",
    ]);
    assert.deepEqual(decider.status().endpoints, [
      {
        name: "a",
        primary: true,
        state: "in use",
        why: "fetch failed: connect ECONNREFUSED a",
      },
      {
        name: "b",
        primary: false,
        state: "down",
        why: "fetch failed: connect ECONNREFUSED b",
      },
    ]);
    fake("a").down = false;
    const asked = [fake("a").seen.length, fake("b").seen.length];
    const second = ask(fixture);
    await advance(HOLD_MS - 1);
    assert.deepEqual([fake("a").seen.length, fake("b").seen.length], asked);
    assert.equal(decider.status().holdRemainingMs, 1);
    await advance(1);
    const answers = await soon(Promise.all([first, second]));
    assert.deepEqual(
      answers.map(({ value }) => value),
      [5n, 5n],
    );
    assert.deepEqual(lines.slice(-2), [
      "[rpc] the hold is over: requests resume",
      "[rpc] getBalance answered by a after 1 failed attempt(s); a recovered",
    ]);
    assert.equal(decider.status().holdRemainingMs, 0);
    assert.equal(decider.status().endpoints[0]?.why, null);
    assertNoKeys(lines);
  });

  test("a request that fails while the others are held moves nothing: the list starts over", async () => {
    const fixture = deciderFixture();
    const { decider, fake, lines, advance } = fixture;
    await decider.start();
    let hangUp = (): void => {};
    const slow = new Promise<never>((_, reject) => {
      hangUp = () => reject(httpError(503));
    });
    fake("a").handle = answerOnce(() => slow);
    const early = ask(fixture);
    await settleAll();
    fake("a").down = true;
    fake("b").down = true;
    const later = ask(fixture);
    await settleAll();
    assert.equal(decider.status().holdRemainingMs, HOLD_MS);
    hangUp();
    await settleAll();
    fake("a").down = false;
    fake("b").down = false;
    await advance(HOLD_MS);
    const answers = await soon(Promise.all([early, later]));
    assert.deepEqual(
      answers.map(({ value }) => value),
      [5n, 5n],
    );
    assert.equal(decider.status().current, "a");
    assert.deepEqual(timesOf(fake("b"), "getBalance"), []);
    assert.deepEqual(linesWith(lines, "FAILOVER"), []);
  });

  test("holds nothing while the failing endpoint still passes its check", async () => {
    const fixture = deciderFixture();
    const { decider, fake, lines, drive } = fixture;
    await decider.start();
    fake("b").down = true;
    fake("a").handle = noBalances;
    const pending = ask(fixture);
    await settleAll();
    assert.equal(decider.status().holdRemainingMs, 0);
    assert.deepEqual(lines.slice(3), [
      "[rpc] getBalance on a failed (attempt 1): HTTP 503",
      "[rpc] b cannot take over: unreachable: fetch failed: connect ECONNREFUSED b",
      "[rpc] no other endpoint is healthy; staying on a, which passes its health check",
    ]);
    fake("a").handle = null;
    const { value } = await drive(pending);
    assert.equal(value, 5n);
    assert.deepEqual(linesWith(lines, "HOLDING"), []);
  });

  test("holds nothing while another endpoint passes its check", async () => {
    const fixture = deciderFixture({ names: ["a", "b", "c"] });
    const { decider, fake, lines } = fixture;
    await decider.start();
    fake("a").down = true;
    fake("b").down = true;
    const { value } = await soon(ask(fixture));
    assert.equal(value, 5n);
    assert.equal(decider.status().current, "c");
    assert.equal(decider.status().holdRemainingMs, 0);
    assert.deepEqual(linesWith(lines, "HOLDING"), []);
  });

  test("once the hold is over, the next request starts over from the first endpoint", async () => {
    const fixture = deciderFixture();
    const { decider, fake, lines, advance } = fixture;
    await decider.start();
    fake("a").down = true;
    await soon(ask(fixture));
    assert.equal(decider.status().current, "b");
    fake("b").down = true;
    const held = ask(fixture);
    await settleAll();
    assert.equal(
      lines.at(-1),
      "[rpc] ALL 2 RPC ENDPOINT(S) FAILED; LAST WAS b. HOLDING EVERY RPC " +
        "REQUEST FOR 7 MIN, UNTIL 2026-10-07T12:07:00.000Z, THEN STARTING " +
        "OVER FROM a.",
    );
    fake("a").down = false;
    fake("b").down = false;
    await advance(HOLD_MS);
    assert.equal((await soon(held)).value, 5n);
    const before = timesOf(fake("a"), "getBalance").length;
    await soon(ask(fixture));
    assert.equal(timesOf(fake("a"), "getBalance").length, before + 1);
    assert.equal(decider.status().current, "a");
    assert.deepEqual(linesWith(lines, "the hold is over"), [
      "[rpc] the hold is over: requests resume",
      "[rpc] the hold is over: starting over from a",
    ]);
  });
});

describe("createRpcDecider: the return to the first endpoint", () => {
  test("after the sticky window, a request starts the first endpoint's check, and the next goes back to it", async () => {
    const fixture = deciderFixture();
    const { decider, fake, lines, advance } = fixture;
    await decider.start();
    fake("a").down = true;
    await soon(ask(fixture));
    fake("a").down = false;
    await advance(STICKY_MS - 1);
    await soon(ask(fixture));
    assert.equal(timesOf(fake("a"), "getGenesisHash").length, 1);
    await advance(1);
    const answeredByB = timesOf(fake("b"), "getBalance").length;
    /*- This request is answered where traffic is; the check it starts
        runs beside it. */
    await soon(ask(fixture));
    assert.equal(timesOf(fake("b"), "getBalance").length, answeredByB + 1);
    assert.equal(timesOf(fake("a"), "getGenesisHash").length, 2);
    assert.equal(lines.at(-1), "[rpc] back to a, from b");
    const answeredByA = timesOf(fake("a"), "getBalance").length;
    await soon(ask(fixture));
    assert.equal(timesOf(fake("a"), "getBalance").length, answeredByA + 1);
    assert.equal(decider.status().current, "a");
  });
});

describe("createRpcDecider: a caller that gives up", () => {
  test("during a retry's wait, it gets its own reason back at once", async () => {
    const fixture = deciderFixture();
    const { fake } = fixture;
    await warmUp(fixture);
    fake("a").handle = noBalances;
    const caller = new AbortController();
    const pending = ask(fixture, caller.signal);
    await settleAll();
    const reason = new Error("the caller gave up");
    caller.abort(reason);
    await assert.rejects(soon(pending), (error: unknown) => error === reason);
    assert.equal(timesOf(fake("a"), "getBalance").length, 4);
  });

  test("while a rate limit is waited out, it gets its own reason back at once", async () => {
    const fixture = deciderFixture();
    const { fake } = fixture;
    await warmUp(fixture);
    fake("a").handle = failOnce(httpError(429, { "Retry-After": "5" }));
    const caller = new AbortController();
    const pending = ask(fixture, caller.signal);
    await settleAll();
    const reason = new Error("the caller gave up");
    caller.abort(reason);
    await assert.rejects(soon(pending), (error: unknown) => error === reason);
    assert.equal(timesOf(fake("a"), "getBalance").length, 4);
  });

  test("while held, it leaves the queue, and is never sent", async () => {
    const fixture = deciderFixture();
    const { decider, fake, advance } = fixture;
    await decider.start();
    fake("a").down = true;
    fake("b").down = true;
    void ask(fixture);
    await settleAll();
    assert.equal(decider.status().holdRemainingMs, HOLD_MS);
    const caller = new AbortController();
    const waiting = ask(fixture, caller.signal);
    await settleAll();
    const reason = new Error("the caller gave up");
    caller.abort(reason);
    await assert.rejects(soon(waiting), (error: unknown) => error === reason);
    /*- When the hold ends, only the first request is asked again. */
    await advance(HOLD_MS);
    assert.equal(timesOf(fake("a"), "getBalance").length, 2);
    decider.stopWaiting();
  });

  test("before asking, it is refused unsent", async () => {
    const fixture = deciderFixture();
    const { decider, fake } = fixture;
    await decider.start();
    const reason = new Error("gave up before asking");
    await assert.rejects(
      soon(ask(fixture, AbortSignal.abort(reason))),
      (error: unknown) => error === reason,
    );
    assert.equal(timesOf(fake("a"), "getBalance").length, 0);
  });

  test("during an attempt, its abort comes back, and the endpoint is not blamed", async () => {
    const fixture = deciderFixture();
    const { decider, fake, lines, drive } = fixture;
    await warmUp(fixture);
    let fail = (reason: unknown): void => {
      assert.fail(`no attempt is in flight to fail with ${String(reason)}`);
    };
    fake("a").handle = answerOnce(
      () =>
        new Promise((_resolve, reject) => {
          fail = reject;
        }),
    );
    const caller = new AbortController();
    const pending = ask(fixture, caller.signal);
    await settleAll();
    const reason = new Error("the caller gave up");
    caller.abort(reason);
    /*- The transport ends its request with the caller's reason. */
    fail(reason);
    await assert.rejects(soon(pending), (error: unknown) => error === reason);
    assert.deepEqual(linesWith(lines, "failed (attempt"), []);
    /*- Had the abort counted as a failure, this fault would make two
        failures in five requests, and selection would move. */
    fake("a").handle = failOnce(httpError(503));
    await drive(ask(fixture));
    assert.equal(decider.status().current, "a");
  });
});

describe("createRpcDecider: a shutdown", () => {
  test("stopWaiting ends the start, with the health check under way, and logs no failure of the endpoint", async () => {
    const { decider, fake, lines } = deciderFixture();
    fake("a").handle = () => new Promise(() => undefined);
    const heard = assert.rejects(decider.start(), RpcStoppedError);
    await settleAll();
    assert.equal(fake("a").seen.length, 1);
    decider.stopWaiting();
    await soon(heard);
    assert.deepEqual(fake("b").seen, []);
    assert.deepEqual(lines, [
      "[rpc] stopped waiting: no more holds or retries",
    ]);
  });

  test("stopWaiting releases a request held because every endpoint failed", async () => {
    const fixture = deciderFixture();
    const { decider, fake, lines, advance } = fixture;
    await decider.start();
    fake("a").down = true;
    fake("b").down = true;
    const pending = ask(fixture);
    await settleAll();
    await advance(250);
    assert.equal(decider.status().holdRemainingMs, HOLD_MS - 250);
    decider.stopWaiting();
    await assert.rejects(soon(pending), (error: unknown) => {
      assert.ok(error instanceof RpcStoppedError);
      assert.equal(error.status, 503);
      assert.equal(
        error.message,
        "rpc requests have stopped: the app is shutting down.",
      );
      assert.ok(error.cause instanceof TypeError);
      assert.equal(error.cause.message, "fetch failed");
      return true;
    });
    assert.equal(decider.status().holdRemainingMs, 0);
    assert.equal(
      lines.filter(
        (line) => line === "[rpc] stopped waiting: no more holds or retries",
      ).length,
      1,
    );
    assertNoKeys(lines);
  });

  test("stopWaiting ends a retry's wait at once", async () => {
    const fixture = deciderFixture();
    const { decider, fake } = fixture;
    await warmUp(fixture);
    fake("a").handle = noBalances;
    const pending = ask(fixture);
    await settleAll();
    decider.stopWaiting();
    await assert.rejects(soon(pending), RpcStoppedError);
    assert.equal(timesOf(fake("a"), "getBalance").length, 4);
  });

  test("after stopWaiting, a request that fails is not asked again, and one answered still is", async () => {
    const fixture = deciderFixture();
    const { decider, fake, lines } = fixture;
    await decider.start();
    decider.stopWaiting();
    assert.equal((await soon(ask(fixture))).value, 5n);
    fake("a").down = true;
    fake("b").down = true;
    await assert.rejects(soon(ask(fixture)), (error: unknown) => {
      assert.ok(error instanceof RpcStoppedError);
      assert.ok(error.cause instanceof TypeError);
      return true;
    });
    assert.equal(timesOf(fake("a"), "getBalance").length, 2);
    assert.equal(timesOf(fake("b"), "getBalance").length, 0);
    /*- Nothing moves and nothing holds once the app is shutting down. */
    assert.equal(decider.status().current, "a");
    assert.equal(decider.status().holdRemainingMs, 0);
    assert.deepEqual(linesWith(lines, "FAILOVER"), []);
    assert.deepEqual(linesWith(lines, "HOLDING"), []);
  });

  test("after stopWaiting, no rate limit is waited out", async () => {
    const fixture = deciderFixture({ names: ["a"] });
    const { decider, fake } = fixture;
    await decider.start();
    fake("a").handle = failOnce(httpError(429, { "Retry-After": "5" }));
    const waiting = ask(fixture);
    await settleAll();
    decider.stopWaiting();
    await assert.rejects(soon(waiting), RpcStoppedError);
    await assert.rejects(soon(ask(fixture)), RpcStoppedError);
    assert.equal(timesOf(fake("a"), "getBalance").length, 1);
  });
});
