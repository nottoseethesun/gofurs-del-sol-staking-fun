/**
 * Tests of what the log says of the pool (`lib/staking/log-lines.ts`): a
 * transaction, a wallet, and a read of the Stats section's figures.
 * Each line is compared whole, on the model pool
 * (`tests/helpers/staking-model.ts`), whose tokens have made-up names.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  statsLine,
  txDescriber,
  txText,
  walletLine,
} from "../lib/staking/log-lines.ts";
import type { PlannedAmount, TxSummary } from "../lib/staking/plan.ts";
import {
  model,
  modelSnapshot,
  modelStake,
  modelWallet,
} from "./helpers/staking-model.ts";

/** Says what a transaction of the model pool is. */
const describeTx = txDescriber({
  stakePool: model().stakePool,
  network: "Solana Testing",
});

/** What every line about a transaction ends with. */
const WHERE =
  `wallet= ${model().wallet}, pool= ${model().stakePool}, ` +
  "network= Solana Testing";

/**
 * An amount of the model's staked token.
 *
 * @param amount - The amount, in the token's smallest unit.
 * @returns The amount, as a plan holds it.
 */
function gopher(amount: bigint): PlannedAmount {
  return { symbol: "GOPHER", decimals: 6, amount: amount.toString() };
}

/** 0.0025 of the model's wrapped SOL. */
const SOL: PlannedAmount = {
  symbol: "wSOL",
  decimals: 9,
  amount: "2500000",
};

/**
 * What a planned transaction does.
 *
 * @param changes - What a test sets itself.
 * @returns A claim on the wallet's first stake, with no reward.
 */
function summary(changes: Partial<TxSummary>): TxSummary {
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

describe("what a transaction does, as the page's log says it too", () => {
  test("is what the app's own log says, without where it does it", () => {
    const stakes = summary({
      kind: "stake",
      nonce: 3,
      tokens: gopher(1_000_500_000n),
      lockupSeconds: 365 * 86_400,
    });
    assert.equal(txText(stakes), "stake 4, 1,000.5 GOPHER for 365 days");
    assert.equal(
      describeTx(stakes, model().wallet),
      `${txText(stakes)}, ${WHERE}`,
    );
  });
});

describe("a transaction in the log", () => {
  test("that stakes says how much, for how long, and the number the page shows", () => {
    assert.equal(
      describeTx(
        summary({
          kind: "stake",
          nonce: 3,
          tokens: gopher(1_000_500_000n),
          lockupSeconds: 365 * 86_400,
        }),
        model().wallet,
      ),
      `stake 4, 1,000.5 GOPHER for 365 days, ${WHERE}`,
    );
  });

  test("that claims names each reward with its token", () => {
    assert.equal(
      describeTx(
        summary({ nonce: 1, rewards: [gopher(12_000_000n), SOL] }),
        model().wallet,
      ),
      `claim on stake 2, rewards of 12 GOPHER and 0.0025 wSOL, ${WHERE}`,
    );
    assert.equal(
      describeTx(summary({}), model().wallet),
      `claim on stake 1, no rewards, ${WHERE}`,
    );
  });

  test("that unstakes says what comes back, and the rewards with it", () => {
    assert.equal(
      describeTx(
        summary({
          kind: "unstake",
          tokens: gopher(10_000_000n),
          rewards: [SOL],
          lockupSeconds: 60 * 86_400,
        }),
        model().wallet,
      ),
      `unstake of stake 1, 10 GOPHER and rewards of 0.0025 wSOL, ${WHERE}`,
    );
  });
});

describe("a wallet in the log", () => {
  test("has its stakes, what it staked and what it holds, each with its token", () => {
    const wallet = modelWallet({
      stakes: [modelStake(0), modelStake(2, { depositAmount: 5_250_000n })],
    });
    assert.equal(
      walletLine(modelSnapshot(), wallet),
      `[wallet] ${model().wallet}: open stakes= 2, staked= 15.25 GOPHER, ` +
        `liquid= 25 GOPHER, pool= ${model().stakePool}, slot= 4321`,
    );
  });

  test("that holds nothing has zeros", () => {
    assert.equal(
      walletLine(modelSnapshot(), modelWallet({ tokens: null })),
      `[wallet] ${model().wallet}: open stakes= 0, staked= 0 GOPHER, ` +
        `liquid= 0 GOPHER, pool= ${model().stakePool}, slot= 4321`,
    );
  });
});

describe("a read of the figures in the log", () => {
  test("says what was found, at which slot, and how long it took", () => {
    const { receipt } = modelStake(0);
    assert.equal(
      statsLine(
        {
          snapshot: modelSnapshot(),
          receipts: [receipt, receipt],
          holders: [],
          stakers: new Map(),
          stakerSizes: new Map(),
          sizes: [],
          beganAt: 0,
          readAt: 0,
        },
        1_250,
      ),
      `[stats] pool= ${model().stakePool} (GOPHER): open stakes= 2, ` +
        "stakers= 0, holders= 0, staked= 625 GOPHER, slot= 4321, read in " +
        "1250 ms",
    );
  });
});
