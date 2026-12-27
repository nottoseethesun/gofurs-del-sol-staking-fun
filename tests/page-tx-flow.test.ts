/**
 * Tests of which transaction the page follows, and of what it takes
 * for news of it (`app/staking/ui/tx-flow.ts`): an action's request,
 * the wait for news, and the transaction an overview carries.
 *
 * News reaches the page two ways, and the two cross. So the tests
 * answer the page's requests in the orders that matter, and pin that
 * an older state never takes a newer one's place, and that news of
 * another transaction is dropped. `spec/pages.pml` checks the same
 * rules in every order of events. What the wallet does is in
 * `page-tx-signing.test.ts`.
 *
 * The app, the wallet and the clock are made up
 * (`helpers/page-tx-flow.ts`).
 *
 * @module
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, mock, test } from "node:test";
import { NOT_ANSWERING } from "../lib/ui/api.ts";
import { API_PATHS } from "../lib/staking/api-paths.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import { settleAll } from "./helpers/fake-clock.ts";
import { pageLogged, troubleIn, type PageLine } from "./helpers/page-log.ts";
import {
  FLOW_WALLET,
  STAKE_BODY,
  UNSIGNED,
  flowBench,
  flowSending,
  flowTx,
  preparesStake,
} from "./helpers/page-tx-flow.ts";

/** The page's requests for a stake, and for news of it. */
const PREPARE = "POST /api/stake";
const newsAfter = (version: number, id = "tx-1"): string =>
  `GET /api/tx/${id}?after=${version}`;

/** What the page's log was given in the test that runs. */
let lines: ReadonlyArray<PageLine> = [];

beforeEach(() => {
  lines = pageLogged();
});

afterEach(() => {
  mock.restoreAll();
});

describe("preparing a transaction", () => {
  test("sends one request, however often the button is clicked", () =>
    flowBench(async (bench) => {
      assert.equal(bench.flow.held(), null);
      void bench.flow.prepare(API_PATHS.stake, STAKE_BODY);
      void bench.flow.prepare(API_PATHS.stake, STAKE_BODY);
      await settleAll();
      assert.deepEqual(bench.waiting(), [PREPARE]);
      assert.equal(bench.flow.held(), "A transaction is being prepared.");
      assert.deepEqual(bench.sent[0]?.body, STAKE_BODY);
      await bench.answer(PREPARE, flowTx());
      assert.equal(bench.sent.filter(({ line }) => line === PREPARE).length, 1);
      assert.equal(bench.flow.held(), null);
    }));

  test("brings along the order of the rpc endpoints that holds as the button is clicked", () =>
    flowBench(async (bench) => {
      bench.rank(["Two", "One"]);
      void bench.flow.prepare(API_PATHS.stake, STAKE_BODY);
      await settleAll();
      assert.deepEqual(bench.sent[0]?.body, {
        ...STAKE_BODY,
        own: { rpcOrder: ["Two", "One"] },
      });
      await bench.answer(PREPARE, flowTx());
    }));

  test("takes the transaction up and asks for the overview again, before the wallet is asked", () =>
    flowBench(async (bench) => {
      await preparesStake(bench);
      assert.deepEqual(bench.told, [
        "preparing",
        "not preparing",
        "drawn: tx-1 awaiting-signature",
        "the overview is asked again",
        "focus on the card",
        "drawn: tx-1 awaiting-signature",
        "the wallet is asked",
      ]);
      assert.equal(bench.card().local.own, true);
      assert.deepEqual(bench.waiting(), [newsAfter(1)]);
    }));

  const REFUSED = "You can stake 60 days at the least.";
  const failures = [
    {
      name: "a request the app refuses is a warning, and has the overview read again",
      status: 400,
      kind: "warning",
      after: ["the overview is asked again"],
    },
    {
      name: "a request the app failed at is an error",
      status: 502,
      kind: "error",
      after: [],
    },
  ];
  for (const { name, status, kind, after } of failures) {
    test(`${name}: in the app's own words, in the card too, and the next click is sent`, () =>
      flowBench(async (bench) => {
        void bench.flow.prepare(API_PATHS.stake, STAKE_BODY);
        await bench.answer(PREPARE, { error: REFUSED }, status);
        assert.deepEqual(bench.notice("prepare"), { kind, message: REFUSED });
        assert.deepEqual(bench.told, [
          "preparing",
          "not preparing",
          `none was prepared: ${REFUSED}`,
          "focus on the card",
          ...after,
        ]);
        assert.equal(bench.flow.held(), null);
        assert.deepEqual(troubleIn(lines), [
          `[tx] WARN the app prepared none, at /api/stake: ${REFUSED}`,
        ]);
        await preparesStake(bench);
        assert.equal(bench.notice("prepare"), null);
        assert.equal(bench.card().view?.id, "tx-1");
      }));
  }

  test("an app that does not run is told of, and nothing is taken up", () =>
    flowBench(async (bench) => {
      void bench.flow.prepare(API_PATHS.stake, STAKE_BODY);
      await bench.unreachable(PREPARE);
      assert.deepEqual(bench.notice("prepare"), {
        kind: "warning",
        message: NOT_ANSWERING,
      });
      assert.deepEqual(bench.told, [
        "preparing",
        "not preparing",
        `none was prepared: ${NOT_ANSWERING}`,
        "focus on the card",
      ]);
      assert.equal(bench.windows.length, 0);
    }));

  const others: ReadonlyArray<readonly [string, string | null]> = [
    ["another wallet", dummyAddress(31)],
    ["no wallet", null],
  ];
  for (const [name, wallet] of others) {
    test(`is not asked for once ${name} is connected, and the page says so`, () =>
      flowBench(async (bench) => {
        bench.connect(wallet);
        const before = bench.told.length;
        await bench.flow.prepare(API_PATHS.stake, STAKE_BODY);
        assert.deepEqual(bench.sent, []);
        assert.deepEqual(bench.told.slice(before), []);
        assert.equal(bench.flow.held(), null);
        assert.deepEqual(bench.notice("prepare"), {
          kind: "status",
          message:
            "The wallet changed while you were asked to confirm, so no " +
            "transaction was prepared. The header shows the wallet that is " +
            "connected now.",
        });
        assert.deepEqual(troubleIn(lines), []);
        assert.match(
          lines.at(-1)?.line ?? "",
          /^\[tx\] none is asked for, at \/api\/stake: the wallet changed /,
        );
      }));
  }

  test("for a wallet that is changed meanwhile, ends in an unsigned refusal", () =>
    flowBench(async (bench) => {
      void bench.flow.prepare(API_PATHS.stake, STAKE_BODY);
      await settleAll();
      bench.connect(dummyAddress(31));
      await bench.answer(PREPARE, flowTx());
      assert.equal(bench.windows.length, 0);
      assert.equal(bench.card().view, null);
      assert.deepEqual(bench.waiting(), ["POST /api/tx/tx-1/declined"]);
      assert.equal(bench.notice("prepare")?.kind, "status");
      assert.match(
        bench.notice("prepare")?.message ?? "",
        /^The wallet changed .* dropped unsigned\. Nothing was sent\.$/,
      );
    }));
});

describe("news of the transaction", () => {
  test("is drawn as it comes, and the next wait names the newer version", () =>
    flowBench(async (bench) => {
      await preparesStake(bench);
      await bench.answer(newsAfter(1), flowSending());
      assert.equal(bench.card().view?.state, "sending");
      assert.equal(
        bench.flow.held(),
        "A transaction is on its way. Its progress is under Your Transaction.",
      );
      await bench.pass(0);
      assert.deepEqual(bench.waiting(), [newsAfter(2)]);
    }));

  test("never takes a newer state's place when it is older", () =>
    flowBench(async (bench) => {
      await preparesStake(bench);
      const newer = flowSending({ version: 5, sent: true });
      bench.flow.learn(newer);
      const drawn = bench.told.length;
      bench.flow.learn(flowSending({ version: 4 }));
      bench.flow.learn(flowSending({ version: 5, status: "Another." }));
      await bench.answer(newsAfter(1), flowSending({ version: 2 }));
      assert.deepEqual(bench.card().view, newer);
      assert.equal(bench.told.length, drawn);
    }));

  test("that holds none is followed by a pause, not by the next request", () =>
    flowBench(async (bench) => {
      await preparesStake(bench);
      await bench.answer(newsAfter(1), flowTx());
      await bench.pass(499);
      assert.deepEqual(bench.waiting(), []);
      await bench.pass(1);
      assert.deepEqual(bench.waiting(), [newsAfter(1)]);
    }));

  test("that the app does not give is asked for again, and the card says so meanwhile", () =>
    flowBench(async (bench) => {
      await preparesStake(bench);
      await bench.unreachable(newsAfter(1));
      assert.match(
        bench.card().local.trouble ?? "",
        /^The app's server is not answering, /,
      );
      assert.match(troubleIn(lines).join("\n"), /^\[tx\] WARN no news of it: /);
      await bench.pass(2_999);
      assert.deepEqual(bench.waiting(), []);
      await bench.pass(1);
      await bench.answer(newsAfter(1), flowSending());
      assert.equal(bench.card().local.trouble, null);
      assert.equal(bench.card().view?.state, "sending");
    }));

  test("that the app has forgotten it ends the following of it", () =>
    flowBench(async (bench) => {
      await preparesStake(bench);
      await bench.answer(newsAfter(1), { error: "No such transaction." }, 404);
      assert.equal(bench.card().view, null);
      assert.equal(bench.notice("tx")?.kind, "status");
      assert.match(bench.notice("tx")?.message ?? "", /no longer remembers/);
      await bench.pass(60_000);
      assert.deepEqual(bench.waiting(), []);
    }));

  test("of one that another took the place of is dropped, and its wait ended", () =>
    flowBench(async (bench) => {
      await preparesStake(bench);
      await preparesStake(bench, flowTx({ id: "tx-2" }));
      assert.deepEqual(bench.waiting(), [newsAfter(1, "tx-2")]);
      assert.equal(
        bench.sent.find(({ line }) => line === newsAfter(1))?.signal?.aborted,
        true,
      );
      assert.equal(bench.card().view?.id, "tx-2");
    }));
});

describe("a transaction the network settled", () => {
  const ends = [
    {
      state: "landed",
      notice: { kind: "good", message: "Your stake landed." },
      trouble: 0,
    },
    {
      state: "failed",
      notice: {
        kind: "error",
        message: "It ran out of time. The pool takes no deposit.",
      },
      trouble: 1,
    },
    {
      state: "expired",
      notice: { kind: "warning", message: "It ran out of time." },
      trouble: 1,
    },
  ] as const;
  for (const { state, notice, trouble } of ends) {
    test(`is told once as it ${state}, and is waited for no more`, () =>
      flowBench(async (bench) => {
        await preparesStake(bench);
        const settled = flowSending({
          state,
          version: 3,
          done: true,
          status: "It ran out of time.",
          problem: state === "failed" ? "The pool takes no deposit." : null,
        });
        await bench.answer(newsAfter(1), settled);
        bench.flow.learn(settled);
        assert.deepEqual(bench.notice("tx"), notice);
        assert.equal(
          bench.told.filter((step) => step === `settled: tx-1 ${state}`).length,
          1,
        );
        assert.equal(troubleIn(lines).length, trouble);
        assert.equal(bench.flow.held(), null);
        await bench.pass(60_000);
        assert.deepEqual(bench.waiting(), []);
      }));
  }

  test("is told of as another page's when this page did not prepare it", () =>
    flowBench(async (bench) => {
      bench.flow.learn(flowSending());
      bench.flow.learn(flowSending({ state: "landed", version: 3 }));
      assert.deepEqual(
        bench.told.filter((step) => step.startsWith("settled")),
        ["settled: tx-1 landed, of another page"],
      );
    }));

  test("is followed on while its block is not final, and told of no second time", () =>
    flowBench(async (bench) => {
      await preparesStake(bench);
      await bench.answer(newsAfter(1), flowSending({ state: "landed" }));
      await bench.pass(0);
      const final = flowSending({
        state: "landed",
        version: 3,
        finalized: true,
        done: true,
      });
      await bench.answer(newsAfter(2), final);
      assert.deepEqual(bench.card().view, final);
      assert.equal(
        bench.told.filter((step) => step === "settled: tx-1 landed").length,
        1,
      );
    }));
});

describe("a transaction an overview carries", () => {
  test("is taken up, and its wallet is not asked until its button is pressed", () =>
    flowBench(async (bench) => {
      bench.flow.learn(flowTx());
      await settleAll();
      assert.equal(bench.card().view?.id, "tx-1");
      assert.equal(bench.card().local.own, false);
      assert.equal(bench.windows.length, 0);
      bench.flow.sign();
      await settleAll();
      assert.deepEqual(
        bench.windows.map(({ wallet, bytes }) => ({ wallet, bytes })),
        [{ wallet: FLOW_WALLET, bytes: UNSIGNED }],
      );
    }));

  test("is passed over when it is of a wallet that is not connected", () =>
    flowBench(async (bench) => {
      bench.flow.learn(flowTx({ wallet: dummyAddress(31) }));
      await settleAll();
      assert.deepEqual(bench.told, []);
      assert.deepEqual(bench.waiting(), []);
    }));

  test("that is none ends the following of one that could still change", () =>
    flowBench(async (bench) => {
      await preparesStake(bench);
      bench.flow.learn(null);
      assert.equal(bench.card().view, null);
      assert.match(bench.notice("tx")?.message ?? "", /no longer remembers/);
    }));

  test("that is none leaves one that is done in its place", () =>
    flowBench(async (bench) => {
      bench.flow.learn(null);
      assert.deepEqual(bench.told, []);
      const done = flowSending({ state: "landed", done: true });
      bench.flow.learn(done);
      bench.flow.learn(null);
      assert.deepEqual(bench.card().view, done);
      assert.equal(bench.notice("tx"), null);
    }));
});

test("a change of the wallet ends the following of the transaction", () =>
  flowBench(async (bench) => {
    await preparesStake(bench);
    bench.connect(dummyAddress(31));
    await settleAll();
    assert.equal(bench.card().view, null);
    assert.deepEqual(bench.waiting(), []);
  }));
