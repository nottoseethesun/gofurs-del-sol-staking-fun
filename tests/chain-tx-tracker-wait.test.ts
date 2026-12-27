/**
 * Tests of the app's record of transactions
 * (`lib/chain/tx-tracker.ts`) as the page follows it: the wait for
 * news, which answers at once when there is some and is otherwise held
 * until there is; the stop that a shutdown calls, which answers every
 * wait and ends every follower; how long a transaction waits for its
 * signature; how many ended ones the record keeps; and the tracker on
 * the computer's own clock. Preparing,
 * signing and declining are tested in `chain-tx-tracker.test.ts`, and
 * what the chain makes of a transaction in
 * `chain-tx-tracker-settled.test.ts`.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { TxView } from "../lib/chain/tx-tracker.ts";
import { UserError } from "../lib/user-error.ts";
import { testWallet } from "./helpers/chain-signing.ts";
import {
  trackerBench,
  type TrackerBench,
} from "./helpers/chain-tracker-bench.ts";
import { CLOCK_START, settleAll } from "./helpers/fake-clock.ts";
import { soon } from "./helpers/rpc-fakes.ts";

/** What an id the tracker does not know is answered with. */
const FORGOTTEN =
  "The app no longer remembers this transaction. It may have been restarted. The list under Your Stakes shows what the network holds.";

/** What a transaction says that waited too long for its signature. */
const UNSIGNED =
  "The transaction waited too long for its signature, so it was not sent. Nothing was changed. You can try again.";

/**
 * A page's request that stays open.
 *
 * @returns Its signal, which never aborts.
 */
function open(): AbortSignal {
  return new AbortController().signal;
}

/**
 * Whether a wait is still held once everything that can run has run.
 *
 * @param pending - The wait.
 * @returns `true` while it has no answer.
 */
async function isHeld(pending: Promise<unknown>): Promise<boolean> {
  let answered = false;
  const note = (): void => {
    answered = true;
  };
  void pending.then(note, note);
  await settleAll();
  return !answered;
}

/**
 * Asserts the tracker does not know a transaction.
 *
 * @param bench - The bench.
 * @param id - The transaction's id.
 */
async function assertForgotten(bench: TrackerBench, id: string): Promise<void> {
  await assert.rejects(bench.tracker.wait(id, 0, open()), (error: unknown) => {
    assert.ok(error instanceof UserError);
    assert.equal(error.message, FORGOTTEN);
    assert.equal(error.status, 404);
    return true;
  });
}

/**
 * A transaction as the page would read it now.
 *
 * @param bench - The bench.
 * @param id - The transaction's id.
 * @returns Its view.
 */
function peek(bench: TrackerBench, id: string): Promise<TxView> {
  return soon(bench.tracker.wait(id, 0, open()));
}

describe("createTxTracker: the page's wait for news", () => {
  test("is answered at once when the record is newer than the version the page has", async (t) => {
    const bench = await trackerBench(t);
    const view = bench.open();
    assert.deepEqual(await soon(bench.tracker.wait(view.id, 0, open())), view);
    const declined = bench.tracker.declined(view.id);
    assert.deepEqual(
      await soon(bench.tracker.wait(view.id, 1, open())),
      declined,
    );
  });

  test("is held while the page has the newest version, and answered by the next change", async (t) => {
    const bench = await trackerBench(t);
    const view = bench.open();
    const pending = bench.tracker.wait(view.id, view.version, open());
    assert.equal(await isHeld(pending), true);
    await bench.advance(10_000);
    assert.equal(await isHeld(pending), true);
    const declined = bench.tracker.declined(view.id);
    assert.deepEqual(await soon(pending), declined);
  });

  test("misses no change made right after it asks", async (t) => {
    const bench = await trackerBench(t);
    const view = bench.open();
    /*- The comparison and the wait are one step: nothing can change
        the record between them. */
    const pending = bench.tracker.wait(view.id, view.version, open());
    const declined = bench.tracker.declined(view.id);
    assert.deepEqual(await soon(pending), declined);
  });

  test("is answered by each piece of news of a transaction on its way", async (t) => {
    const bench = await trackerBench(t);
    const view = bench.open();
    const sending = bench.tracker.signed(view.id, await bench.sign(view));
    const sent = await soon(bench.tracker.wait(view.id, 2, open()));
    assert.deepEqual(
      [sent.version, sent.status],
      [3, "Sent to the network. Waiting for it to land."],
    );
    const next = bench.tracker.wait(view.id, 3, open());
    assert.equal(await isHeld(next), true);
    bench.chainSays(sending, "confirmed");
    await bench.advance(100);
    const landed = await soon(next);
    assert.deepEqual([landed.version, landed.state], [4, "landed"]);
  });

  test("one change answers every page that waits", async (t) => {
    const bench = await trackerBench(t);
    const view = bench.open();
    const waits = [
      bench.tracker.wait(view.id, 1, open()),
      bench.tracker.wait(view.id, 1, open()),
      bench.tracker.wait(view.id, 1, open()),
    ];
    const declined = bench.tracker.declined(view.id);
    assert.deepEqual(await soon(Promise.all(waits)), [
      declined,
      declined,
      declined,
    ]);
  });

  test("a change to one transaction answers no wait on another", async (t) => {
    const bench = await trackerBench(t);
    const other = await testWallet(9);
    const mine = bench.open();
    const theirs = bench.open(other);
    const pending = bench.tracker.wait(theirs.id, 1, open());
    bench.tracker.declined(mine.id);
    assert.equal(await isHeld(pending), true);
  });

  test("is answered at once for a transaction that has ended, whatever version the page has", async (t) => {
    const bench = await trackerBench(t);
    const declined = bench.tracker.declined(bench.open().id);
    assert.deepEqual(
      await soon(bench.tracker.wait(declined.id, 99, open())),
      declined,
    );
  });

  test("is answered with the record as it is when the page goes away", async (t) => {
    const bench = await trackerBench(t);
    const view = bench.open();
    const page = new AbortController();
    const pending = bench.tracker.wait(view.id, 1, page.signal);
    assert.equal(await isHeld(pending), true);
    page.abort();
    assert.deepEqual(await soon(pending), view);
    /*- The record is as it was, and the next wait works as before. */
    const again = bench.tracker.wait(view.id, 1, open());
    const declined = bench.tracker.declined(view.id);
    assert.deepEqual(await soon(again), declined);
  });

  test("is answered with the unchanged record once the configured time is up", async (t) => {
    const bench = await trackerBench(t, { settings: { waitMs: 5 } });
    const view = bench.open();
    /*- Five milliseconds of the computer's own time. */
    assert.deepEqual(await bench.tracker.wait(view.id, 1, open()), view);
  });

  test("for a transaction the app does not know says where to look instead", async (t) => {
    const bench = await trackerBench(t);
    bench.open();
    await assertForgotten(bench, "tx-9");
  });
});

describe("createTxTracker: the stop a shutdown calls", () => {
  test("answers every wait at once, with each record as it is", async (t) => {
    const bench = await trackerBench(t);
    const other = await testWallet(9);
    const waiting = bench.open();
    const sending = await bench.send(other);
    await bench.advance(0);
    const onItsWay = await peek(bench, sending.id);
    const waits = [
      bench.tracker.wait(waiting.id, waiting.version, open()),
      bench.tracker.wait(sending.id, onItsWay.version, open()),
      bench.tracker.wait(sending.id, onItsWay.version, open()),
    ];
    assert.equal(await isHeld(Promise.race(waits)), true);
    bench.tracker.stop();
    assert.deepEqual(await soon(Promise.all(waits)), [
      waiting,
      onItsWay,
      onItsWay,
    ]);
  });

  test("ends every follower: the chain is asked nothing more, and the record stays open", async (t) => {
    const bench = await trackerBench(t);
    const sending = await bench.send();
    await bench.advance(150);
    bench.tracker.stop();
    await settleAll();
    const asked = bench.chain.asked.length;
    /*- The chain settles the transaction whether the app watches or
        not. The app, stopped, says nothing of it that it does not
        know. */
    bench.chainSays(sending, "finalized");
    await bench.advance(5_000);
    assert.equal(bench.chain.asked.length, asked);
    const view = await peek(bench, sending.id);
    assert.deepEqual([view.state, view.done], ["sending", false]);
  });

  test("says in the log of each signed transaction whether it was sent, and nothing of one that waits for its signature", async (t) => {
    const bench = await trackerBench(t);
    const [second, third] = [await testWallet(9), await testWallet(11)];
    const sent = await bench.send();
    await bench.advance(0);
    /*- The other's check is not answered before the app stops. */
    bench.chain.state.silent = (method) => method === "simulate";
    const unsent = await bench.send(second);
    bench.open(third);
    assert.deepEqual(bench.trouble, []);
    bench.tracker.stop();
    assert.deepEqual(bench.trouble, [
      "[tx] on its way as the app stops, so the wallet's own history " +
        `shows what becomes of it: stake for ${bench.wallet.address}, ` +
        `signature= ${sent.signature}`,
      "[tx] signed, and not known to be sent as the app stops, so it may " +
        `never land: stake for ${second.address}, ` +
        `signature= ${unsent.signature}`,
    ]);
  });

  test("leaves no wait held afterward", async (t) => {
    const bench = await trackerBench(t);
    const view = bench.open();
    bench.tracker.stop();
    assert.deepEqual(
      await soon(bench.tracker.wait(view.id, view.version, open())),
      view,
    );
  });
});

describe("createTxTracker: a transaction that no one signs", () => {
  test("ends as expired, unsent, once another is prepared after it has waited longer than the time configured", async (t) => {
    const bench = await trackerBench(t);
    const other = await testWallet(9);
    const left = bench.open();
    const bytes = await bench.sign(left);
    const news = bench.tracker.wait(left.id, left.version, open());
    await bench.advance(900_000);
    bench.open(other);
    /*- It has waited for exactly as long as it may. */
    assert.deepEqual(bench.tracker.latest(bench.wallet.address), left);
    await bench.advance(1);
    bench.open(other);
    assert.deepEqual(await soon(news), {
      ...left,
      state: "expired",
      version: 2,
      done: true,
      status: UNSIGNED,
      unsigned: null,
      changedAt: CLOCK_START + 900_001,
    });
    assert.ok(
      bench.lines.includes(
        "[tx] never signed, and waited for no longer: stake for " +
          `${bench.wallet.address}, id= ${left.id}`,
      ),
    );
    /*- Its signature comes too late, and is not sent. */
    assert.throws(() => bench.tracker.signed(left.id, bytes), {
      name: "UserError",
      status: 409,
      message: `This transaction is no longer waiting for a signature. ${UNSIGNED}`,
    });
    await bench.advance(1_000);
    assert.deepEqual(bench.chain.asked, []);
  });

  test("tells no one who asked to hear of settled ones: it changed nothing on the chain", async (t) => {
    const bench = await trackerBench(t);
    const other = await testWallet(9);
    const told: Array<string> = [];
    bench.tracker.whenSettled((wallet) => told.push(wallet));
    const left = bench.open();
    await bench.advance(900_001);
    bench.open(other);
    assert.equal((await peek(bench, left.id)).state, "expired");
    assert.deepEqual(told, []);
  });

  test("is another matter once it is signed: one on its way is followed for as long as it takes", async (t) => {
    const bench = await trackerBench(t, { settings: { signatureMs: 1_000 } });
    const other = await testWallet(9);
    await bench.send();
    await bench.advance(2_000);
    bench.open(other);
    assert.equal(bench.tracker.latest(bench.wallet.address)?.state, "sending");
  });
});

describe("createTxTracker: how many ended transactions it remembers", () => {
  test("forgets the oldest past the number configured, as the next one is prepared", async (t) => {
    const bench = await trackerBench(t, { settings: { remembered: 2 } });
    const first = bench.tracker.declined(bench.open().id);
    const second = bench.tracker.declined(bench.open().id);
    const third = bench.tracker.declined(bench.open().id);
    assert.deepEqual(await peek(bench, first.id), first);
    const fourth = bench.open();
    await assertForgotten(bench, first.id);
    assert.deepEqual(await peek(bench, second.id), second);
    assert.deepEqual(await peek(bench, third.id), third);
    assert.deepEqual(await peek(bench, fourth.id), fourth);
  });

  test("does not count one that can still change", async (t) => {
    const bench = await trackerBench(t, { settings: { remembered: 2 } });
    const first = bench.tracker.declined(bench.open().id);
    bench.tracker.declined(bench.open().id);
    bench.open();
    bench.open(await testWallet(9));
    assert.deepEqual(await peek(bench, first.id), first);
  });

  test("counts them whichever wallets they are for: a wallet whose latest is forgotten has none", async (t) => {
    const bench = await trackerBench(t, { settings: { remembered: 1 } });
    const second = await testWallet(9);
    const third = await testWallet(11);
    const mine = bench.tracker.declined(bench.open().id);
    const theirs = bench.tracker.declined(bench.open(second).id);
    const waiting = bench.open(third);
    await assertForgotten(bench, mine.id);
    assert.equal(bench.tracker.latest(bench.wallet.address), null);
    assert.deepEqual(bench.tracker.latest(second.address), theirs);
    assert.deepEqual(bench.tracker.latest(third.address), waiting);
  });

  test("never forgets a transaction that can still change", async (t) => {
    const bench = await trackerBench(t, { settings: { remembered: 1 } });
    const landing = await bench.send();
    bench.chainSays(landing, "confirmed");
    await bench.advance(100);
    /*- It has landed, and is watched until its block is final. The
        wallet prepares others meanwhile. */
    const ended = bench.tracker.declined(bench.open().id);
    bench.tracker.declined(bench.open().id);
    const newer = bench.open();
    await assertForgotten(bench, ended.id);
    assert.equal((await peek(bench, landing.id)).state, "landed");
    bench.chainSays(landing, "finalized");
    await bench.advance(100);
    const final = await peek(bench, landing.id);
    assert.deepEqual([final.finalized, final.done], [true, true]);
    assert.deepEqual(bench.tracker.latest(bench.wallet.address), newer);
  });
});

describe("createTxTracker: on the computer's own clock", () => {
  test("names each transaction with a name of its own, and follows one to its end", async (t) => {
    const bench = await trackerBench(t, {
      ownClock: true,
      settings: { statusMs: 1, resendMs: 1_000, finalityMs: 20, waitMs: 500 },
    });
    const other = await testWallet(9);
    const view = bench.open();
    const theirs = bench.open(other);
    const uuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
    assert.match(view.id, uuid);
    assert.match(theirs.id, uuid);
    assert.notEqual(view.id, theirs.id);
    let now = bench.tracker.signed(view.id, await bench.sign(view));
    bench.chainSays(now, "finalized");
    /*- Each wait is answered by the next change. A few changes end
        the transaction: sent, then landed in a final block. */
    for (let asks = 0; asks < 10 && !now.done; asks += 1) {
      now = await bench.tracker.wait(view.id, now.version, open());
    }
    assert.deepEqual(
      [now.state, now.finalized, now.done, now.sent],
      ["landed", true, true, true],
    );
    assert.equal(bench.chain.sent.length, 1);
  });

  test("a stop while a send is in flight ends the follower as well", async (t) => {
    const bench = await trackerBench(t, {
      ownClock: true,
      settings: { statusMs: 1, resendMs: 1_000 },
    });
    bench.chain.state.failure = (method) => {
      if (method === "send") {
        bench.tracker.stop();
      }
      return null;
    };
    const view = bench.open();
    bench.tracker.signed(view.id, await bench.sign(view));
    /*- Five status intervals of the computer's own time. */
    await new Promise((resolve) => {
      setTimeout(resolve, 5);
    });
    assert.deepEqual(bench.chain.asked, ["simulate", "send"]);
  });

  test("a stop ends the follower's wait between two reads", async (t) => {
    const bench = await trackerBench(t, {
      ownClock: true,
      settings: { statusMs: 1, resendMs: 1_000, waitMs: 500 },
    });
    const view = bench.open();
    const sending = bench.tracker.signed(view.id, await bench.sign(view));
    const sent = await bench.tracker.wait(view.id, sending.version, open());
    assert.equal(sent.sent, true);
    bench.tracker.stop();
    const asked = bench.chain.asked.length;
    /*- Five status intervals of the computer's own time. */
    await new Promise((resolve) => {
      setTimeout(resolve, 5);
    });
    assert.equal(bench.chain.asked.length, asked);
  });
});
