/**
 * Tests for the plan of a claim (`planClaim` in `lib/staking/plan.ts`):
 * its instructions, the reward accounts it opens, the unwrapping of
 * wrapped SOL, what it tells the page, and each refusal.
 *
 * The pool is a small one with round figures
 * (`helpers/staking-model.ts`). Its stakes add up to 1,000 shares, as
 * in the example of `docs/blockchain-contract-info.md`: when 50 SOL
 * arrive, each share earns 0.05 SOL. A stake's claim is the rise of
 * the pool's count since the stake's own, times its effective stake,
 * over 10^18, the remainder dropped.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { Address } from "@solana/kit";
import { claimAllInstruction } from "../lib/staking/instructions.ts";
import { planClaim } from "../lib/staking/plan.ts";
import type { PoolSnapshot } from "../lib/staking/pool-reader.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import {
  DAY,
  model,
  modelPlace,
  modelPlaces,
  modelPool,
  modelShape,
  modelSnapshot,
  modelStake,
  planSettings,
  walletSnapshot,
  type ModelHoldings,
} from "./helpers/staking-model.ts";
import { refusal } from "./helpers/staking-refusal.ts";
import { stepsOf, type Step } from "./helpers/staking-steps.ts";

/** The model pool's accounts and tokens. */
const AT = model();

/** 20 tokens of rewards, in the staked token's six decimal places. */
const TOKENS_ARRIVED = 20_000_000n;

/** 50 SOL of rewards, in lamports. */
const SOL_ARRIVED = 50_000_000_000n;

/*- The model wallet's stake number 0 is 10 tokens for 365 days. Its
    effective stake is 12,946,859,900,000,000, which is 12.946859
    shares of the pool's 1,000.
      Of 50 SOL:    50 × 10^9 × 12,946,859,900,000,000 ÷ 10^18
                    = 647,342,995 lamports, as the document has it.
      Of 20 tokens: 20 × 10^6 × 12,946,859,900,000,000 ÷ 10^18
                    = 258,937.198, paid as 258,937. */

/**
 * The model pool after rewards arrived, read with the model wallet,
 * which has one stake.
 *
 * @param rewardAmounts - What the two reward vaults hold.
 * @param holdings - What the wallet holds besides its stake.
 * @returns The snapshot.
 */
function afterRewards(
  rewardAmounts: ReadonlyArray<bigint>,
  holdings: ModelHoldings = {},
): PoolSnapshot {
  return walletSnapshot(
    { stakes: [modelStake(0)], ...holdings },
    { rewardAmounts },
  );
}

/**
 * The step that opens one of the model wallet's token accounts.
 *
 * @param account - The token account.
 * @param mint - Its token.
 * @returns The step.
 */
function opens(account: Address, mint: Address): Step {
  return { does: "open", payer: AT.wallet, account, owner: AT.wallet, mint };
}

/** The step that closes the wallet's wrapped SOL account, for its SOL. */
const UNWRAPS: Step = {
  does: "close",
  account: AT.walletSol,
  to: AT.wallet,
  owner: AT.wallet,
};

describe("a planned claim", () => {
  test("it is the program's claim of every reward, signed by the wallet", () => {
    const plan = planClaim(
      afterRewards([TOKENS_ARRIVED, SOL_ARRIVED], { wrappedSol: 0n }),
      0,
      false,
      planSettings(),
    );
    assert.equal(plan.wallet, AT.wallet);
    assert.deepEqual(stepsOf(plan.instructions, AT.program), [
      { does: "claim" },
    ]);
    assert.deepEqual(
      plan.instructions[0],
      claimAllInstruction({
        program: AT.program,
        stakePool: AT.stakePool,
        owner: AT.wallet,
        receipt: modelStake(0).address,
        rewards: [
          { vault: AT.tokenRewards, ownerAccount: AT.walletTokens },
          { vault: AT.solRewards, ownerAccount: AT.walletSol },
        ],
      }),
    );
  });

  test("it tells the page what each vault pays the stake", () => {
    const plan = planClaim(
      afterRewards([TOKENS_ARRIVED, SOL_ARRIVED]),
      0,
      false,
      planSettings(),
    );
    assert.deepEqual(plan.summary, {
      kind: "claim",
      nonce: 0,
      tokens: null,
      stakeTokens: null,
      rewards: [
        { symbol: "GOPHER", decimals: 6, amount: "258937" },
        { symbol: "wSOL", decimals: 9, amount: "647342995" },
      ],
      lockupSeconds: null,
      unwraps: false,
    });
  });

  test("it claims the stake that was asked for, among several", () => {
    const stakes = [
      modelStake(0),
      /*- 10 tokens for 60 days weigh 1: 10 shares, so 0.5 SOL. */
      modelStake(4, { lockupDuration: 60n * DAY, effectiveStake: 10n ** 16n }),
    ];
    const plan = planClaim(
      afterRewards([0n, SOL_ARRIVED], { stakes, wrappedSol: 0n }),
      4,
      false,
      planSettings(),
    );
    assert.equal(plan.summary.nonce, 4);
    assert.equal(
      plan.instructions[0]?.accounts?.[2]?.address,
      stakes[1]?.address,
    );
    assert.deepEqual(
      plan.summary.rewards.map((reward) => reward.amount),
      ["0", "500000000"],
    );
  });

  test("only the rise since the stake's own count is paid", () => {
    /*- The pool had counted 7 × 10^9 a unit of effective stake when
        the vault held 20 SOL, and the stake recorded that count. The
        vault now holds 70 SOL: the 50 that arrived are shared. */
    const pool = modelPool({
      rewardPools: modelPlaces([
        modelPlace(AT.tokenRewards),
        modelPlace(AT.solRewards, 7_000_000_000n, 20_000_000_000n),
      ]),
    });
    const stake = modelStake(0, {
      claimedAmounts: [0n, 7_000_000_000n, 0n, 0n, 0n, 0n, 0n, 0n, 0n, 0n],
    });
    const plan = planClaim(
      walletSnapshot(
        { stakes: [stake] },
        { pool, rewardAmounts: [0n, 70_000_000_000n] },
      ),
      0,
      false,
      planSettings(),
    );
    assert.deepEqual(
      plan.summary.rewards.map((reward) => reward.amount),
      ["0", "647342995"],
    );
  });

  test("a stake keeps earning after its lock-up has ended", () => {
    /*- A 60-day stake made on 2026-06-01 ended its lock-up months
        before the model's clock, 2027-01-01. Its 10 shares still earn
        0.05 SOL each of the 50 SOL that arrive. */
    const stake = modelStake(0, {
      lockupDuration: 60n * DAY,
      effectiveStake: 10n ** 16n,
    });
    const plan = planClaim(
      afterRewards([0n, SOL_ARRIVED], { stakes: [stake] }),
      0,
      false,
      planSettings(),
    );
    assert.equal(plan.summary.rewards[1]?.amount, "500000000");
  });

  test("a vault's count is read from the vault's own place in the pool", () => {
    /*- The SOL vault sits in the pool's third place, and the second is
        unused. The stake recorded 10 × 10^9 for the third place, so it
        is paid for the other 40 × 10^9: 40 × 10^9 × 10^16 ÷ 10^18. */
    const pool = modelPool({
      rewardPools: modelPlaces([
        modelPlace(AT.tokenRewards),
        null,
        modelPlace(AT.solRewards),
      ]),
    });
    const shape = modelShape({
      rewards: [
        { index: 0, vault: AT.tokenRewards, token: AT.token },
        { index: 2, vault: AT.solRewards, token: AT.wrappedSol },
      ],
    });
    const stake = modelStake(0, {
      lockupDuration: 60n * DAY,
      effectiveStake: 10n ** 16n,
      claimedAmounts: [
        0n,
        49_000_000_000n,
        10_000_000_000n,
        ...[0n, 0n, 0n, 0n, 0n, 0n, 0n],
      ],
    });
    const plan = planClaim(
      walletSnapshot(
        { stakes: [stake], wrappedSol: 0n },
        { pool, shape, rewardAmounts: [0n, SOL_ARRIVED] },
      ),
      0,
      false,
      planSettings(),
    );
    assert.equal(plan.summary.rewards[1]?.amount, "400000000");
    assert.deepEqual(
      plan.instructions[0],
      claimAllInstruction({
        program: AT.program,
        stakePool: AT.stakePool,
        owner: AT.wallet,
        receipt: stake.address,
        rewards: [
          { vault: AT.tokenRewards, ownerAccount: AT.walletTokens },
          { vault: AT.solRewards, ownerAccount: AT.walletSol },
        ],
      }),
    );
  });
});

describe("the reward accounts a claim opens", () => {
  test("an account the wallet lacks is opened before the claim", () => {
    const plan = planClaim(
      afterRewards([TOKENS_ARRIVED, SOL_ARRIVED], {
        tokens: null,
        wrappedSol: null,
      }),
      0,
      false,
      planSettings(),
    );
    assert.deepEqual(stepsOf(plan.instructions, AT.program), [
      opens(AT.walletTokens, AT.token.mint),
      opens(AT.walletSol, AT.wrappedSol.mint),
      { does: "claim" },
    ]);
  });

  test("an account the wallet has is not opened", () => {
    const plan = planClaim(
      afterRewards([TOKENS_ARRIVED, SOL_ARRIVED], {
        tokens: 0n,
        wrappedSol: 0n,
      }),
      0,
      false,
      planSettings(),
    );
    assert.deepEqual(stepsOf(plan.instructions, AT.program), [
      { does: "claim" },
    ]);
  });

  test("no account is opened for a vault that pays the stake nothing", () => {
    const onlyTokens = planClaim(
      afterRewards([TOKENS_ARRIVED, 0n], { tokens: null, wrappedSol: null }),
      0,
      false,
      planSettings(),
    );
    assert.deepEqual(stepsOf(onlyTokens.instructions, AT.program), [
      opens(AT.walletTokens, AT.token.mint),
      { does: "claim" },
    ]);
    const onlySol = planClaim(
      afterRewards([0n, SOL_ARRIVED], { tokens: null, wrappedSol: null }),
      0,
      false,
      planSettings(),
    );
    assert.deepEqual(stepsOf(onlySol.instructions, AT.program), [
      opens(AT.walletSol, AT.wrappedSol.mint),
      { does: "claim" },
    ]);
  });

  test("the claim still names the wallet's account for a vault that pays nothing", () => {
    /*- The program reads a vault and an account for every reward vault
        the pool has, in the pool's order. */
    const plan = planClaim(
      afterRewards([TOKENS_ARRIVED, 0n]),
      0,
      false,
      planSettings(),
    );
    assert.deepEqual(
      plan.instructions
        .at(-1)
        ?.accounts?.slice(4)
        .map((meta) => meta.address),
      [AT.tokenRewards, AT.walletTokens, AT.solRewards, AT.walletSol],
    );
  });
});

describe("unwrapping wrapped SOL", () => {
  test("asked for, the wallet's wrapped SOL account is closed after the claim", () => {
    const plan = planClaim(
      afterRewards([0n, SOL_ARRIVED], { wrappedSol: 5_000n }),
      0,
      true,
      planSettings(),
    );
    assert.deepEqual(stepsOf(plan.instructions, AT.program), [
      { does: "claim" },
      UNWRAPS,
    ]);
    assert.equal(plan.summary.unwraps, true);
  });

  test("an account opened for the claim is closed again after it", () => {
    const plan = planClaim(
      afterRewards([0n, SOL_ARRIVED], { wrappedSol: null }),
      0,
      true,
      planSettings(),
    );
    assert.deepEqual(stepsOf(plan.instructions, AT.program), [
      opens(AT.walletSol, AT.wrappedSol.mint),
      { does: "claim" },
      UNWRAPS,
    ]);
  });

  test("not asked for, nothing is closed", () => {
    const plan = planClaim(
      afterRewards([TOKENS_ARRIVED, SOL_ARRIVED], { wrappedSol: 5_000n }),
      0,
      false,
      planSettings(),
    );
    assert.deepEqual(stepsOf(plan.instructions, AT.program), [
      { does: "claim" },
    ]);
    assert.equal(plan.summary.unwraps, false);
  });

  test("asked for, an account the wallet has is closed even when no SOL is paid", () => {
    /*- The page says so beside the option: a claim closes the wallet's
        wrapped SOL account, which turns all of it into SOL, not only
        the reward. */
    const plan = planClaim(
      afterRewards([TOKENS_ARRIVED, 0n], { wrappedSol: 5_000n }),
      0,
      true,
      planSettings(),
    );
    assert.deepEqual(stepsOf(plan.instructions, AT.program), [
      { does: "claim" },
      UNWRAPS,
    ]);
    assert.equal(plan.summary.unwraps, true);
  });

  test("with no SOL paid and no wrapped SOL account, there is nothing to unwrap", () => {
    const plan = planClaim(
      afterRewards([TOKENS_ARRIVED, 0n], { wrappedSol: null }),
      0,
      true,
      planSettings(),
    );
    assert.deepEqual(stepsOf(plan.instructions, AT.program), [
      { does: "claim" },
    ]);
    assert.equal(plan.summary.unwraps, false);
  });

  test("only the configured wrapped SOL mint is unwrapped", () => {
    /*- With another mint configured, the pool's second reward is a
        token like any other, and its account stays open. */
    const plan = planClaim(
      afterRewards([TOKENS_ARRIVED, SOL_ARRIVED], { wrappedSol: 5_000n }),
      0,
      true,
      { ...planSettings(), wrappedSolMint: dummyAddress(99) },
    );
    assert.deepEqual(stepsOf(plan.instructions, AT.program), [
      { does: "claim" },
    ]);
    assert.equal(plan.summary.unwraps, false);
  });

  test("the staked token's account is never closed", () => {
    const plan = planClaim(
      afterRewards([TOKENS_ARRIVED, SOL_ARRIVED], { wrappedSol: 5_000n }),
      0,
      true,
      planSettings(),
    );
    const closed = stepsOf(plan.instructions, AT.program).filter(
      (step) => step.does === "close",
    );
    assert.deepEqual(closed, [UNWRAPS]);
  });
});

describe("a claim that cannot be made", () => {
  /** What the person reads when a stake has nothing to claim. */
  const nothing = refusal(
    "This stake has no rewards to claim yet. Rewards arrive as they " +
      "are paid into the pool's reward vaults.",
    422,
  );

  test("a stake with nothing to claim is refused", () => {
    assert.throws(
      () => planClaim(afterRewards([0n, 0n]), 0, false, planSettings()),
      nothing,
    );
    assert.throws(
      () => planClaim(afterRewards([0n, 0n]), 0, true, planSettings()),
      nothing,
    );
  });

  test("a stake that has claimed all that arrived is refused", () => {
    const stake = modelStake(0, {
      claimedAmounts: [
        TOKENS_ARRIVED,
        SOL_ARRIVED,
        ...[0n, 0n, 0n, 0n, 0n, 0n, 0n, 0n],
      ],
    });
    assert.throws(
      () =>
        planClaim(
          afterRewards([TOKENS_ARRIVED, SOL_ARRIVED], { stakes: [stake] }),
          0,
          false,
          planSettings(),
        ),
      nothing,
    );
  });

  test("a reward too small to pay the stake one unit is nothing to claim", () => {
    /*- 77 lamports for 1,000 shares: the stake's 12.946859 shares earn
        77 × 12,946,859,900,000,000 ÷ 10^18, which is less than 1. */
    assert.throws(
      () => planClaim(afterRewards([0n, 77n]), 0, false, planSettings()),
      nothing,
    );
    /*- 78 lamports earn it 1.0098, paid as 1. */
    const plan = planClaim(afterRewards([0n, 78n]), 0, false, planSettings());
    assert.equal(plan.summary.rewards[1]?.amount, "1");
  });

  test("a stake the wallet no longer has is refused, as the chain moved on", () => {
    const gone = refusal(
      "This stake is no longer there: it may have been unstaked " +
        "already. The wallet's stakes have been read again.",
      409,
    );
    assert.throws(
      () =>
        planClaim(afterRewards([0n, SOL_ARRIVED]), 1, false, planSettings()),
      gone,
    );
    assert.throws(
      () =>
        planClaim(
          afterRewards([0n, SOL_ARRIVED], { stakes: [] }),
          0,
          false,
          planSettings(),
        ),
      gone,
    );
  });

  test("a snapshot read without the wallet cannot be planned from", () => {
    assert.throws(
      () =>
        planClaim(
          modelSnapshot({ rewardAmounts: [0n, SOL_ARRIVED] }),
          0,
          false,
          planSettings(),
        ),
      (error: unknown) =>
        error instanceof Error &&
        error.message === "a plan needs a snapshot read with the wallet",
    );
  });
});
