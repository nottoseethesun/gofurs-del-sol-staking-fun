/**
 * Tests of the follower of a signed transaction
 * (`lib/chain/follow.ts`) while calls to the network go unanswered. The
 * Rpc Decider gives up no call by itself, so the follower gives each of
 * its own up after a set time, says that the network cannot be reached,
 * and makes the call anew: a few times for the check before sending, and
 * for as long as it takes once the transaction may have been sent. They
 * also cover a blockhash of the wallet's own that the endpoint does not
 * know yet, which is asked about again.
 *
 * The chain is one held in memory, and the clock one each test moves. A
 * call is given up after 2 seconds, and the check before sending after 3
 * calls. The transaction's status is read every 100 milliseconds, and
 * the bytes are sent again every 300.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { ChainClient, Simulation } from "../lib/chain/chain-client.ts";
import { NOT_CHECKED, follow } from "../lib/chain/follow.ts";
import {
  followBench,
  followed,
  type FollowBench,
} from "./helpers/chain-follow-bench.ts";
import { soon } from "./helpers/rpc-fakes.ts";

/** The transaction most tests follow: its last block is 1,050. */
const TX = followed();

/** How the log names it. */
const NAMED = `signature= ${TX.signed.signature}`;

/** What is told when the check goes unanswered and is made anew. */
const UNCHECKED = { step: "unreachable", checked: false } as const;

/** What is told when a call goes unanswered once it may have been sent. */
const UNREACHABLE = { step: "unreachable", checked: true } as const;

/** What is told once the network answers. */
const REACHABLE = { step: "reachable" } as const;

/**
 * Has the chain leave one method unanswered until a test ends that.
 *
 * @param bench - The bench.
 * @param method - The method.
 * @returns Ends it, for every call made from then on.
 */
function silencing(bench: FollowBench, method: keyof ChainClient): () => void {
  bench.chain.state.silent = (asked) => asked === method;
  return () => {
    bench.chain.state.silent = null;
  };
}

/**
 * How many times one method of the chain was called.
 *
 * @param bench - The bench.
 * @param method - The method's name.
 * @returns The count.
 */
function calls(bench: FollowBench, method: keyof ChainClient): number {
  return bench.chain.asked.filter((name) => name === method).length;
}

/**
 * A trial run that did not know the transaction's blockhash.
 *
 * @returns What it showed.
 */
function unknownBlockhash(): Omit<Simulation, "slot"> {
  return { err: "BlockhashNotFound", logs: [], units: null };
}

describe("follow: the check before sending, unanswered", () => {
  test("is given up after the time configured, told, and made again; the next answer is told too, and the transaction sent", async () => {
    const bench = followBench();
    const answer = silencing(bench, "simulate");
    void follow(TX, bench.deps);
    await bench.advance(1_999);
    assert.deepEqual(bench.news, [{ step: "checking" }]);
    assert.equal(calls(bench, "simulate"), 1);
    answer();
    await bench.advance(1);
    assert.deepEqual(bench.news, [
      { step: "checking" },
      UNCHECKED,
      REACHABLE,
      { step: "sent", sends: 1 },
    ]);
    assert.equal(calls(bench, "simulate"), 2);
    assert.deepEqual(bench.chain.sent, [TX.signed.wire]);
    assert.deepEqual(bench.outcomes, []);
    bench.stop.abort();
  });

  test("for the third time ends the transaction: nothing was sent, and it says so", async () => {
    const bench = followBench();
    silencing(bench, "simulate");
    const done = follow(TX, bench.deps);
    await bench.advance(5_999);
    assert.deepEqual(bench.news, [{ step: "checking" }, UNCHECKED, UNCHECKED]);
    assert.deepEqual(bench.outcomes, []);
    await bench.advance(1);
    await soon(done);
    assert.deepEqual(bench.outcomes, [
      { state: "failed", problem: NOT_CHECKED, sent: false },
    ]);
    assert.deepEqual(bench.lines, [
      `[tx] the check before sending failed, ${NAMED}: no answer in 2 seconds`,
    ]);
    assert.equal(calls(bench, "simulate"), 3);
    assert.deepEqual(bench.chain.sent, []);
  });

  test("the read of the chain's tip, which a wallet's own blockhash needs, is given up the same way", async () => {
    const bench = followBench();
    silencing(bench, "tip");
    const done = follow(followed(null), bench.deps);
    await bench.advance(6_000);
    await soon(done);
    assert.deepEqual(bench.outcomes, [
      { state: "failed", problem: NOT_CHECKED, sent: false },
    ]);
    assert.equal(calls(bench, "tip"), 3);
    assert.equal(calls(bench, "simulate"), 0);
  });

  test("a check that fails is not made again: the Rpc Decider has asked every endpoint", async () => {
    const bench = followBench();
    bench.chain.state.failure = (method) =>
      method === "simulate" ? new Error("no endpoint serves it") : null;
    await soon(follow(TX, bench.deps));
    assert.equal(calls(bench, "simulate"), 1);
    assert.deepEqual(bench.news, [{ step: "checking" }]);
  });
});

describe("follow: a call unanswered once the transaction may have been sent", () => {
  test("a send is given up, told, and made again: only the chain settles the transaction", async () => {
    const bench = followBench();
    const answer = silencing(bench, "send");
    void follow(TX, bench.deps);
    await bench.advance(2_000);
    assert.deepEqual(bench.news.slice(1), [UNREACHABLE]);
    assert.deepEqual(bench.lines, [
      `[tx] a send failed, and is tried again, ${NAMED}: no answer in 2 seconds`,
    ]);
    answer();
    /*- The status is read next, and then the bytes are sent again: the
        last send began more than 300 milliseconds ago. */
    await bench.advance(100);
    assert.deepEqual(bench.news.slice(2), [
      REACHABLE,
      { step: "sent", sends: 1 },
    ]);
    assert.deepEqual(bench.outcomes, []);
    bench.stop.abort();
  });

  test("a status read is given up however often it goes unanswered, and the transaction stays open", async () => {
    const bench = followBench();
    const answer = silencing(bench, "status");
    const done = follow(TX, bench.deps);
    /*- Each read waits 100 milliseconds, then 2 seconds in vain. */
    await bench.advance(10_500);
    assert.equal(calls(bench, "status"), 5);
    assert.deepEqual(
      new Set(bench.lines),
      new Set([`[tx] a status read failed, ${NAMED}: no answer in 2 seconds`]),
    );
    assert.deepEqual(bench.outcomes, []);
    answer();
    bench.chain.statuses.set(TX.signed.signature, {
      slot: 990n,
      err: null,
      confirmationStatus: "finalized",
    });
    await bench.advance(100);
    await soon(done);
    assert.deepEqual(bench.news.at(-1), REACHABLE);
    assert.deepEqual(bench.outcomes, [{ state: "landed", finalized: true }]);
  });

  test("a final block that is not told in time leaves the outcome unknown", async () => {
    const bench = followBench();
    bench.chain.state.blockHeight = 1_051n;
    silencing(bench, "tip");
    void follow(TX, bench.deps);
    await bench.advance(2_100);
    /*- The bytes are sent again at once: the last send is long ago. */
    assert.deepEqual(bench.news.slice(-2), [
      UNREACHABLE,
      { step: "sent", sends: 2 },
    ]);
    assert.deepEqual(bench.outcomes, []);
    bench.stop.abort();
  });
});

describe("follow: a blockhash of the wallet's own that the endpoint does not know", () => {
  test("is asked about again, a status interval apart, since the endpoint may not have got as far; then the transaction is sent", async () => {
    const bench = followBench();
    bench.chain.state.simulation = unknownBlockhash();
    void follow(followed(null), bench.deps);
    await bench.advance(150);
    assert.equal(calls(bench, "simulate"), 2);
    assert.deepEqual([bench.outcomes, bench.chain.sent], [[], []]);
    bench.chain.state.simulation = { err: null, logs: [], units: 1n };
    await bench.advance(50);
    assert.equal(calls(bench, "simulate"), 3);
    assert.deepEqual(bench.chain.sent, [TX.signed.wire]);
    /*- The endpoint answered each time: it is no news. */
    assert.deepEqual(bench.news, [
      { step: "checking" },
      { step: "sent", sends: 1 },
    ]);
    bench.stop.abort();
  });

  test("after as many checks as are configured ends the transaction as expired, unsent", async () => {
    const bench = followBench();
    bench.chain.state.simulation = unknownBlockhash();
    const done = follow(followed(null), bench.deps);
    await bench.advance(200);
    await soon(done);
    assert.equal(calls(bench, "simulate"), 3);
    assert.deepEqual(bench.outcomes, [{ state: "expired", sent: false }]);
    assert.deepEqual(bench.chain.sent, []);
  });
});

describe("follow: a stop while a call goes unanswered", () => {
  test("ends the check at once, with no outcome and nothing in the log", async () => {
    const bench = followBench();
    silencing(bench, "simulate");
    const done = follow(TX, bench.deps);
    await bench.advance(500);
    bench.stop.abort();
    await soon(done);
    assert.deepEqual([bench.outcomes, bench.lines], [[], []]);
    assert.deepEqual(bench.news, [{ step: "checking" }]);
    assert.equal(bench.waits(), 0);
  });

  test("ends the wait before a blockhash is asked about again the same way", async () => {
    const bench = followBench();
    bench.chain.state.simulation = unknownBlockhash();
    const done = follow(followed(null), bench.deps);
    await bench.advance(50);
    bench.stop.abort();
    await soon(done);
    assert.equal(calls(bench, "simulate"), 1);
    assert.deepEqual([bench.outcomes, bench.lines], [[], []]);
  });

  test("ends a read the same way", async () => {
    const bench = followBench();
    silencing(bench, "status");
    const done = follow(TX, bench.deps);
    await bench.advance(500);
    bench.stop.abort();
    await soon(done);
    assert.deepEqual([bench.outcomes, bench.lines], [[], []]);
    assert.equal(bench.waits(), 0);
  });
});

describe("follow: a call that is answered", () => {
  test("leaves no wait behind: the only one is until the next read", async () => {
    const bench = followBench();
    void follow(TX, bench.deps);
    await bench.advance(1_050);
    assert.equal(bench.waits(), 1);
    bench.stop.abort();
  });
});
