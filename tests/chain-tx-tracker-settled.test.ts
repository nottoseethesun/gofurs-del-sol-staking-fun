/**
 * Tests of the app's record of transactions
 * (`lib/chain/tx-tracker.ts`) from the moment one is on its way: the
 * news the page is given while it is sent, what the record says while
 * the network cannot be reached, and how it ends when the chain says
 * it landed, failed or expired. Each sentence the person reads is
 * checked whole. Preparing, signing and declining are tested in
 * `chain-tx-tracker.test.ts`, and the page's wait for news in
 * `chain-tx-tracker-wait.test.ts`.
 *
 * The chain is one held in memory, and the clock one each test moves.
 * The follower reads a transaction's status every 100 milliseconds,
 * sends again every 300, calls it expired after 3 reads that find no
 * trace of it, and watches a landed one for a second.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { NOT_CHECKED } from "../lib/chain/follow.ts";
import type { TxView } from "../lib/chain/tx-tracker.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import { testWallet } from "./helpers/chain-signing.ts";
import {
  signedAnew,
  trackerBench,
  type TrackerBench,
} from "./helpers/chain-tracker-bench.ts";
import { CLOCK_START } from "./helpers/fake-clock.ts";
import { soon } from "./helpers/rpc-fakes.ts";

/** What the record says while the network cannot be reached. */
const UNREACHABLE =
  "The network cannot be reached right now. The app keeps trying, and nothing is lost: the transaction stays open until the network says what became of it.";

/** What it says while it cannot be reached for the check before sending. */
const UNCHECKED =
  "The network cannot be reached right now to check the transaction. Nothing was sent yet. The app tries a few times more.";

/** What a landed transaction says before its block is final. */
const LANDED = "Landed. Waiting for the network to make it final.";

/** What it says when the watch ended before its block was final. */
const UNWATCHED =
  "Landed, in a confirmed block. The app has stopped watching for the network to make the block final. The block explorer shows whether it is.";

/** What a landed transaction says once its block is final. */
const FINAL = "Done: the transaction landed, and its block is final.";

/**
 * The wallet's latest transaction, which every test here has.
 *
 * @param bench - The bench.
 * @returns Its view.
 */
function latest(bench: TrackerBench): TxView {
  const view = bench.tracker.latest(bench.wallet.address);
  assert.ok(view !== null);
  return view;
}

/**
 * Makes one method of the chain fail until a test ends the failing.
 *
 * @param bench - The bench.
 * @param method - The method that fails.
 * @returns Ends the failing.
 */
function failing(bench: TrackerBench, method: string): () => void {
  bench.chain.state.failure = (asked) =>
    asked === method ? new Error("every endpoint is down") : null;
  return () => {
    bench.chain.state.failure = null;
  };
}

describe("createTxTracker: news of a transaction on its way", () => {
  test("says when it was handed to the network, and how many times", async (t) => {
    const bench = await trackerBench(t);
    const sending = await bench.send();
    await bench.advance(0);
    assert.deepEqual(latest(bench), {
      ...sending,
      version: 3,
      sent: true,
      status: "Sent to the network. Waiting for it to land.",
    });
    await bench.advance(300);
    assert.equal(
      latest(bench).status,
      "Sent to the network 2 times. Waiting for it to land.",
    );
    await bench.advance(300);
    assert.equal(
      latest(bench).status,
      "Sent to the network 3 times. Waiting for it to land.",
    );
    assert.equal(latest(bench).state, "sending");
  });

  test("says when the network has it in a block that is not confirmed yet", async (t) => {
    const bench = await trackerBench(t);
    const sending = await bench.send();
    bench.chainSays(sending, "processed");
    await bench.advance(100);
    const seen = latest(bench);
    assert.deepEqual(
      [seen.state, seen.status, seen.sent, seen.done],
      [
        "sending",
        "The network has it. Waiting for its block to be confirmed.",
        true,
        false,
      ],
    );
    /*- The same news again is no change. */
    await bench.advance(100);
    assert.deepEqual(latest(bench), seen);
  });

  test("counts a transaction the network has as sent, though no send of the app's own got through", async (t) => {
    const bench = await trackerBench(t);
    failing(bench, "send");
    const sending = await bench.send();
    await bench.advance(0);
    assert.equal(latest(bench).sent, false);
    bench.chainSays(sending, "processed");
    await bench.advance(100);
    assert.equal(latest(bench).sent, true);
  });

  test("raises the version with every change, and never lowers it", async (t) => {
    const bench = await trackerBench(t);
    const view = bench.open();
    const signed = bench.tracker.signed(view.id, await bench.sign(view));
    const seen: Array<TxView> = [view, signed];
    const steps: ReadonlyArray<() => void> = [
      () => {
        failing(bench, "status");
      },
      () => {
        bench.chain.state.failure = null;
      },
      () => bench.chainSays(signed, "processed"),
      () => bench.chainSays(signed, "confirmed"),
      () => bench.chainSays(signed, "finalized"),
    ];
    for (const step of steps) {
      await bench.advance(200);
      seen.push(latest(bench));
      step();
    }
    await bench.advance(200);
    const last = latest(bench);
    seen.push(last);
    assert.equal(last.done, true);
    seen.slice(1).forEach((now, index) => {
      const before = seen[index];
      assert.ok(before !== undefined);
      assert.ok(now.version >= before.version);
      /*- A record that differs in anything has a higher version. */
      assert.equal(
        now.version === before.version,
        JSON.stringify(now) === JSON.stringify(before),
      );
    });
    /*- Prepared, signed, sent, out of reach, in reach again, seen,
        landed and final: eight changes at the least. */
    assert.ok(last.version >= 8);
  });
});

describe("createTxTracker: a network that cannot be reached", () => {
  test("is told once, and the transaction stays on its way until the network answers", async (t) => {
    const bench = await trackerBench(t);
    await bench.send();
    await bench.advance(0);
    const before = latest(bench);
    const recover = failing(bench, "status");
    await bench.advance(250);
    assert.deepEqual(latest(bench), {
      ...before,
      version: before.version + 1,
      reachable: false,
      problem: UNREACHABLE,
      changedAt: CLOCK_START + 100,
    });
    assert.equal(bench.tracker.inFlight(bench.wallet.address), true);
    recover();
    await bench.advance(100);
    const after = latest(bench);
    assert.deepEqual(
      [after.state, after.reachable, after.problem],
      ["sending", true, null],
    );
  });

  test("is told when a send does not get through", async (t) => {
    const bench = await trackerBench(t);
    failing(bench, "send");
    await bench.send();
    await bench.advance(0);
    const view = latest(bench);
    assert.deepEqual(
      [view.state, view.sent, view.reachable, view.problem],
      ["sending", false, false, UNREACHABLE],
    );
  });

  test("for the check before sending ends the transaction as failed, unsent, with what to do", async (t) => {
    const bench = await trackerBench(t);
    failing(bench, "simulate");
    await bench.send();
    await bench.advance(0);
    const view = latest(bench);
    assert.deepEqual(
      [view.state, view.sent, view.done, view.problem, view.reachable],
      ["failed", false, true, NOT_CHECKED, true],
    );
    assert.deepEqual(bench.chain.sent, []);
    assert.equal(bench.tracker.inFlight(bench.wallet.address), false);
  });

  test("is told while the check before sending goes unanswered: nothing was sent yet", async (t) => {
    const bench = await trackerBench(t);
    bench.chain.state.silent = (method) => method === "simulate";
    await bench.send();
    await bench.advance(2_000);
    const view = latest(bench);
    assert.deepEqual(
      [view.state, view.sent, view.reachable, view.problem],
      ["sending", false, false, UNCHECKED],
    );
    bench.chain.state.silent = null;
    await bench.advance(2_000);
    const after = latest(bench);
    assert.deepEqual(
      [after.state, after.sent, after.reachable, after.problem],
      ["sending", true, true, null],
    );
  });

  test("is no longer the record's problem once the chain has settled the transaction", async (t) => {
    const bench = await trackerBench(t);
    const sending = await bench.send();
    await bench.advance(0);
    const recover = failing(bench, "status");
    await bench.advance(100);
    assert.equal(latest(bench).reachable, false);
    recover();
    bench.chainSays(sending, "confirmed");
    await bench.advance(100);
    const view = latest(bench);
    assert.deepEqual(
      [view.state, view.reachable, view.problem],
      ["landed", true, null],
    );
  });
});

describe("createTxTracker: a transaction that landed", () => {
  test("is landed once its block is confirmed, and the wallet has none on its way", async (t) => {
    const bench = await trackerBench(t);
    const sending = await bench.send();
    bench.chainSays(sending, "confirmed");
    await bench.advance(100);
    assert.deepEqual(latest(bench), {
      ...sending,
      state: "landed",
      version: 4,
      done: false,
      sent: true,
      finalized: false,
      status: LANDED,
      changedAt: CLOCK_START + 100,
    });
    assert.equal(bench.tracker.inFlight(bench.wallet.address), false);
  });

  test("is told in the log step by step: prepared, signed, sent, landed, final", async (t) => {
    const bench = await trackerBench(t);
    const sending = await bench.send();
    bench.chainSays(sending, "confirmed");
    await bench.advance(300);
    bench.chainSays(sending, "finalized");
    await bench.advance(100);
    const what = `stake for ${bench.wallet.address}`;
    const signed = `${what}, signature= ${sending.signature}`;
    assert.deepEqual(bench.lines, [
      `[tx] prepared for the wallet to sign: ${what}, id= ${sending.id}, ` +
        "network fee at most 5015 lamports",
      `[tx] signed: ${signed}, id= ${sending.id}`,
      `[tx] sent to the network: ${signed}, sends= 1`,
      `[tx] landed: ${signed}, final= false`,
      `[tx] landed, and its block is final: ${signed}`,
    ]);
    assert.deepEqual(bench.trouble, []);
  });

  test("is done once its block is final", async (t) => {
    const bench = await trackerBench(t);
    const sending = await bench.send();
    bench.chainSays(sending, "confirmed");
    await bench.advance(300);
    bench.chainSays(sending, "finalized");
    await bench.advance(100);
    const view = latest(bench);
    assert.deepEqual(
      [view.state, view.finalized, view.done, view.status, view.changedAt],
      ["landed", true, true, FINAL, CLOCK_START + 400],
    );
  });

  test("in a block already final is done at once", async (t) => {
    const bench = await trackerBench(t);
    const sending = await bench.send();
    bench.chainSays(sending, "finalized");
    await bench.advance(100);
    const view = latest(bench);
    assert.deepEqual(
      [view.state, view.finalized, view.done, view.status, view.sent],
      ["landed", true, true, FINAL, true],
    );
  });

  test("is done, and says that it is watched no longer, when the watch for a final block runs out", async (t) => {
    const bench = await trackerBench(t);
    const sending = await bench.send();
    bench.chainSays(sending, "confirmed");
    /*- Landed at 100 milliseconds, and watched for a second more. */
    await bench.advance(1_099);
    const watched = latest(bench);
    assert.deepEqual([watched.done, watched.status], [false, LANDED]);
    await bench.advance(1);
    const view = latest(bench);
    assert.deepEqual(
      [view.state, view.finalized, view.done, view.status],
      ["landed", false, true, UNWATCHED],
    );
    assert.equal(view.version, watched.version + 1);
    assert.equal(
      bench.lines.at(-1),
      `[tx] landed, and watched no longer: stake for ` +
        `${bench.wallet.address}, signature= ${sending.signature}`,
    );
    const asked = bench.chain.asked.length;
    await bench.advance(5_000);
    assert.equal(bench.chain.asked.length, asked);
  });
});

describe("createTxTracker: a transaction that failed", () => {
  test("on the chain says the fee was paid, and why it failed", async (t) => {
    const bench = await trackerBench(t);
    const view = bench.open(bench.wallet, "unstake");
    const sending = bench.tracker.signed(view.id, await bench.sign(view));
    bench.chainSays(sending, "confirmed", {
      InstructionError: [1n, { Custom: 6_001n }],
    });
    await bench.advance(100);
    const problem = `Custom 6001 in instruction 1 of ${dummyAddress(24)}.`;
    const failed = latest(bench);
    assert.deepEqual(
      [failed.state, failed.done, failed.sent, failed.status, failed.problem],
      [
        "failed",
        true,
        true,
        "The network refused the transaction. Only the network fee was paid.",
        problem,
      ],
    );
    assert.deepEqual(bench.trouble, [
      `[tx] failed: unstake for ${bench.wallet.address}, signature= ` +
        `${sending.signature}, sent= true: ${problem}`,
    ]);
    assert.equal(bench.tracker.inFlight(bench.wallet.address), false);
  });

  test("in the check before sending says nothing was paid, and why it would have failed", async (t) => {
    const bench = await trackerBench(t);
    bench.chain.state.simulation = {
      err: { InstructionError: [0, { Custom: 6_002 }] },
      logs: [],
      units: null,
    };
    await bench.send();
    await bench.advance(0);
    const failed = latest(bench);
    assert.deepEqual(
      [failed.state, failed.done, failed.sent, failed.status, failed.problem],
      [
        "failed",
        true,
        false,
        "The transaction was not sent: it would have failed. Nothing was paid.",
        `Custom 6002 in instruction 0 of ${dummyAddress(21)}.`,
      ],
    );
    assert.deepEqual(bench.chain.sent, []);
  });

  test("in a check that could not reach the network says it was not sent, and never that it would have failed", async (t) => {
    const bench = await trackerBench(t);
    bench.chain.state.failure = (method) =>
      method === "simulate" ? new Error("every endpoint is down") : null;
    await bench.send();
    await bench.advance(0);
    const failed = latest(bench);
    assert.deepEqual(
      [failed.state, failed.done, failed.sent, failed.status, failed.problem],
      [
        "failed",
        true,
        false,
        "The transaction was not sent. Nothing was paid.",
        "The network could not be reached to check the transaction, so it was not sent. Nothing was changed; try again in a moment.",
      ],
    );
    assert.deepEqual(bench.chain.sent, []);
  });
});

describe("createTxTracker: a transaction that expired", () => {
  test("after it was sent says it can no longer land, and that nothing was changed", async (t) => {
    const bench = await trackerBench(t);
    const sending = await bench.send();
    bench.chain.state.blockHeight = 1_051n;
    await bench.advance(300);
    const expired = latest(bench);
    assert.deepEqual(
      [
        expired.state,
        expired.done,
        expired.sent,
        expired.status,
        expired.problem,
      ],
      [
        "expired",
        true,
        true,
        "The transaction ran out of time before the network took it. Nothing was changed, and it can no longer land. You can try again.",
        null,
      ],
    );
    assert.deepEqual(bench.trouble, [
      `[tx] expired: stake for ${bench.wallet.address}, signature= ` +
        `${sending.signature}, sent= true`,
    ]);
    assert.equal(bench.tracker.inFlight(bench.wallet.address), false);
  });

  test("before it was sent says it waited too long for its signature", async (t) => {
    const bench = await trackerBench(t);
    bench.chain.state.simulation = {
      err: "BlockhashNotFound",
      logs: [],
      units: null,
    };
    await bench.send();
    await bench.advance(0);
    const expired = latest(bench);
    assert.deepEqual(
      [expired.state, expired.done, expired.sent, expired.status],
      [
        "expired",
        true,
        false,
        "The transaction waited too long for its signature, so it was not sent. Nothing was changed. You can try again.",
      ],
    );
    assert.deepEqual(bench.chain.sent, []);
  });

  test("is judged by the last block the build named, while the wallet kept the blockhash", async (t) => {
    const bench = await trackerBench(t);
    await bench.send();
    /*- The prepared transaction is good up to block 1,050. */
    bench.chain.state.blockHeight = 1_050n;
    await bench.advance(1_000);
    assert.equal(latest(bench).state, "sending");
    bench.chain.state.blockHeight = 1_051n;
    await bench.advance(300);
    assert.equal(latest(bench).state, "expired");
  });

  test("is judged from the chain's tip when the wallet put in a blockhash of its own", async (t) => {
    const bench = await trackerBench(t);
    const view = bench.open();
    bench.tracker.signed(
      view.id,
      await signedAnew(bench.wallet, dummyAddress(31)),
    );
    /*- The tip is at height 900 as the transaction is checked, and a
        blockhash lasts 120 blocks here: 1,020, not the build's 1,050. */
    await bench.advance(0);
    bench.chain.state.blockHeight = 1_020n;
    await bench.advance(1_000);
    assert.equal(latest(bench).state, "sending");
    bench.chain.state.blockHeight = 1_021n;
    await bench.advance(300);
    assert.equal(latest(bench).state, "expired");
  });
});

describe("createTxTracker: telling who asked to hear of a settled transaction", () => {
  test("tells each listener the wallet, once, when its transaction lands, fails or expires", async (t) => {
    const bench = await trackerBench(t);
    const second = await testWallet(9);
    const third = await testWallet(11);
    const told: Array<string> = [];
    const alsoTold: Array<string> = [];
    bench.tracker.whenSettled((wallet) => told.push(wallet));
    bench.tracker.whenSettled((wallet) => alsoTold.push(wallet));
    const landing = await bench.send();
    bench.chainSays(landing, "confirmed");
    await bench.advance(100);
    assert.deepEqual(told, [bench.wallet.address]);
    const failingOne = await bench.send(second);
    bench.chainSays(failingOne, "confirmed", "InsufficientFundsForFee");
    await bench.advance(100);
    assert.deepEqual(told, [bench.wallet.address, second.address]);
    await bench.send(third);
    bench.chain.state.blockHeight = 1_051n;
    await bench.advance(300);
    const all = [bench.wallet.address, second.address, third.address];
    assert.deepEqual(told, all);
    /*- A block becoming final, and the watch ending, settle nothing
        anew. */
    bench.chainSays(landing, "finalized");
    await bench.advance(2_000);
    assert.deepEqual(told, all);
    assert.deepEqual(alsoTold, all);
  });

  test("tells no one of a transaction that was declined or replaced", async (t) => {
    const bench = await trackerBench(t);
    const told: Array<string> = [];
    bench.tracker.whenSettled((wallet) => told.push(wallet));
    bench.open();
    bench.tracker.declined(bench.open().id);
    await bench.advance(1_000);
    assert.deepEqual(told, []);
  });

  test("tells them before a page that waits for news can read the settled state", async (t) => {
    const bench = await trackerBench(t);
    const order: Array<string> = [];
    bench.tracker.whenSettled(() => order.push("told"));
    const sending = await bench.send();
    await bench.advance(0);
    const read = bench.tracker
      .wait(sending.id, latest(bench).version, new AbortController().signal)
      .then((view) => order.push(`read ${view.state}`));
    bench.chainSays(sending, "confirmed");
    await bench.advance(100);
    await soon(read);
    /*- The telling and the change of state are one step. So what a
        listener forgets is never served beside the settled state. */
    assert.deepEqual(order, ["told", "read landed"]);
  });
});
