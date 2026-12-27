/**
 * Tests of the app's record of transactions
 * (`lib/chain/tx-tracker.ts`): preparing one, taking its signed bytes,
 * and a person's "no" before it is signed. The rules they hold the
 * tracker to, which `spec/transaction.pml` states: a wallet has one
 * transaction on its way at most; only a transaction that waits for
 * its signature is signed, declined or replaced; the same signed bytes
 * start one follower only; and a transaction that has ended stays as
 * it ended. What the chain makes of a sent transaction is tested in
 * `chain-tx-tracker-settled.test.ts`, and the page's wait for news in
 * `chain-tx-tracker-wait.test.ts`.
 *
 * The chain is one held in memory, the clock one each test moves, and
 * each transaction is signed while the test runs.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { getBase58Decoder } from "@solana/kit";
import { IN_FLIGHT, type TxView } from "../lib/chain/tx-tracker.ts";
import { UserError } from "../lib/user-error.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import { signedBytes, testWallet } from "./helpers/chain-signing.ts";
import {
  builtFor,
  plannedFor,
  signedAnew,
  summaryOf,
  trackerBench,
  type TrackerBench,
} from "./helpers/chain-tracker-bench.ts";
import { CLOCK_START } from "./helpers/fake-clock.ts";
import { soon } from "./helpers/rpc-fakes.ts";

/** What an id the tracker does not know is answered with. */
const FORGOTTEN =
  "The app no longer remembers this transaction. It may have been restarted. The list under Your Stakes shows what the network holds.";

/** What a transaction that no longer waits for its signature opens with. */
const NOT_WAITING = "This transaction is no longer waiting for a signature.";

/** What a replaced transaction says. */
const REPLACED =
  "A newer transaction was prepared in this one's place. Nothing was sent.";

/** What a declined transaction says. */
const DECLINED =
  "The transaction was canceled before it was signed. Nothing was sent.";

/**
 * Asserts a call is refused with a message for the person.
 *
 * @param act - The call.
 * @param status - The HTTP status that reports the refusal.
 * @param message - The whole message.
 */
function assertRefused(
  act: () => unknown,
  status: number,
  message: string,
): void {
  assert.throws(act, (error: unknown) => {
    assert.ok(error instanceof UserError);
    assert.equal(error.message, message);
    assert.equal(error.status, status);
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
  return soon(bench.tracker.wait(id, 0, new AbortController().signal));
}

describe("createTxTracker: a prepared transaction", () => {
  test("is registered as waiting for its signature, with the bytes for the wallet", async (t) => {
    const bench = await trackerBench(t);
    await bench.advance(1_500);
    const view = bench.open();
    assert.deepEqual(view, {
      id: "tx-1",
      kind: "stake",
      wallet: bench.wallet.address,
      state: "awaiting-signature",
      version: 1,
      done: false,
      signature: null,
      sent: false,
      finalized: false,
      status:
        "Waiting for your wallet: review the transaction there, then approve it.",
      problem: null,
      reachable: true,
      summary: summaryOf("stake"),
      feeLamports: "5015",
      unsigned: builtFor(bench.wallet.address).wire,
      changedAt: CLOCK_START + 1_500,
    });
    assert.deepEqual(bench.chain.asked, []);
  });

  test("says what kind it is, and each gets a name of its own", async (t) => {
    const bench = await trackerBench(t);
    const other = await testWallet(9);
    const claim = bench.open(bench.wallet, "claim");
    const unstake = bench.open(other, "unstake");
    assert.deepEqual(
      [claim.id, claim.kind, claim.summary.lockupSeconds],
      ["tx-1", "claim", null],
    );
    assert.deepEqual([unstake.id, unstake.kind], ["tx-2", "unstake"]);
  });

  test("is the wallet's latest, and is not on its way before it is signed", async (t) => {
    const bench = await trackerBench(t);
    const other = await testWallet(9);
    assert.equal(bench.tracker.latest(bench.wallet.address), null);
    const view = bench.open();
    assert.deepEqual(bench.tracker.latest(bench.wallet.address), view);
    assert.equal(bench.tracker.inFlight(bench.wallet.address), false);
    assert.equal(bench.tracker.latest(other.address), null);
    assert.equal(bench.tracker.inFlight(other.address), false);
  });

  test("takes the place of the wallet's waiting one, which can never be sent", async (t) => {
    const bench = await trackerBench(t);
    const first = bench.open();
    const bytes = await bench.sign(first);
    await bench.advance(700);
    const second = bench.open();
    assert.deepEqual(bench.tracker.latest(bench.wallet.address), second);
    assert.deepEqual(await peek(bench, first.id), {
      ...first,
      state: "replaced",
      version: 2,
      done: true,
      status: REPLACED,
      unsigned: null,
      changedAt: CLOCK_START + 700,
    });
    assertRefused(
      () => bench.tracker.signed(first.id, bytes),
      409,
      `${NOT_WAITING} ${REPLACED}`,
    );
    await bench.advance(1_000);
    assert.deepEqual(bench.chain.asked, []);
    assert.equal(second.state, "awaiting-signature");
  });

  test("leaves another wallet's waiting transaction as it is", async (t) => {
    const bench = await trackerBench(t);
    const other = await testWallet(9);
    const mine = bench.open();
    const theirs = bench.open(other);
    assert.deepEqual(await peek(bench, mine.id), mine);
    assert.deepEqual(bench.tracker.latest(other.address), theirs);
  });

  test("is refused while the wallet has a transaction on its way, and nothing is registered", async (t) => {
    const bench = await trackerBench(t);
    const sending = await bench.send();
    assert.equal(
      IN_FLIGHT,
      "This wallet has a transaction on its way. Wait for it to finish; its progress is shown under Your Transaction.",
    );
    assertRefused(() => bench.open(), 409, IN_FLIGHT);
    await bench.advance(250);
    assertRefused(() => bench.open(), 409, IN_FLIGHT);
    const latest = bench.tracker.latest(bench.wallet.address);
    assert.deepEqual([latest?.id, latest?.state], [sending.id, "sending"]);
    assert.equal(bench.tracker.inFlight(bench.wallet.address), true);
  });

  test("is taken from another wallet while this one's is on its way", async (t) => {
    const bench = await trackerBench(t);
    const other = await testWallet(9);
    await bench.send();
    const theirs = bench.open(other);
    assert.equal(theirs.state, "awaiting-signature");
    assert.equal(bench.tracker.inFlight(other.address), false);
  });

  test("is taken again once the wallet's last one has settled", async (t) => {
    const bench = await trackerBench(t);
    const sending = await bench.send();
    bench.chainSays(sending, "confirmed");
    await bench.advance(100);
    assert.equal(bench.tracker.inFlight(bench.wallet.address), false);
    const next = bench.open();
    assert.equal(next.state, "awaiting-signature");
    assert.deepEqual(bench.tracker.latest(bench.wallet.address), next);
    /*- The one that landed is not replaced: it stays as it ended. */
    assert.equal((await peek(bench, sending.id)).state, "landed");
  });
});

describe("createTxTracker: the signed bytes", () => {
  test("put the transaction on its way, under its signature", async (t) => {
    const bench = await trackerBench(t);
    const view = bench.open();
    const bytes = await bench.sign(view);
    await bench.advance(400);
    const sending = bench.tracker.signed(view.id, bytes);
    /*- A transaction's bytes open with the number of signatures, then
        the payer's own, 64 bytes long. */
    assert.deepEqual(sending, {
      ...view,
      state: "sending",
      version: 2,
      signature: getBase58Decoder().decode(bytes.subarray(1, 65)),
      status: "Checking the signed transaction before it is sent.",
      unsigned: null,
      changedAt: CLOCK_START + 400,
    });
    assert.equal(bench.tracker.inFlight(bench.wallet.address), true);
    assert.deepEqual(bench.tracker.latest(bench.wallet.address), sending);
  });

  test("are handed to the network only after the transaction is on its way, and has passed the signed check", async (t) => {
    const bench = await trackerBench(t);
    const view = bench.open();
    const bytes = await bench.sign(view);
    const wire = Buffer.from(bytes).toString("base64");
    const during: Array<readonly [string, string | undefined, boolean]> = [];
    bench.chain.state.failure = (method) => {
      during.push([
        method,
        bench.tracker.latest(bench.wallet.address)?.state,
        bench.tracker.inFlight(bench.wallet.address),
      ]);
      return null;
    };
    bench.tracker.signed(view.id, bytes);
    await bench.advance(0);
    assert.deepEqual(during, [
      ["simulate", "sending", true],
      ["send", "sending", true],
    ]);
    assert.deepEqual(bench.chain.simulated, [{ wire, mode: "signed" }]);
    assert.deepEqual(bench.chain.sent, [wire]);
  });

  test("are followed in the order of the rpc endpoints that came with them, with every order held to the slot the app has seen", async (t) => {
    const bench = await trackerBench(t);
    const view = bench.open();
    const bytes = await bench.sign(view);
    const { used, raised, underWay } = bench.orders;
    assert.deepEqual([used, raised], [[], []]);
    bench.tracker.signed(view.id, bytes, ["Two", "One"]);
    assert.deepEqual(used, [["Two", "One"]]);
    /*- Raised in the same step, before the follower was at work: an
        endpoint that is behind would not know the blockhash. */
    assert.deepEqual(raised, [0]);
    assert.equal(underWay(), 1);
    bench.tracker.signed(view.id, bytes, ["One", "Two"]);
    assert.deepEqual(used, [["Two", "One"]]);
    assert.deepEqual(raised, [0]);
  });

  test("that are not the prepared transaction are refused, and nothing is checked or sent", async (t) => {
    const bench = await trackerBench(t);
    const view = bench.open();
    const [first, second] = plannedFor(bench.wallet.address);
    assert.ok(first !== undefined && second !== undefined);
    const changed = await signedBytes(bench.wallet, [
      { ...first, data: Uint8Array.of(1, 2, 4) },
      second,
    ]);
    assertRefused(
      () => bench.tracker.signed(view.id, changed),
      422,
      "The wallet returned a different transaction from the one that was prepared. Nothing was sent.",
    );
    assertRefused(
      () => bench.tracker.signed(view.id, new Uint8Array(100).fill(255)),
      422,
      "The wallet returned something that is not a transaction. Nothing was sent.",
    );
    await bench.advance(1_000);
    assert.deepEqual(bench.chain.asked, []);
    /*- The transaction still waits, and the wallet can sign it yet. */
    assert.deepEqual(bench.tracker.latest(bench.wallet.address), view);
    const sending = bench.tracker.signed(view.id, await bench.sign(view));
    assert.equal(sending.state, "sending");
  });

  test("signed by another wallet than the one it was prepared for are refused", async (t) => {
    const bench = await trackerBench(t);
    const other = await testWallet(9);
    const view = bench.open();
    const theirs = await signedBytes(other, plannedFor(other.address));
    assertRefused(
      () => bench.tracker.signed(view.id, theirs),
      422,
      "The wallet signed with another account than the one connected. Nothing was sent.",
    );
    assert.deepEqual(bench.tracker.latest(bench.wallet.address), view);
  });

  test("with a made-up signature are refused, and do not stand in the way of the wallet's own", async (t) => {
    const bench = await trackerBench(t);
    const view = bench.open();
    const bytes = await bench.sign(view);
    /*- The payer's signature is the first thing after its count. */
    const madeUp = Uint8Array.from(bytes).fill(7, 1, 65);
    assertRefused(
      () => bench.tracker.signed(view.id, madeUp),
      422,
      "The signature on the transaction is not the wallet's. Nothing was sent.",
    );
    assert.deepEqual(bench.tracker.latest(bench.wallet.address), view);
    assert.equal(bench.tracker.signed(view.id, bytes).state, "sending");
  });

  test("arriving a second time start no second follower, and get the same answer", async (t) => {
    const bench = await trackerBench(t);
    const view = bench.open();
    const bytes = await bench.sign(view);
    const first = bench.tracker.signed(view.id, bytes);
    assert.deepEqual(bench.tracker.signed(view.id, bytes), first);
    await bench.advance(0);
    assert.deepEqual(
      bench.tracker.signed(view.id, bytes),
      bench.tracker.latest(bench.wallet.address),
    );
    /*- One follower checks once, and sends at the start and again
        after each resend interval of 300 milliseconds. */
    await bench.advance(300);
    assert.equal(bench.chain.simulated.length, 1);
    assert.equal(bench.chain.sent.length, 2);
  });

  test("arriving again after the transaction has settled get the settled answer", async (t) => {
    const bench = await trackerBench(t);
    const view = bench.open();
    const bytes = await bench.sign(view);
    const sending = bench.tracker.signed(view.id, bytes);
    bench.chainSays(sending, "finalized");
    await bench.advance(100);
    const settled = bench.tracker.signed(view.id, bytes);
    assert.equal(settled.state, "landed");
    assert.deepEqual(settled, bench.tracker.latest(bench.wallet.address));
    await bench.advance(1_000);
    assert.equal(bench.chain.simulated.length, 1);
    assert.equal(bench.chain.sent.length, 1);
  });

  test("of another signing are refused once the transaction is on its way", async (t) => {
    const bench = await trackerBench(t);
    const view = bench.open();
    const bytes = await bench.sign(view);
    const anew = await signedAnew(bench.wallet, dummyAddress(31));
    bench.tracker.signed(view.id, bytes);
    assertRefused(
      () => bench.tracker.signed(view.id, anew),
      409,
      `${NOT_WAITING} Checking the signed transaction before it is sent.`,
    );
    await bench.advance(0);
    assertRefused(
      () => bench.tracker.signed(view.id, anew),
      409,
      `${NOT_WAITING} Sent to the network. Waiting for it to land.`,
    );
    assert.equal(bench.chain.simulated.length, 1);
    assert.equal(bench.chain.sent.length, 1);
  });

  test("with a blockhash of the wallet's own are taken, and followed from the chain's tip", async (t) => {
    const bench = await trackerBench(t);
    const view = bench.open();
    const anew = await signedAnew(bench.wallet, dummyAddress(31));
    const sending = bench.tracker.signed(view.id, anew);
    assert.equal(sending.state, "sending");
    await bench.advance(0);
    /*- The app does not know the last block of a blockhash it did not
        choose. So it reads the chain's tip, and counts from there. The
        send still comes last, after the check. */
    const { asked } = bench.chain;
    assert.deepEqual([...asked].sort(), ["send", "simulate", "tip"]);
    assert.equal(asked.at(-1), "send");
  });

  test("for a transaction the app does not know are answered with where to look", async (t) => {
    const bench = await trackerBench(t);
    const view = bench.open();
    const bytes = await bench.sign(view);
    assertRefused(() => bench.tracker.signed("tx-9", bytes), 404, FORGOTTEN);
    assertRefused(() => bench.tracker.declined("tx-9"), 404, FORGOTTEN);
    assert.deepEqual(bench.chain.asked, []);
  });
});

describe("createTxTracker: a no before the signature", () => {
  test("ends a waiting transaction as declined, and nothing is sent", async (t) => {
    const bench = await trackerBench(t);
    const view = bench.open();
    await bench.advance(250);
    const declined = bench.tracker.declined(view.id);
    assert.deepEqual(declined, {
      ...view,
      state: "declined",
      version: 2,
      done: true,
      status: DECLINED,
      unsigned: null,
      changedAt: CLOCK_START + 250,
    });
    await bench.advance(1_000);
    assert.deepEqual(bench.chain.asked, []);
    assert.equal(bench.tracker.inFlight(bench.wallet.address), false);
  });

  test("means the transaction can no longer be signed", async (t) => {
    const bench = await trackerBench(t);
    const view = bench.open();
    const bytes = await bench.sign(view);
    bench.tracker.declined(view.id);
    assertRefused(
      () => bench.tracker.signed(view.id, bytes),
      409,
      `${NOT_WAITING} ${DECLINED}`,
    );
    await bench.advance(1_000);
    assert.deepEqual(bench.chain.asked, []);
  });

  test("arriving late cannot undo a transaction that is on its way", async (t) => {
    const bench = await trackerBench(t);
    const view = bench.open();
    const bytes = await bench.sign(view);
    const sending = bench.tracker.signed(view.id, bytes);
    assert.deepEqual(bench.tracker.declined(sending.id), sending);
    await bench.advance(0);
    const sent = bench.tracker.declined(sending.id);
    assert.deepEqual(
      [sent.state, sent.sent, sent.done],
      ["sending", true, false],
    );
    assert.equal(bench.tracker.inFlight(bench.wallet.address), true);
    /*- The follower goes on, and the chain settles it. */
    bench.chainSays(sending, "finalized");
    await bench.advance(100);
    assert.equal(bench.tracker.declined(sending.id).state, "landed");
  });

  test("said twice is one end", async (t) => {
    const bench = await trackerBench(t);
    const view = bench.open();
    const declined = bench.tracker.declined(view.id);
    await bench.advance(500);
    assert.deepEqual(bench.tracker.declined(view.id), declined);
  });
});

describe("createTxTracker: a transaction that has ended stays as it ended", () => {
  /** Each way a transaction ends, and how a test brings it about. */
  const ENDS: ReadonlyArray<
    readonly [string, (bench: TrackerBench) => Promise<string>]
  > = [
    [
      "declined",
      (bench) => Promise.resolve(bench.tracker.declined(bench.open().id).id),
    ],
    [
      "replaced",
      (bench) => {
        const { id } = bench.open();
        bench.open();
        return Promise.resolve(id);
      },
    ],
    [
      "landed",
      async (bench) => {
        const sending = await bench.send();
        bench.chainSays(sending, "finalized");
        await bench.advance(100);
        return sending.id;
      },
    ],
    [
      "failed",
      async (bench) => {
        const sending = await bench.send();
        bench.chainSays(sending, "confirmed", "InsufficientFundsForFee");
        await bench.advance(100);
        return sending.id;
      },
    ],
    [
      "expired",
      async (bench) => {
        const sending = await bench.send();
        bench.chain.state.blockHeight = 1_051n;
        await bench.advance(300);
        return sending.id;
      },
    ],
  ];

  for (const [state, end] of ENDS) {
    test(`${state}: no late "declined", no other signature and no newer transaction changes it`, async (t) => {
      const bench = await trackerBench(t);
      const ended = await peek(bench, await end(bench));
      assert.equal(ended.state, state);
      assert.equal(ended.done, true);
      assert.deepEqual(bench.tracker.declined(ended.id), ended);
      const anew = await signedAnew(bench.wallet, dummyAddress(31));
      assertRefused(
        () => bench.tracker.signed(ended.id, anew),
        409,
        `${NOT_WAITING} ${ended.status}`,
      );
      const asked = bench.chain.asked.length;
      const newer = bench.open();
      bench.tracker.declined(newer.id);
      await bench.advance(5_000);
      assert.deepEqual(await peek(bench, ended.id), ended);
      assert.equal(bench.chain.asked.length, asked);
    });
  }
});
