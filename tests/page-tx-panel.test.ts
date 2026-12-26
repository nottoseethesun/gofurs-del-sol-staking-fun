/**
 * Tests of what the card "Your transaction" works out before it draws
 * (`app/staking/ui/tx-panel.ts`): how far a transaction has got, as
 * the state of each of its five steps, and what it does, in a line.
 *
 * The five steps are Prepared, Signed, Sent, Confirmed and Final. A
 * transaction that goes well passes them in order. One that stops
 * shows the step it stopped at, with every step before it done and
 * none after it begun. Each expected row of states is written out
 * from that rule, for every state the server names.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { tokenMarks } from "../app/staking/ui/marks.ts";
import { stepStates, whatItDoes } from "../app/staking/ui/tx-panel.ts";
import type { TxState } from "../lib/chain/tx-tracker.ts";
import type { PlannedAmount, TxSummary } from "../lib/staking/plan.ts";
import { pageTx } from "./helpers/page-views.ts";

/** How many seconds a day has. */
const DAY = 86_400;

/** The space between a number and its token, which never breaks. */
const TIED = "\u00a0";

/** Every state the server names for a transaction. */
const STATES: ReadonlyArray<TxState> = [
  "awaiting-signature",
  "sending",
  "landed",
  "failed",
  "expired",
  "declined",
  "replaced",
];

/**
 * Makes up an amount of the staked token.
 *
 * @param amount - The amount, in the token's smallest unit.
 * @returns The amount, as a plan names it.
 */
function gofurs(amount: string): PlannedAmount {
  return { symbol: "GOFURS", decimals: 6, amount };
}

/**
 * Makes up an amount of SOL.
 *
 * @param amount - The amount, in lamports.
 * @returns The amount, as a plan names it.
 */
function sol(amount: string): PlannedAmount {
  return { symbol: "SOL", decimals: 9, amount };
}

/**
 * Makes up what a transaction does.
 *
 * @param changes - The fields a test sets itself.
 * @returns A claim for the wallet's first stake, which pays nothing.
 */
function summaryOf(changes: Partial<TxSummary>): TxSummary {
  return {
    kind: "claim",
    nonce: 0,
    tokens: null,
    stakeTokens: null,
    rewards: [],
    lockupSeconds: null,
    unwraps: false,
    ...changes,
  };
}

/**
 * Writes what a transaction does as the line a person reads.
 *
 * @param changes - What the transaction does.
 * @returns The line, with the staked token's mark as text.
 */
function lineOf(changes: Partial<TxSummary>): string {
  const marks = tokenMarks("$gofurs", "$gofurs");
  marks.setToken({ symbol: "GOFURS", decimals: 6 });
  return marks.text(...whatItDoes(pageTx(summaryOf(changes))));
}

/**
 * Works out the steps of a transaction in one state.
 *
 * @param state - The state.
 * @param sent - Whether it was handed to the network.
 * @param finalized - Whether its block is final.
 * @param done - Whether nothing more is to come: once the block is
 *   final, unless a test says otherwise.
 * @returns The state of Prepared, Signed, Sent, Confirmed and Final.
 */
function steps(
  state: TxState,
  sent = false,
  finalized = false,
  done = finalized,
): ReadonlyArray<string> {
  return stepStates({ state, sent, finalized, done });
}

describe("stepStates", () => {
  test("shows a prepared transaction waiting at Signed", () => {
    assert.deepEqual(steps("awaiting-signature"), [
      "done",
      "current",
      "todo",
      "todo",
      "todo",
    ]);
  });

  test("shows a signed transaction at Sent until the network has it", () => {
    assert.deepEqual(steps("sending"), [
      "done",
      "done",
      "current",
      "todo",
      "todo",
    ]);
  });

  test("shows a sent transaction at Confirmed", () => {
    assert.deepEqual(steps("sending", true), [
      "done",
      "done",
      "done",
      "current",
      "todo",
    ]);
  });

  test("shows a landed transaction at Final until its block is final", () => {
    assert.deepEqual(steps("landed", true), [
      "done",
      "done",
      "done",
      "done",
      "current",
    ]);
  });

  test("waits at no step once a landed transaction is watched no longer", () => {
    assert.deepEqual(steps("landed", true, false, true), [
      "done",
      "done",
      "done",
      "done",
      "todo",
    ]);
  });

  test("shows every step done once the block is final", () => {
    assert.deepEqual(steps("landed", true, true), [
      "done",
      "done",
      "done",
      "done",
      "done",
    ]);
  });

  for (const state of ["failed", "expired"] as const) {
    test(`stops a transaction that ${state} before it was sent at Sent`, () => {
      assert.deepEqual(steps(state), [
        "done",
        "done",
        "stopped",
        "todo",
        "todo",
      ]);
    });

    test(`stops a transaction that ${state} after it was sent at Confirmed`, () => {
      assert.deepEqual(steps(state, true), [
        "done",
        "done",
        "done",
        "stopped",
        "todo",
      ]);
    });
  }

  for (const state of ["declined", "replaced"] as const) {
    test(`stops a transaction that was ${state} at Signed`, () => {
      assert.deepEqual(steps(state), [
        "done",
        "stopped",
        "todo",
        "todo",
        "todo",
      ]);
    });
  }

  test("gives five steps in every state: the done ones first, then at most one in hand or stopped", () => {
    for (const state of STATES) {
      for (const sent of [false, true]) {
        for (const finalized of [false, true]) {
          const row = steps(state, sent, finalized).join(" ");
          assert.match(
            row,
            /^done( done)*( current| stopped)?( todo)*$/,
            `${state}, sent ${sent}, final ${finalized}: ${row}`,
          );
          assert.equal(row.split(" ").length, 5, row);
        }
      }
    }
  });

  test("never shows a step in hand once nothing can change", () => {
    for (const state of [
      "failed",
      "expired",
      "declined",
      "replaced",
    ] as const) {
      for (const sent of [false, true]) {
        assert.ok(!steps(state, sent).includes("current"), state);
        assert.ok(steps(state, sent).includes("stopped"), state);
      }
    }
  });
});

describe("whatItDoes", () => {
  test("says what a stake stakes, for how long, and which stake it becomes", () => {
    const tokens = gofurs("1000000000");
    const summary = summaryOf({
      kind: "stake",
      nonce: 2,
      tokens,
      lockupSeconds: 365 * DAY,
    });
    assert.deepEqual(whatItDoes(pageTx(summary)), [
      "Stake ",
      { amount: "1000000000", token: tokens },
      " for 365 days",
      ", as stake 3.",
    ]);
    assert.equal(
      lineOf(summary),
      `Stake $gofurs${TIED}1,000 for 365 days, as stake 3.`,
    );
  });

  test("numbers the wallet's first stake 1, and writes one day as a day", () => {
    const line = lineOf({
      kind: "stake",
      tokens: gofurs("1500250000"),
      lockupSeconds: DAY,
    });
    assert.equal(line, `Stake $gofurs${TIED}1,500.25 for 1 day, as stake 1.`);
  });

  test("lists the rewards a claim pays, each in its own token", () => {
    assert.equal(
      lineOf({ rewards: [gofurs("7000000"), sol("420")] }),
      `Claim the rewards of stake 1: $gofurs${TIED}7 and 0.00000042${TIED}SOL.`,
    );
  });

  test("leaves out a reward of nothing", () => {
    assert.equal(
      lineOf({ nonce: 6, rewards: [gofurs("0"), sol("420")] }),
      `Claim the rewards of stake 7: 0.00000042${TIED}SOL.`,
    );
  });

  test("names no amount for a claim that counted no reward", () => {
    assert.equal(lineOf({}), "Claim the rewards of stake 1.");
    assert.equal(
      lineOf({ rewards: [gofurs("0"), sol("0")] }),
      "Claim the rewards of stake 1.",
    );
  });

  test("says that wrapped SOL arrives as SOL when the transaction unwraps it", () => {
    assert.equal(
      lineOf({ rewards: [sol("27400000")], unwraps: true }),
      `Claim the rewards of stake 1: 0.0274${TIED}SOL. Wrapped SOL arrives as SOL.`,
    );
    assert.equal(
      lineOf({ unwraps: true }),
      "Claim the rewards of stake 1. Wrapped SOL arrives as SOL.",
    );
  });

  test("says what an unstake gives back", () => {
    assert.equal(
      lineOf({ kind: "unstake", nonce: 4, tokens: gofurs("1500000000") }),
      `Unstake stake 5: $gofurs${TIED}1,500 back.`,
    );
  });

  test("adds the rewards an unstake pays, and leaves out those of nothing", () => {
    assert.equal(
      lineOf({
        kind: "unstake",
        nonce: 4,
        tokens: gofurs("1500000000"),
        rewards: [gofurs("7000000"), sol("0")],
      }),
      `Unstake stake 5: $gofurs${TIED}1,500 back, with $gofurs${TIED}7.`,
    );
  });

  test("joins an unstake's rewards with and, and says when SOL is unwrapped", () => {
    assert.equal(
      lineOf({
        kind: "unstake",
        tokens: gofurs("1"),
        rewards: [gofurs("7000000"), sol("420")],
        unwraps: true,
      }),
      `Unstake stake 1: $gofurs${TIED}0.000001 back, with $gofurs${TIED}7 and 0.00000042${TIED}SOL. Wrapped SOL arrives as SOL.`,
    );
  });

  test("says the same of a transaction in whatever state it is", () => {
    const summary = summaryOf({ rewards: [sol("420")] });
    const lines = STATES.map((state) =>
      whatItDoes(pageTx(summary, { state, sent: true })),
    );
    for (const line of lines) {
      assert.deepEqual(line, lines[0]);
    }
  });
});
