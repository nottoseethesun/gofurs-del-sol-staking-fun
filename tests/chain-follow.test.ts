/**
 * Tests of the follower of a signed transaction
 * (`lib/chain/follow.ts`), from its check before sending to the
 * chain's answer: landed, failed or expired. Its rules: the signed
 * transaction is run before it is sent, and one that would fail is
 * never sent; the same bytes are sent again until the chain settles
 * the transaction; and only the chain settles it. A network that
 * cannot be reached, a shutdown, and the watch for a final block are
 * tested in `chain-follow-faults.test.ts`, and calls that go unanswered
 * in `chain-follow-answers.test.ts`.
 *
 * The chain is one held in memory, and the clock one each test moves.
 * The bench reads the transaction's status every 100 milliseconds,
 * sends again every 300, and calls a transaction expired after 3 reads
 * that find no trace of it.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { NOT_CHECKED, follow } from "../lib/chain/follow.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import {
  followBench,
  followed,
  type FollowBench,
} from "./helpers/chain-follow-bench.ts";
import { soon } from "./helpers/rpc-fakes.ts";

/** The transaction every test follows: its last block is 1,050. */
const TX = followed();

/**
 * The news of sends, as their count.
 *
 * @param bench - The bench.
 * @returns The count each "sent" news gave, in order.
 */
function sendsTold(bench: FollowBench): Array<number> {
  return bench.news.flatMap((news) =>
    news.step === "sent" ? [news.sends] : [],
  );
}

/**
 * How many times one method of the chain was called.
 *
 * @param bench - The bench.
 * @param method - The method's name.
 * @returns The count.
 */
function asked(bench: FollowBench, method: string): number {
  return bench.chain.asked.filter((name) => name === method).length;
}

describe("follow: the check before sending", () => {
  test("runs the signed transaction, as the network will check it, before any send", async () => {
    const bench = followBench();
    void follow(TX, bench.deps);
    await bench.advance(0);
    assert.deepEqual(bench.chain.simulated, [
      { wire: TX.signed.wire, mode: "signed" },
    ]);
    assert.deepEqual(bench.chain.asked.slice(0, 2), ["simulate", "send"]);
    assert.deepEqual(bench.news.slice(0, 2), [
      { step: "checking" },
      { step: "sent", sends: 1 },
    ]);
    bench.stop.abort();
  });

  test("a transaction that would fail is never sent, and is reported failed at no cost", async () => {
    const bench = followBench();
    bench.chain.state.simulation = {
      err: { InstructionError: [1, { Custom: 6_002 }] },
      logs: [],
      units: null,
    };
    await soon(follow(TX, bench.deps));
    assert.deepEqual(bench.outcomes, [
      {
        state: "failed",
        problem: `Custom 6002 in instruction 1 of ${dummyAddress(22)}.`,
        sent: false,
      },
    ]);
    assert.deepEqual(bench.chain.sent, []);
    assert.deepEqual(bench.chain.asked, ["simulate"]);
  });

  test("a failure in a program the instruction called is explained as that program's", async () => {
    const bench = followBench();
    /*- The chain reports the error under the instruction. The log
        says which program failed first: the one that raised it. */
    const called = dummyAddress(99);
    bench.chain.state.simulation = {
      err: { InstructionError: [1, { Custom: 1 }] },
      logs: [
        `Program ${dummyAddress(22)} invoke [1]`,
        `Program ${called} invoke [2]`,
        `Program ${called} failed: custom program error: 0x1`,
        `Program ${dummyAddress(22)} failed: custom program error: 0x1`,
      ],
      units: null,
    };
    await soon(follow(TX, bench.deps));
    assert.deepEqual(bench.outcomes, [
      {
        state: "failed",
        problem: `Custom 1 in instruction 1 of ${called}.`,
        sent: false,
      },
    ]);
    assert.deepEqual(bench.chain.sent, []);
  });

  test("a blockhash the network no longer knows ends it as expired, unsent", async () => {
    const bench = followBench();
    bench.chain.state.simulation = {
      err: "BlockhashNotFound",
      logs: [],
      units: null,
    };
    await soon(follow(TX, bench.deps));
    assert.deepEqual(bench.outcomes, [{ state: "expired", sent: false }]);
    assert.deepEqual(bench.chain.sent, []);
  });

  test("a transaction the network has already is followed, not failed", async () => {
    const bench = followBench();
    bench.chain.state.simulation = {
      err: "AlreadyProcessed",
      logs: [],
      units: null,
    };
    bench.chain.statuses.set(TX.signed.signature, {
      slot: 990n,
      err: null,
      confirmationStatus: "finalized",
    });
    const done = follow(TX, bench.deps);
    await bench.advance(100);
    await soon(done);
    assert.deepEqual(bench.outcomes, [{ state: "landed", finalized: true }]);
  });

  test("a network that cannot be reached for the check sends nothing, and says so", async () => {
    const bench = followBench();
    bench.chain.state.failure = (method) =>
      method === "simulate" ? new Error("every endpoint is down") : null;
    await soon(follow(TX, bench.deps));
    assert.equal(
      NOT_CHECKED,
      "The network could not be reached to check the transaction, so it was not sent. Nothing was changed; try again in a moment.",
    );
    assert.deepEqual(bench.outcomes, [
      { state: "failed", problem: NOT_CHECKED, sent: false },
    ]);
    assert.deepEqual(bench.chain.sent, []);
    assert.deepEqual(bench.lines, [
      `[tx] the check before sending failed, signature= ${TX.signed.signature}: every endpoint is down`,
    ]);
  });

  test("a failure that cannot be explained is still reported, in general words", async () => {
    const bench = followBench({
      explain: () => {
        throw new Error("no table for this program");
      },
    });
    bench.chain.state.simulation = {
      err: { InstructionError: [0, { Custom: 1 }] },
      logs: [],
      units: null,
    };
    await soon(follow(TX, bench.deps));
    assert.deepEqual(bench.outcomes, [
      {
        state: "failed",
        problem: "The network refused the transaction.",
        sent: false,
      },
    ]);
    assert.deepEqual(bench.lines, [
      `[tx] a failure could not be explained, signature= ${TX.signed.signature}: no table for this program`,
    ]);
  });
});

describe("follow: sending", () => {
  test("sends the same signed bytes again every resend interval until the chain settles it", async () => {
    const bench = followBench();
    void follow(TX, bench.deps);
    await bench.advance(0);
    assert.equal(bench.chain.sent.length, 1);
    await bench.advance(299);
    assert.equal(bench.chain.sent.length, 1);
    await bench.advance(1);
    assert.equal(bench.chain.sent.length, 2);
    await bench.advance(600);
    assert.deepEqual(bench.chain.sent, [
      TX.signed.wire,
      TX.signed.wire,
      TX.signed.wire,
      TX.signed.wire,
    ]);
    assert.deepEqual(sendsTold(bench), [1, 2, 3, 4]);
    assert.deepEqual(bench.outcomes, []);
    bench.stop.abort();
  });

  test("follows the resend interval configured", async () => {
    const bench = followBench({ settings: { resendMs: 500 } });
    void follow(TX, bench.deps);
    await bench.advance(1_000);
    /*- At the start, then at 500 and at 1,000 milliseconds. */
    assert.equal(bench.chain.sent.length, 3);
    bench.stop.abort();
  });

  test("reads the status at each status interval", async () => {
    const bench = followBench({ settings: { statusMs: 250 } });
    void follow(TX, bench.deps);
    await bench.advance(249);
    assert.equal(asked(bench, "status"), 0);
    await bench.advance(1);
    assert.equal(asked(bench, "status"), 1);
    await bench.advance(500);
    assert.equal(asked(bench, "status"), 3);
    bench.stop.abort();
  });

  test("stops sending once the chain has settled it", async () => {
    const bench = followBench();
    bench.chain.statuses.set(TX.signed.signature, {
      slot: 990n,
      err: null,
      confirmationStatus: "confirmed",
    });
    const done = follow(TX, bench.deps);
    await bench.advance(100);
    assert.equal(bench.outcomes.length, 1);
    /*- The watch for a final block reads the status, and sends
        nothing. */
    await bench.advance(1_000);
    await soon(done);
    assert.equal(bench.chain.sent.length, 1);
  });
});

describe("follow: landed", () => {
  test("a transaction in a confirmed block has landed, its block not yet final", async () => {
    const bench = followBench();
    void follow(TX, bench.deps);
    await bench.advance(200);
    assert.deepEqual(bench.outcomes, []);
    bench.chain.statuses.set(TX.signed.signature, {
      slot: 990n,
      err: null,
      confirmationStatus: "confirmed",
    });
    await bench.advance(100);
    assert.deepEqual(bench.outcomes, [{ state: "landed", finalized: false }]);
    bench.stop.abort();
  });

  test("a transaction in a final block has landed for good, and is watched no longer", async () => {
    const bench = followBench();
    bench.chain.statuses.set(TX.signed.signature, {
      slot: 990n,
      err: null,
      confirmationStatus: "finalized",
    });
    const done = follow(TX, bench.deps);
    await bench.advance(100);
    await soon(done);
    assert.deepEqual(bench.outcomes, [{ state: "landed", finalized: true }]);
    assert.deepEqual(bench.finalAt, []);
    assert.equal(asked(bench, "status"), 1);
  });

  test("a block that is not confirmed settles nothing, whatever it says", async () => {
    const bench = followBench();
    /*- A block that is not confirmed may yet be dropped, and the
        transaction may land in another with another result. */
    bench.chain.statuses.set(TX.signed.signature, {
      slot: 990n,
      err: { InstructionError: [0, { Custom: 6_001 }] },
      confirmationStatus: "processed",
    });
    void follow(TX, bench.deps);
    await bench.advance(300);
    assert.deepEqual(bench.outcomes, []);
    assert.equal(bench.news.filter(({ step }) => step === "seen").length, 3);
    bench.chain.statuses.set(TX.signed.signature, {
      slot: 992n,
      err: null,
      confirmationStatus: "confirmed",
    });
    await bench.advance(100);
    assert.deepEqual(bench.outcomes, [{ state: "landed", finalized: false }]);
    bench.stop.abort();
  });

  test("gives one outcome only", async () => {
    const bench = followBench();
    bench.chain.statuses.set(TX.signed.signature, {
      slot: 990n,
      err: null,
      confirmationStatus: "confirmed",
    });
    const done = follow(TX, bench.deps);
    await bench.advance(2_000);
    await soon(done);
    assert.equal(bench.outcomes.length, 1);
  });
});

describe("follow: failed on the chain", () => {
  test("a confirmed transaction with an error failed, and was sent: its fee is paid", async () => {
    const bench = followBench();
    bench.chain.statuses.set(TX.signed.signature, {
      slot: 990n,
      err: { InstructionError: [2n, { Custom: 6_001n }] },
      confirmationStatus: "confirmed",
    });
    const done = follow(TX, bench.deps);
    await bench.advance(100);
    await soon(done);
    assert.deepEqual(bench.outcomes, [
      {
        state: "failed",
        problem: `Custom 6001 in instruction 2 of ${dummyAddress(23)}.`,
        sent: true,
      },
    ]);
    /*- A failed transaction's block is not watched. */
    assert.equal(asked(bench, "status"), 1);
  });

  test("a failure of the whole transaction names no program", async () => {
    const bench = followBench();
    bench.chain.statuses.set(TX.signed.signature, {
      slot: 990n,
      err: "InsufficientFundsForFee",
      confirmationStatus: "finalized",
    });
    const done = follow(TX, bench.deps);
    await bench.advance(100);
    await soon(done);
    assert.deepEqual(bench.outcomes, [
      {
        state: "failed",
        problem:
          "InsufficientFundsForFee in the whole transaction of no program.",
        sent: true,
      },
    ]);
  });

  test("a failure of an instruction the app did not read names no program", async () => {
    const bench = followBench();
    bench.chain.statuses.set(TX.signed.signature, {
      slot: 990n,
      err: { InstructionError: [7, "ProgramFailedToComplete"] },
      confirmationStatus: "confirmed",
    });
    const done = follow(TX, bench.deps);
    await bench.advance(100);
    await soon(done);
    assert.deepEqual(bench.outcomes, [
      {
        state: "failed",
        problem: "ProgramFailedToComplete in instruction 7 of no program.",
        sent: true,
      },
    ]);
  });
});

describe("follow: expired", () => {
  test("a transaction with no trace, once a final block is past its last one, expires after the configured reads", async () => {
    const bench = followBench();
    bench.chain.state.blockHeight = 1_051n;
    const done = follow(TX, bench.deps);
    await bench.advance(200);
    assert.deepEqual(bench.outcomes, []);
    await bench.advance(100);
    await soon(done);
    assert.deepEqual(bench.outcomes, [{ state: "expired", sent: true }]);
  });

  test("follows the number of reads configured", async () => {
    const bench = followBench({ settings: { settleChecks: 6 } });
    bench.chain.state.blockHeight = 1_051n;
    const done = follow(TX, bench.deps);
    await bench.advance(500);
    assert.deepEqual(bench.outcomes, []);
    await bench.advance(100);
    await soon(done);
    assert.deepEqual(bench.outcomes, [{ state: "expired", sent: true }]);
  });

  test("a transaction can still land while the final block is its last one", async () => {
    const bench = followBench();
    bench.chain.state.blockHeight = 1_050n;
    void follow(TX, bench.deps);
    await bench.advance(5_000);
    assert.deepEqual(bench.outcomes, []);
    assert.equal(asked(bench, "status"), 50);
    bench.stop.abort();
  });

  test("a clock running out settles nothing", async () => {
    const bench = followBench();
    void follow(TX, bench.deps);
    /*- Ten minutes pass, and the chain's final block has not moved
        past the transaction's last one. */
    await bench.advance(600_000);
    assert.deepEqual(bench.outcomes, []);
    assert.equal(bench.chain.sent.length, 2_001);
    bench.stop.abort();
  });

  test("a read by a node that has not reached that final block does not count", async () => {
    let behind = true;
    const bench = followBench({
      client: (client) => ({
        ...client,
        status: async (signature, signal) => {
          const read = await client.status(signature, signal);
          return behind ? { ...read, slot: 999n } : read;
        },
      }),
    });
    /*- The final block past the last one is at slot 1,000. A node at
        slot 999 cannot say the transaction is not there. */
    bench.chain.state.blockHeight = 1_051n;
    const done = follow(TX, bench.deps);
    await bench.advance(1_000);
    assert.deepEqual(bench.outcomes, []);
    behind = false;
    await bench.advance(200);
    assert.deepEqual(bench.outcomes, []);
    await bench.advance(100);
    await soon(done);
    assert.deepEqual(bench.outcomes, [{ state: "expired", sent: true }]);
  });

  test("the reads must be in a row: a final block not yet past the last one starts the count again", async () => {
    const bench = followBench();
    bench.chain.state.blockHeight = 1_051n;
    const done = follow(TX, bench.deps);
    await bench.advance(200);
    /*- Another node answers, whose final block is the last one. */
    bench.chain.state.blockHeight = 1_050n;
    await bench.advance(100);
    bench.chain.state.blockHeight = 1_051n;
    await bench.advance(200);
    assert.deepEqual(bench.outcomes, []);
    await bench.advance(100);
    await soon(done);
    assert.deepEqual(bench.outcomes, [{ state: "expired", sent: true }]);
  });

  test("a transaction seen in a block that was then dropped can still expire", async () => {
    const bench = followBench();
    bench.chain.statuses.set(TX.signed.signature, {
      slot: 990n,
      err: null,
      confirmationStatus: "processed",
    });
    const done = follow(TX, bench.deps);
    await bench.advance(200);
    bench.chain.statuses.delete(TX.signed.signature);
    bench.chain.state.blockHeight = 1_051n;
    await bench.advance(300);
    await soon(done);
    assert.deepEqual(bench.outcomes, [{ state: "expired", sent: true }]);
  });

  test("with a blockhash of the wallet's own, the last block is the tip's height and the blocks a blockhash lasts", async () => {
    const bench = followBench();
    /*- The confirmed tip is at height 900 when the transaction is
        checked, and a blockhash lasts 120 blocks here: 1,020. */
    const done = follow(followed(null), bench.deps);
    await bench.advance(0);
    /*- The tip is read and the transaction checked, and only then is
        it sent. */
    const first = bench.chain.asked.slice(0, 3);
    assert.deepEqual([...first].sort(), ["send", "simulate", "tip"]);
    assert.equal(first.at(-1), "send");
    bench.chain.state.blockHeight = 1_020n;
    await bench.advance(1_000);
    assert.deepEqual(bench.outcomes, []);
    bench.chain.state.blockHeight = 1_021n;
    await bench.advance(300);
    await soon(done);
    assert.deepEqual(bench.outcomes, [{ state: "expired", sent: true }]);
  });

  test("with a blockhash of the wallet's own, a tip that cannot be read sends nothing", async () => {
    const bench = followBench();
    bench.chain.state.failure = (method) =>
      method === "tip" ? new Error("every endpoint is down") : null;
    await soon(follow(followed(null), bench.deps));
    assert.deepEqual(bench.outcomes, [
      { state: "failed", problem: NOT_CHECKED, sent: false },
    ]);
    assert.deepEqual(bench.chain.sent, []);
    assert.deepEqual(bench.chain.simulated, []);
  });
});
