/**
 * Tests for the waits the rpc decider (`lib/rpc/rpc-decider.ts`) puts
 * between requests. A rate limit is waited out, for every caller of the
 * endpoint, those in the queue already too. The wait grows with each
 * refusal in a row, up to a cap, and an answer to a request sent after
 * it ends it. Requests to an endpoint are spaced by the limits it
 * publishes, heavy methods by a cap of their own.
 *
 * Fake endpoints answer each JSON-RPC payload, and record when each
 * request reached them. A fake clock moves time.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { Base64EncodedWireTransaction } from "@solana/kit";
import type { RateLimits } from "../lib/config/rpc-settings.ts";
import { settleAll } from "./helpers/fake-clock.ts";
import {
  FIRST_SLOT,
  anAccount,
  answerOnce,
  deciderFixture,
  failOnce,
  gapsOf,
  healthy,
  httpError,
  rpcError,
  soon,
  timesOf,
  type DeciderFixture,
  type Payload,
} from "./helpers/rpc-fakes.ts";

/** An account to read. */
const ACCOUNT = anAccount();

/** A transaction's bytes, as base64; the fakes never decode them. */
const WIRE = "AQID" as Base64EncodedWireTransaction;

/**
 * Limits of twenty requests in two seconds, so one each 100 ms. Heavy
 * methods are two in three seconds, so one each 1,500 ms.
 */
const LIMITS: RateLimits = {
  shortBurst: { windowSeconds: 2, maxRequests: 20 },
  sustained: null,
  heavyMethods: { windowSeconds: 3, maxRequests: 2 },
  concurrentConnections: null,
};

/**
 * Makes a handler that refuses a method's first requests as rate
 * limited, then lets the endpoint answer as a healthy one.
 *
 * @param refusals - How many requests are refused.
 * @param headers - The headers of each refusal.
 * @returns The handler.
 */
function limiting(
  refusals: number,
  headers: Record<string, string> = {},
): (payload: Payload) => unknown {
  let refused = 0;
  return (payload) => {
    if (payload.method === "getBalance" && refused < refusals) {
      refused += 1;
      throw httpError(429, headers);
    }
    return undefined;
  };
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

describe("createRpcDecider: a rate limit", () => {
  test("waits out Retry-After, then asks the same endpoint", async () => {
    const fixture = deciderFixture();
    const { decider, fake, lines, drive } = fixture;
    await warmUp(fixture);
    fake("a").handle = failOnce(httpError(429, { "Retry-After": "5" }));
    const { value } = await drive(decider.rpc.getBalance(ACCOUNT).send());
    assert.equal(value, 5n);
    assert.deepEqual(
      gapsOf(timesOf(fake("a"), "getBalance").slice(-2)),
      [5_000],
    );
    assert.equal(timesOf(fake("b"), "getBalance").length, 0);
    assert.equal(decider.status().current, "a");
    assert.deepEqual(lines.slice(-2), [
      "[rpc] getBalance on a failed (attempt 1): HTTP 429, too many requests for now",
      "[rpc] getBalance answered by a after 1 failed attempt(s); a recovered",
    ]);
  });

  test("is waited out by every caller of the endpoint", async () => {
    const fixture = deciderFixture();
    const { decider, fake, advance, drive } = fixture;
    await warmUp(fixture);
    fake("a").handle = failOnce(httpError(429, { "Retry-After": "5" }));
    const first = decider.rpc.getBalance(ACCOUNT).send();
    await settleAll();
    await advance(1_000);
    const second = decider.rpc.getBalance(ACCOUNT).send();
    const answers = await drive(Promise.all([first, second]));
    assert.deepEqual(
      answers.map(({ value }) => value),
      [5n, 5n],
    );
    /*- The second caller came a second into the wait, and still went
        only once the five seconds were over. */
    assert.deepEqual(
      gapsOf(timesOf(fake("a"), "getBalance").slice(-3)),
      [5_000, 0],
    );
  });

  test("is waited out by the requests that stand in the queue already", async () => {
    const { decider, fake, drive } = deciderFixture({
      names: ["a"],
      limits: LIMITS,
    });
    await drive(decider.start(), 50);
    fake("a").handle = failOnce(httpError(429, { "Retry-After": "5" }));
    await drive(
      Promise.all([1, 2, 3].map(() => decider.rpc.getBalance(ACCOUNT).send())),
      50,
    );
    /*- The other two had their turns 100 and 200 ms after the refusal. */
    assert.deepEqual(
      gapsOf(timesOf(fake("a"), "getBalance")),
      [5_000, 100, 100],
    );
  });

  test("is not ended by the answer to a request sent before it", async () => {
    const { decider, fake, advance, drive } = deciderFixture({ names: ["a"] });
    await decider.start();
    let answer = (): void => {};
    let asked = 0;
    fake("a").handle = (payload) => {
      asked += payload.method === "getBalance" ? 1 : 0;
      if (asked === 1) {
        return new Promise((resolve) => {
          answer = () => resolve(healthy(payload, FIRST_SLOT));
        });
      }
      if (asked === 2) {
        throw httpError(429, { "Retry-After": "5" });
      }
      return undefined;
    };
    const read = () => decider.rpc.getBalance(ACCOUNT).send();
    const before = read();
    await settleAll();
    const refused = read();
    await settleAll();
    answer();
    await advance(1_000);
    await before;
    await drive(Promise.all([refused, read()]));
    assert.deepEqual(gapsOf(timesOf(fake("a"), "getBalance")), [0, 5_000, 0]);
  });

  test("of requests sent together counts once: the wait does not double with each of them", async () => {
    const { decider, fake, drive } = deciderFixture({ names: ["a"] });
    await decider.start();
    fake("a").handle = limiting(3);
    await drive(
      Promise.all([1, 2, 3].map(() => decider.rpc.getBalance(ACCOUNT).send())),
    );
    assert.deepEqual(
      gapsOf(timesOf(fake("a"), "getBalance")),
      [0, 0, 4_000, 0, 0],
    );
  });

  test("once waited out, the request goes to the endpoint in use by then", async () => {
    const fixture = deciderFixture();
    const { decider, fake, advance, drive } = fixture;
    await warmUp(fixture);
    const hangUps: Array<() => void> = [];
    let asked = 0;
    fake("a").handle = (payload) => {
      if (payload.method !== "getBalance") {
        return undefined;
      }
      asked += 1;
      if (asked === 3) {
        throw httpError(429, { "Retry-After": "20" });
      }
      return new Promise((_, reject) => {
        hangUps.push(() => reject(httpError(503)));
      });
    };
    const read = () => decider.rpc.getBalance(ACCOUNT).send();
    const reads = [read(), read()];
    await settleAll();
    /*- One failure in four requests: `a` stays in use, and waits. */
    reads.push(read());
    await settleAll();
    assert.equal(decider.status().current, "a");
    for (const hangUp of hangUps) {
      hangUp();
    }
    await advance(1_000);
    assert.equal(decider.status().current, "b");
    await drive(Promise.all(reads));
    assert.equal(asked, 3);
    assert.equal(timesOf(fake("b"), "getBalance").length, 3);
  });

  test("a refusal that names no wait uses the configured one", async () => {
    const fixture = deciderFixture();
    const { decider, fake, drive } = fixture;
    await warmUp(fixture);
    fake("a").handle = failOnce(httpError(429));
    await drive(decider.rpc.getBalance(ACCOUNT).send());
    assert.deepEqual(
      gapsOf(timesOf(fake("a"), "getBalance").slice(-2)),
      [4_000],
    );
  });

  test("a gateway's rate-limit answer is waited out like a 429", async () => {
    const fixture = deciderFixture();
    const { decider, fake, lines, drive } = fixture;
    await warmUp(fixture);
    fake("a").handle = answerOnce((payload) =>
      rpcError(payload, -32429, "Too many requests"),
    );
    const { value } = await drive(decider.rpc.getBalance(ACCOUNT).send());
    assert.equal(value, 5n);
    assert.deepEqual(
      gapsOf(timesOf(fake("a"), "getBalance").slice(-2)),
      [4_000],
    );
    assert.equal(
      lines.at(-2),
      "[rpc] getBalance on a failed (attempt 1): JSON-RPC -32429: rate limited",
    );
  });

  test("the wait doubles with each refusal in a row, up to the configured cap", async () => {
    const { decider, fake, drive } = deciderFixture({ names: ["a"] });
    await decider.start();
    fake("a").handle = limiting(5);
    const { value } = await drive(
      decider.rpc.getBalance(ACCOUNT).send(),
      1_000,
    );
    assert.equal(value, 5n);
    /*- From the configured 4 s: 4, 8 and 16 s, then the cap of 30 s. */
    assert.deepEqual(
      gapsOf(timesOf(fake("a"), "getBalance")),
      [4_000, 8_000, 16_000, 30_000, 30_000],
    );
  });

  test("a Retry-After longer than the cap is waited out in full", async () => {
    const { decider, fake, drive } = deciderFixture({ names: ["a"] });
    await decider.start();
    fake("a").handle = limiting(1, { "Retry-After": "45" });
    await drive(decider.rpc.getBalance(ACCOUNT).send(), 1_000);
    assert.deepEqual(gapsOf(timesOf(fake("a"), "getBalance")), [45_000]);
  });

  test("an answer ends the run of refusals: the next one waits the first wait again", async () => {
    const { decider, fake, drive } = deciderFixture({ names: ["a"] });
    await decider.start();
    fake("a").handle = limiting(1);
    await drive(decider.rpc.getBalance(ACCOUNT).send());
    fake("a").handle = limiting(1);
    await drive(decider.rpc.getBalance(ACCOUNT).send());
    const [first, , second] = gapsOf(timesOf(fake("a"), "getBalance"));
    assert.deepEqual([first, second], [4_000, 4_000]);
  });

  test("a rate-limited endpoint is left at the rate, and the next is asked without the wait", async () => {
    const { decider, fake, lines } = deciderFixture();
    await decider.start();
    fake("a").handle = failOnce(httpError(429, { "Retry-After": "5" }));
    const { value } = await soon(decider.rpc.getBalance(ACCOUNT).send());
    assert.equal(value, 5n);
    assert.deepEqual(lines.slice(3), [
      "[rpc] getBalance on a failed (attempt 1): HTTP 429, too many requests for now",
      "[rpc] FAILOVER: a failed 1 of 1 requests (100%) in 3 min; now using b for 30 min",
      "[rpc] getBalance answered by b after 1 failed attempt(s), after a failed",
    ]);
  });
});

describe("createRpcDecider: pacing by an endpoint's limits", () => {
  test("requests to an endpoint are spaced by its published limits", async () => {
    const { decider, fake, drive } = deciderFixture({ limits: LIMITS });
    await drive(decider.start(), 50);
    await drive(
      Promise.all([1, 2, 3].map(() => decider.rpc.getBalance(ACCOUNT).send())),
      50,
    );
    assert.deepEqual(gapsOf(timesOf(fake("a"), "getBalance")), [100, 100]);
  });

  test("the configured margin keeps requests that far under the limits", async () => {
    /*- Half the published rate: one request each 200 ms. */
    const { decider, fake, drive } = deciderFixture({
      limits: LIMITS,
      requests: { pacingMarginPercent: 50 },
    });
    await drive(decider.start(), 50);
    await drive(
      Promise.all([1, 2].map(() => decider.rpc.getBalance(ACCOUNT).send())),
      50,
    );
    assert.deepEqual(gapsOf(timesOf(fake("a"), "getBalance")), [200]);
  });

  test("a heavy method is spaced by the heavy cap, and others are not", async () => {
    const { decider, fake, drive } = deciderFixture({ limits: LIMITS });
    await drive(decider.start(), 50);
    await drive(
      Promise.all(
        [1, 2].map(() =>
          decider.rpc.sendTransaction(WIRE, { encoding: "base64" }).send(),
        ),
      ),
      50,
    );
    assert.deepEqual(gapsOf(timesOf(fake("a"), "sendTransaction")), [1_500]);
    await drive(
      Promise.all([1, 2].map(() => decider.rpc.getBalance(ACCOUNT).send())),
      50,
    );
    assert.deepEqual(gapsOf(timesOf(fake("a"), "getBalance")), [100]);
  });

  test("never more requests are in flight than the endpoint's connection cap", async () => {
    const { decider, fake } = deciderFixture({
      limits: {
        shortBurst: { windowSeconds: 1, maxRequests: Number.POSITIVE_INFINITY },
        sustained: null,
        heavyMethods: null,
        concurrentConnections: 2,
      },
    });
    await decider.start();
    const answer: Array<() => void> = [];
    fake("a").handle = (payload) =>
      payload.method === "getBalance"
        ? new Promise((resolve) => {
            answer.push(() => resolve(healthy(payload, FIRST_SLOT)));
          })
        : undefined;
    const pending = [1, 2, 3].map(() => decider.rpc.getBalance(ACCOUNT).send());
    await settleAll();
    assert.equal(answer.length, 2);
    answer[0]?.();
    await settleAll();
    assert.equal(answer.length, 3);
    answer[1]?.();
    answer[2]?.();
    const answers = await soon(Promise.all(pending));
    assert.deepEqual(
      answers.map(({ value }) => value),
      [5n, 5n, 5n],
    );
  });
});
