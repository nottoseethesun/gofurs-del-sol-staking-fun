/**
 * Tests of what the page does with its wallet
 * (`app/staking/ui/tx-flow.ts`): when it asks for a signature, and what
 * becomes of the wallet's answer.
 *
 * What the person did in the wallet always reaches the app. An approval
 * is handed over even when the page has moved on, and signed bytes that
 * could not be handed over are kept. The wallet is never asked to sign
 * the same transaction twice. Nothing of a transaction's bytes is in
 * the page's log.
 *
 * The app, the wallet and the clock are made up
 * (`helpers/page-tx-flow.ts`). What the page takes for news is in
 * `page-tx-flow.test.ts`.
 *
 * @module
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, mock, test } from "node:test";
import { elide } from "../app/staking/ui/format.ts";
import { base64Of } from "../lib/base64.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import { settleAll } from "./helpers/fake-clock.ts";
import { pageLogged, troubleIn, type PageLine } from "./helpers/page-log.ts";
import {
  FLOW_WALLET,
  SIGNED,
  UNSIGNED,
  flowBench,
  flowSending,
  flowTx,
  preparesStake,
  walletWindow,
  type FlowBench,
} from "./helpers/page-tx-flow.ts";

/** Where the page hands signed bytes over, and tells of a refusal. */
const HAND = "POST /api/tx/tx-1/signed";
const DECLINE = "POST /api/tx/tx-1/declined";

/** What a wallet throws when the person says no. */
const NO = Object.assign(new Error("User rejected the request."), {
  code: 4001,
});

/** What the page's log was given in the test that runs. */
let lines: ReadonlyArray<PageLine> = [];

beforeEach(() => {
  lines = pageLogged();
});

afterEach(() => {
  mock.restoreAll();
});

/**
 * Lists what the page sent to one path.
 *
 * @param bench - The page's handling.
 * @param at - The method and the path.
 * @returns The body of each request, in order.
 */
function sentTo(bench: FlowBench, at: string): ReadonlyArray<unknown> {
  return bench.sent.filter(({ line }) => line === at).map(({ body }) => body);
}

describe("asking the wallet to sign", () => {
  test("hands it the bytes, and the account they were prepared for", () =>
    flowBench(async (bench) => {
      await preparesStake(bench);
      const { wallet, bytes } = walletWindow(bench);
      assert.equal(wallet, FLOW_WALLET);
      assert.deepEqual(bytes, UNSIGNED);
      assert.equal(bench.card().local.prompting, true);
    }));

  test("opens no second window while the first is open", () =>
    flowBench(async (bench) => {
      await preparesStake(bench);
      bench.flow.sign();
      await settleAll();
      assert.equal(bench.windows.length, 1);
    }));

  test("does nothing where there is nothing to sign", () =>
    flowBench(async (bench) => {
      bench.flow.sign();
      bench.flow.learn(flowSending());
      bench.flow.sign();
      await settleAll();
      assert.equal(bench.windows.length, 0);
    }));
});

describe("an approval in the wallet", () => {
  test("is handed to the app at once, and the transaction is on its way", () =>
    flowBench(async (bench) => {
      await preparesStake(bench);
      await walletWindow(bench).approve();
      assert.deepEqual(sentTo(bench, HAND), [
        { transaction: base64Of(SIGNED) },
      ]);
      await bench.answer(HAND, flowSending());
      assert.equal(bench.card().view?.state, "sending");
      assert.equal(bench.card().local.prompting, false);
      assert.equal(bench.card().local.kept, false);
      assert.equal(bench.notice("sign"), null);
    }));

  test("is handed over with the order of the rpc endpoints that holds by then: the app sends it that way", () =>
    flowBench(async (bench) => {
      await preparesStake(bench);
      bench.rank(["Two", "One"]);
      await walletWindow(bench).approve();
      assert.deepEqual(sentTo(bench, HAND), [
        {
          transaction: base64Of(SIGNED),
          own: { rpcOrder: ["Two", "One"] },
        },
      ]);
      await bench.answer(HAND, flowSending());
    }));

  test("reaches the app though the page now shows another wallet", () =>
    flowBench(async (bench) => {
      await preparesStake(bench);
      bench.connect(dummyAddress(31));
      await walletWindow(bench).approve();
      assert.deepEqual(sentTo(bench, HAND), [
        { transaction: base64Of(SIGNED) },
      ]);
      assert.deepEqual(bench.notice("sign"), {
        kind: "status",
        message:
          `The transaction you approved is for the wallet ${elide(FLOW_WALLET)}, ` +
          "which this tab no longer shows. It is being sent all the same; " +
          "connect that wallet to follow it.",
      });
      await bench.answer(HAND, flowSending());
      assert.equal(bench.card().view, null);
      assert.deepEqual(sentTo(bench, DECLINE), []);
    }));
});

describe("signed bytes that the app could not be given", () => {
  /** Approves, and has the app be unreachable. */
  async function keepsBytes(bench: FlowBench): Promise<void> {
    await preparesStake(bench);
    await walletWindow(bench).approve();
    await bench.unreachable(HAND);
  }

  test("are kept, and handed over at a press, with no second signature", () =>
    flowBench(async (bench) => {
      await keepsBytes(bench);
      assert.equal(bench.card().local.kept, true);
      assert.equal(bench.notice("sign")?.kind, "warning");
      assert.match(
        bench.notice("sign")?.message ?? "",
        /Nothing is signed twice/,
      );
      bench.flow.sign();
      await settleAll();
      const signed = { transaction: base64Of(SIGNED) };
      assert.deepEqual(sentTo(bench, HAND), [signed, signed]);
      await bench.answer(HAND, flowSending());
      assert.equal(bench.windows.length, 1);
      assert.equal(bench.card().local.kept, false);
      assert.equal(bench.notice("sign"), null);
    }));

  test("are handed over once, however often the button is pressed", () =>
    flowBench(async (bench) => {
      await keepsBytes(bench);
      bench.flow.sign();
      bench.flow.sign();
      await settleAll();
      assert.equal(sentTo(bench, HAND).length, 2);
      assert.equal(bench.windows.length, 1);
    }));

  test("are let go once news says that the app has them", () =>
    flowBench(async (bench) => {
      await keepsBytes(bench);
      bench.flow.learn(flowSending());
      assert.equal(bench.card().local.kept, false);
      bench.flow.sign();
      await settleAll();
      assert.equal(sentTo(bench, HAND).length, 1);
    }));

  const forgetting: ReadonlyArray<
    readonly [string, (bench: FlowBench) => Promise<void>]
  > = [
    [
      "in answer to the bytes",
      async (bench) => {
        bench.flow.sign();
        await settleAll();
        await bench.answer(HAND, { error: "No such transaction." }, 404);
      },
    ],
    [
      "in answer to the wait for news",
      (bench) =>
        bench.answer(
          "GET /api/tx/tx-1?after=1",
          { error: "No such transaction." },
          404,
        ),
    ],
    [
      "by an overview that carries none",
      async (bench) => {
        bench.flow.learn(null);
        await settleAll();
      },
    ],
  ];
  for (const [how, forget] of forgetting) {
    test(`are let go when the app was started again, as it says ${how}: the person is told what to look at before starting anew`, () =>
      flowBench(async (bench) => {
        await keepsBytes(bench);
        await forget(bench);
        assert.equal(bench.card().view, null);
        assert.equal(bench.notice("sign"), null);
        assert.deepEqual(bench.notice("tx"), {
          kind: "warning",
          message:
            "The app was started again, and no longer knows the transaction " +
            "you signed. This tab lets it go, and nothing more is sent. If " +
            "Your Stakes shows no change in the next two minutes, nothing " +
            "came of it, and you can start again.",
        });
        bench.flow.sign();
        await bench.pass(60_000);
        assert.deepEqual(bench.waiting(), []);
        assert.equal(bench.windows.length, 1);
      }));
  }

  test("are let go when the app refuses them, with its reason", () =>
    flowBench(async (bench) => {
      await preparesStake(bench);
      await walletWindow(bench).approve();
      const error = "The wallet changed the transaction, so it was not sent.";
      await bench.answer(HAND, { error }, 400);
      assert.equal(bench.card().local.kept, false);
      assert.deepEqual(bench.notice("sign"), {
        kind: "warning",
        message: error,
      });
      bench.flow.sign();
      await settleAll();
      assert.equal(bench.windows.length, 2);
    }));
});

test("an approval of a transaction that the app has forgotten meanwhile says so, and nothing of another wallet", () =>
  flowBench(async (bench) => {
    await preparesStake(bench);
    bench.flow.learn(null);
    await walletWindow(bench).approve();
    assert.equal(bench.notice("sign"), null);
    const error = "The app no longer remembers this transaction.";
    await bench.answer(HAND, { error }, 404);
    assert.deepEqual(bench.notice("sign"), { kind: "warning", message: error });
  }));

describe("a wallet that did not sign", () => {
  test("because the person said no: the app is told, and the page says so", () =>
    flowBench(async (bench) => {
      await preparesStake(bench);
      await walletWindow(bench).refuse(NO);
      assert.deepEqual(bench.notice("sign"), {
        kind: "status",
        message:
          "You declined the transaction in your wallet. Nothing was sent.",
      });
      assert.deepEqual(sentTo(bench, DECLINE), [{}]);
      const declined = flowTx({
        state: "declined",
        version: 2,
        done: true,
        unsigned: null,
      });
      await bench.answer(DECLINE, declined);
      assert.deepEqual(bench.card().view, declined);
      assert.deepEqual(troubleIn(lines), []);
    }));

  for (const reason of ["The wallet is locked.", "The wallet is locked"]) {
    test(`for another reason, "${reason}": the card says why, and it can be asked again`, () =>
      flowBench(async (bench) => {
        await preparesStake(bench);
        await walletWindow(bench).refuse(new Error(reason));
        assert.deepEqual(sentTo(bench, DECLINE), []);
        const { prompting, trouble } = bench.card().local;
        assert.equal(prompting, false);
        assert.equal(
          trouble,
          "Your wallet did not sign: The wallet is locked. Nothing was " +
            "sent. Press Sign in Your Wallet to try again, or cancel it.",
        );
        assert.equal(bench.notice("sign"), null);
        bench.flow.sign();
        await settleAll();
        assert.equal(bench.windows.length, 2);
        assert.equal(bench.card().local.trouble, null);
      }));
  }

  test("what the card does not show any more: a notice says why", () =>
    flowBench(async (bench) => {
      await preparesStake(bench);
      bench.flow.walletChanged();
      await walletWindow(bench).refuse(new Error("The wallet is locked."));
      assert.deepEqual(bench.notice("sign"), {
        kind: "warning",
        message:
          "Your wallet did not sign: The wallet is locked. Nothing was sent.",
      });
    }));
});

describe("canceling on the page", () => {
  test("declines a transaction that waits for its signature", () =>
    flowBench(async (bench) => {
      await preparesStake(bench);
      bench.flow.cancel();
      await settleAll();
      assert.deepEqual(sentTo(bench, DECLINE), [{}]);
    }));

  test("leaves one that is on its way alone, and does nothing without one", () =>
    flowBench(async (bench) => {
      bench.flow.cancel();
      bench.flow.learn(flowSending());
      bench.flow.cancel();
      await settleAll();
      assert.deepEqual(sentTo(bench, DECLINE), []);
    }));

  test("that the app could not be told of leaves it unsigned, with a line in the log", () =>
    flowBench(async (bench) => {
      await preparesStake(bench);
      bench.flow.cancel();
      await settleAll();
      await bench.unreachable(DECLINE);
      assert.equal(bench.card().view?.state, "awaiting-signature");
      assert.match(
        troubleIn(lines).join("\n"),
        /^\[tx\] WARN the app was not told that transaction tx-1 was declined: /,
      );
    }));
});

test("the page's log names each step, and holds nothing of the bytes", () =>
  flowBench(async (bench) => {
    await preparesStake(bench);
    await walletWindow(bench).approve();
    await bench.unreachable(HAND);
    bench.flow.sign();
    await settleAll();
    await bench.answer(HAND, flowSending());
    const logged = lines.map(({ line }) => line);
    const steps = logged
      .filter((line) => line.startsWith("[tx]"))
      .map((line) => /^\[tx\] ([^:,]+)/.exec(line)?.[1]);
    assert.deepEqual(steps, [
      "the app is asked to prepare one",
      "prepared",
      "the wallet is asked to sign",
      "signed in the wallet",
      "WARN the signed transaction tx-1 is kept on this page",
      "sending",
    ]);
    const whole = JSON.stringify(lines);
    assert.ok(!whole.includes(base64Of(UNSIGNED)), whole);
    assert.ok(!whole.includes(base64Of(SIGNED)), whole);
  }));
