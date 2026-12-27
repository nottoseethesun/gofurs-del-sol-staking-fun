/**
 * Tests of the follower of a signed transaction
 * (`lib/chain/follow.ts`) when things go wrong around it, and after
 * the transaction has landed: a network that cannot be reached settles
 * nothing, a shutdown ends the follower without an outcome, a landed
 * transaction is watched until its block is final, and the follower
 * never rejects. The check before sending and the chain's three
 * answers are tested in `chain-follow.test.ts`, and calls that go
 * unanswered in `chain-follow-answers.test.ts`.
 *
 * The chain is one held in memory, and the clock one each test moves.
 * The bench reads the transaction's status every 100 milliseconds,
 * sends again every 300, calls a transaction expired after 3 reads
 * that find no trace of it, and watches a landed one for a second.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { ChainClient } from "../lib/chain/chain-client.ts";
import { NOT_CHECKED, follow, type Progress } from "../lib/chain/follow.ts";
import {
  followBench,
  followed,
  type FollowBench,
} from "./helpers/chain-follow-bench.ts";
import { soon } from "./helpers/rpc-fakes.ts";

/** The transaction every test follows: its last block is 1,050. */
const TX = followed();

/**
 * Makes one method of the chain fail while a test says so.
 *
 * @param bench - The bench.
 * @param method - The method that fails.
 * @param message - What its error says.
 * @returns Ends the failing.
 */
function failing(
  bench: FollowBench,
  method: keyof ChainClient,
  message: string,
): () => void {
  bench.chain.state.failure = (asked) =>
    asked === method ? new Error(message) : null;
  return () => {
    bench.chain.state.failure = null;
  };
}

/**
 * Marks the transaction as in a confirmed block.
 *
 * @param bench - The bench.
 * @param confirmationStatus - How settled the block is.
 */
function land(
  bench: FollowBench,
  confirmationStatus: "confirmed" | "finalized" = "confirmed",
): void {
  bench.chain.statuses.set(TX.signed.signature, {
    slot: 990n,
    err: null,
    confirmationStatus,
  });
}

/**
 * The news that says whether the network can be reached.
 *
 * @param news - Every piece of news.
 * @returns Each such step, in order.
 */
function reach(news: ReadonlyArray<Progress>): Array<string> {
  return news
    .map(({ step }) => step)
    .filter((step) => step === "reachable" || step === "unreachable");
}

describe("follow: a network that cannot be reached", () => {
  test("a status read that fails leaves the outcome unknown, never failed", async () => {
    const bench = followBench();
    void follow(TX, bench.deps);
    await bench.advance(0);
    const recover = failing(bench, "status", "every endpoint is down");
    await bench.advance(500);
    assert.deepEqual(bench.outcomes, []);
    assert.deepEqual(
      bench.lines,
      Array.from(
        { length: 5 },
        () =>
          `[tx] a status read failed, signature= ${TX.signed.signature}: every endpoint is down`,
      ),
    );
    assert.deepEqual(reach(bench.news), [
      "unreachable",
      "unreachable",
      "unreachable",
      "unreachable",
      "unreachable",
    ]);
    recover();
    land(bench);
    await bench.advance(100);
    assert.equal(reach(bench.news).at(-1), "reachable");
    assert.deepEqual(bench.outcomes, [{ state: "landed", finalized: false }]);
    bench.stop.abort();
  });

  test("a failed read does not count toward calling it expired", async () => {
    const bench = followBench();
    bench.chain.state.blockHeight = 1_051n;
    const done = follow(TX, bench.deps);
    await bench.advance(0);
    const recover = failing(bench, "status", "every endpoint is down");
    await bench.advance(1_000);
    assert.deepEqual(bench.outcomes, []);
    recover();
    await bench.advance(200);
    assert.deepEqual(bench.outcomes, []);
    await bench.advance(100);
    await soon(done);
    assert.deepEqual(bench.outcomes, [{ state: "expired", sent: true }]);
  });

  test("a final block that cannot be read leaves the outcome unknown too", async () => {
    const bench = followBench();
    bench.chain.state.blockHeight = 1_051n;
    void follow(TX, bench.deps);
    await bench.advance(0);
    failing(bench, "tip", "the tip is away");
    await bench.advance(1_000);
    assert.deepEqual(bench.outcomes, []);
    assert.equal(bench.lines.length, 10);
    assert.equal(
      bench.lines[0],
      `[tx] a status read failed, signature= ${TX.signed.signature}: the tip is away`,
    );
    assert.deepEqual(new Set(reach(bench.news)), new Set(["unreachable"]));
    bench.stop.abort();
  });

  test("a send that fails is logged, told, and made again at the next resend", async () => {
    const bench = followBench();
    const recover = failing(bench, "send", "every endpoint is down");
    void follow(TX, bench.deps);
    await bench.advance(299);
    assert.deepEqual(bench.chain.sent, []);
    assert.deepEqual(bench.lines, [
      `[tx] a send failed, and is tried again, signature= ${TX.signed.signature}: every endpoint is down`,
    ]);
    assert.deepEqual(reach(bench.news), [
      "unreachable",
      "reachable",
      "reachable",
    ]);
    recover();
    await bench.advance(1);
    assert.deepEqual(bench.chain.sent, [TX.signed.wire]);
    /*- Only a send the network took is counted. */
    assert.deepEqual(bench.news.at(-1), { step: "sent", sends: 1 });
    assert.deepEqual(bench.outcomes, []);
    bench.stop.abort();
  });

  test("a transaction lands though no send of the app's own got through", async () => {
    const bench = followBench();
    failing(bench, "send", "every endpoint is down");
    land(bench, "finalized");
    const done = follow(TX, bench.deps);
    await bench.advance(100);
    await soon(done);
    /*- The wallet may have sent it too. Only the chain says what
        became of it. */
    assert.deepEqual(bench.outcomes, [{ state: "landed", finalized: true }]);
    assert.deepEqual(bench.chain.sent, []);
  });
});

describe("follow: the watch for a final block", () => {
  test("reports the block final once, and ends", async () => {
    const bench = followBench();
    land(bench);
    const done = follow(TX, bench.deps);
    await bench.advance(400);
    assert.deepEqual(bench.finalAt, []);
    land(bench, "finalized");
    await bench.advance(100);
    await soon(done);
    assert.deepEqual(bench.finalAt, [500]);
    assert.deepEqual(bench.outcomes, [{ state: "landed", finalized: false }]);
    const reads = bench.chain.asked.length;
    await bench.advance(5_000);
    assert.equal(bench.chain.asked.length, reads);
  });

  test("ends after the configured time when the block does not become final", async () => {
    const bench = followBench();
    land(bench);
    const done = follow(TX, bench.deps);
    /*- Landed at 100 milliseconds, and watched for a second more. */
    await bench.advance(1_099);
    const pending = bench.chain.asked.length;
    await bench.advance(1);
    await soon(done);
    assert.equal(bench.chain.asked.length, pending + 1);
    assert.deepEqual(bench.finalAt, []);
    await bench.advance(5_000);
    assert.equal(bench.chain.asked.length, pending + 1);
  });

  test("follows the time configured", async () => {
    const bench = followBench({ settings: { finalityMs: 300 } });
    land(bench);
    const done = follow(TX, bench.deps);
    await bench.advance(400);
    await soon(done);
    assert.deepEqual(bench.finalAt, []);
  });

  test("goes on past a read that fails, and past a block the endpoint lost sight of", async () => {
    const bench = followBench();
    land(bench);
    const done = follow(TX, bench.deps);
    await bench.advance(100);
    const recover = failing(bench, "status", "every endpoint is down");
    await bench.advance(200);
    assert.deepEqual(bench.lines, [
      `[tx] a finality read failed, signature= ${TX.signed.signature}: every endpoint is down`,
      `[tx] a finality read failed, signature= ${TX.signed.signature}: every endpoint is down`,
    ]);
    recover();
    bench.chain.statuses.delete(TX.signed.signature);
    await bench.advance(200);
    assert.deepEqual(bench.finalAt, []);
    land(bench, "finalized");
    await bench.advance(100);
    await soon(done);
    assert.deepEqual(bench.finalAt, [600]);
    /*- The outcome was given once, when the transaction landed. */
    assert.deepEqual(bench.outcomes, [{ state: "landed", finalized: false }]);
  });
});

describe("follow: a shutdown", () => {
  test("before the follower starts, nothing is sent and nothing is settled", async () => {
    const bench = followBench();
    bench.stop.abort();
    await soon(follow(TX, bench.deps));
    assert.deepEqual(bench.chain.sent, []);
    assert.deepEqual(bench.outcomes, []);
  });

  test("between two reads, the follower ends at once, with no outcome", async () => {
    const bench = followBench();
    const done = follow(TX, bench.deps);
    await bench.advance(150);
    bench.stop.abort();
    await soon(done);
    assert.deepEqual(bench.outcomes, []);
    const asked = bench.chain.asked.length;
    await bench.advance(5_000);
    assert.equal(bench.chain.asked.length, asked);
  });

  test("during the watch for a final block, the watch ends at once", async () => {
    const bench = followBench();
    land(bench);
    const done = follow(TX, bench.deps);
    await bench.advance(350);
    bench.stop.abort();
    await soon(done);
    assert.deepEqual(bench.finalAt, []);
    assert.deepEqual(bench.outcomes, [{ state: "landed", finalized: false }]);
  });

  test("a check that fails because the app is stopping is no failure of the transaction", async () => {
    const bench = followBench();
    bench.chain.state.failure = (method) => {
      if (method !== "simulate") {
        return null;
      }
      bench.stop.abort();
      return new Error("the app is stopping");
    };
    await soon(follow(TX, bench.deps));
    assert.deepEqual(bench.outcomes, []);
    assert.deepEqual(bench.chain.sent, []);
  });

  test("a send or a read that fails because the app is stopping is no news", async () => {
    const sending = followBench();
    sending.chain.state.failure = (method) => {
      if (method !== "send") {
        return null;
      }
      sending.stop.abort();
      return new Error("the app is stopping");
    };
    await soon(follow(TX, sending.deps));
    assert.deepEqual(sending.lines, []);
    assert.deepEqual(sending.news, [{ step: "checking" }]);
    assert.deepEqual(sending.outcomes, []);

    const reading = followBench();
    reading.chain.state.failure = (method) => {
      if (method !== "status") {
        return null;
      }
      reading.stop.abort();
      return new Error("the app is stopping");
    };
    const done = follow(TX, reading.deps);
    await reading.advance(100);
    await soon(done);
    assert.deepEqual(reading.lines, []);
    assert.deepEqual(reach(reading.news), []);
    assert.deepEqual(reading.outcomes, []);
  });
});

describe("follow: it never rejects", () => {
  test("news that cannot be taken during the check ends the transaction as not checked", async () => {
    const bench = followBench();
    const deps = {
      ...bench.deps,
      progress: (): void => {
        throw new Error("the page's record is gone");
      },
    };
    await soon(follow(TX, deps));
    assert.deepEqual(bench.outcomes, [
      { state: "failed", problem: NOT_CHECKED, sent: false },
    ]);
    assert.deepEqual(bench.chain.sent, []);
    assert.deepEqual(bench.lines, [
      `[tx] the check before sending hit an error, signature= ${TX.signed.signature}: the page's record is gone`,
    ]);
  });

  test("once it may have been sent, an error starts the follower again, and only the chain ends it", async () => {
    const bench = followBench();
    let thrown = false;
    const deps = {
      ...bench.deps,
      progress: (news: Progress): void => {
        if (news.step === "sent" && !thrown) {
          thrown = true;
          throw new Error("the page's record is gone");
        }
        bench.deps.progress(news);
      },
    };
    land(bench, "finalized");
    const done = follow(TX, deps);
    await bench.advance(0);
    assert.deepEqual(bench.lines, [
      `[tx] following a transaction hit an error, and goes on, signature= ${TX.signed.signature}: the page's record is gone`,
    ]);
    assert.deepEqual(bench.outcomes, []);
    /*- It waits one status interval, sends again, and reads the
        status an interval later. */
    await bench.advance(200);
    await soon(done);
    assert.deepEqual(bench.outcomes, [{ state: "landed", finalized: true }]);
    assert.deepEqual(bench.chain.sent, [TX.signed.wire, TX.signed.wire]);
  });
});
