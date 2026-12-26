/**
 * Tests for the plan of an unstake (`planUnstake` in
 * `lib/staking/plan.ts`): its instructions, what it tells the page,
 * and each refusal with the sentence the person reads.
 *
 * The rules are those of `docs/blockchain-contract-info.md`. A stake
 * can be withdrawn once its lock-up has ended, by the chain's clock.
 * The deposit returns in full: the program takes no fee and no
 * penalty. Withdrawing burns the staking tokens the stake minted, and
 * pays what the stake has earned. The pool is a small one with round
 * figures (`helpers/staking-model.ts`).
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { withdrawInstruction } from "../lib/staking/instructions.ts";
import { planUnstake } from "../lib/staking/plan.ts";
import type { PoolSnapshot } from "../lib/staking/pool-reader.ts";
import {
  DAY,
  MODEL_TIME,
  STAKED_AT,
  model,
  modelPool,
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

/*- A stake of 10 tokens for 60 days weighs 1. Its effective stake is
    10,000,000 × 10^9 = 10^16, which is 10 shares of the pool's 1,000.
    It minted 10^16 ÷ 10^9 ÷ 10 = 1,000,000 units of the staking token:
    10.00000, one digit dropped because the pool's top weight is 2.
    Made on 2026-06-01, it could be withdrawn from 2026-07-31. */

/** The stake whose lock-up has ended by the model's clock. */
const ENDED = modelStake(0, {
  lockupDuration: 60n * DAY,
  effectiveStake: 10n ** 16n,
});

/** The staking tokens {@link ENDED} minted, and its withdrawal burns. */
const MINTED = 1_000_000n;

/**
 * The model pool, read with the model wallet, which has the stake
 * whose lock-up has ended and the staking tokens it minted.
 *
 * @param holdings - What the wallet holds otherwise.
 * @param changes - The snapshot's fields a test sets itself.
 * @returns The snapshot.
 */
function unlocked(
  holdings: ModelHoldings = {},
  changes: Partial<PoolSnapshot> = {},
): PoolSnapshot {
  return walletSnapshot(
    { stakes: [ENDED], stakeTokens: MINTED, ...holdings },
    changes,
  );
}

/** The step that closes the wallet's wrapped SOL account, for its SOL. */
const UNWRAPS: Step = {
  does: "close",
  account: AT.walletSol,
  to: AT.wallet,
  owner: AT.wallet,
};

describe("a planned unstake", () => {
  test("it is the program's withdrawal, signed by the wallet", () => {
    const plan = planUnstake(unlocked(), 0, false, planSettings());
    assert.equal(plan.wallet, AT.wallet);
    assert.deepEqual(stepsOf(plan.instructions, AT.program), [
      { does: "withdraw" },
    ]);
    assert.deepEqual(
      plan.instructions[0],
      withdrawInstruction({
        program: AT.program,
        stakePool: AT.stakePool,
        vault: AT.vault,
        stakeMint: AT.stakeToken.mint,
        owner: AT.wallet,
        receipt: ENDED.address,
        /*- The staking tokens leave the wallet's account of them, and
            the staked tokens return to its account of those. */
        from: AT.walletStakeTokens,
        destination: AT.walletTokens,
        rewards: [
          { vault: AT.tokenRewards, ownerAccount: AT.walletTokens },
          { vault: AT.solRewards, ownerAccount: AT.walletSol },
        ],
      }),
    );
  });

  test("it tells the page the deposit returns in full, with what is burned", () => {
    const plan = planUnstake(unlocked(), 0, false, planSettings());
    assert.deepEqual(plan.summary, {
      kind: "unstake",
      nonce: 0,
      tokens: { symbol: "GOPHER", decimals: 6, amount: "10000000" },
      stakeTokens: { symbol: "sGOPHER", decimals: 5, amount: "1000000" },
      rewards: [
        { symbol: "GOPHER", decimals: 6, amount: "0" },
        { symbol: "wSOL", decimals: 9, amount: "0" },
      ],
      lockupSeconds: 5_184_000,
      unwraps: false,
    });
  });

  test("the deposit returns in full whatever the stake weighs: no fee, no penalty", () => {
    /*- 10 tokens for 365 days, read a year and a day after they were
        staked. The stake minted 12.94685 staking tokens. */
    const snapshot = walletSnapshot(
      { stakes: [modelStake(0)], stakeTokens: 1_294_685n },
      { chainTime: STAKED_AT + 366n * DAY },
    );
    const plan = planUnstake(snapshot, 0, false, planSettings());
    assert.equal(plan.summary.tokens?.amount, "10000000");
    assert.equal(plan.summary.stakeTokens?.amount, "1294685");
    assert.equal(plan.summary.lockupSeconds, 31_536_000);
  });

  test("it pays what the stake has earned, with the deposit", () => {
    /*- 20 tokens and 50 SOL arrive for the pool's 1,000 shares. The
        stake's 10 shares earn a hundredth: 0.2 tokens and 0.5 SOL. */
    const plan = planUnstake(
      unlocked({}, { rewardAmounts: [20_000_000n, 50_000_000_000n] }),
      0,
      false,
      planSettings(),
    );
    assert.deepEqual(
      plan.summary.rewards.map((reward) => reward.amount),
      ["200000", "500000000"],
    );
    assert.equal(plan.summary.tokens?.amount, "10000000");
  });

  test("it unstakes the stake that was asked for, among several", () => {
    const second = modelStake(5, {
      lockupDuration: 60n * DAY,
      depositAmount: 3_000_000n,
      effectiveStake: 3n * 10n ** 15n,
    });
    const plan = planUnstake(
      unlocked({ stakes: [ENDED, second] }),
      5,
      false,
      planSettings(),
    );
    assert.equal(plan.summary.nonce, 5);
    assert.equal(plan.summary.tokens?.amount, "3000000");
    /*- 3 tokens at a weight of 1 minted 3.00000 staking tokens. */
    assert.equal(plan.summary.stakeTokens?.amount, "300000");
    assert.equal(plan.instructions[0]?.accounts?.[2]?.address, second.address);
  });

  test("it holds nothing but the withdrawal and the accounts it needs", () => {
    const plan = planUnstake(
      unlocked(
        { tokens: null, wrappedSol: null },
        { rewardAmounts: [20_000_000n, 50_000_000_000n] },
      ),
      0,
      true,
      planSettings(),
    );
    assert.deepEqual(Object.keys(plan).sort(), [
      "instructions",
      "summary",
      "wallet",
    ]);
    assert.ok(
      stepsOf(plan.instructions, AT.program).every((step) =>
        ["open", "withdraw", "close"].includes(step.does),
      ),
    );
  });
});

describe("the accounts an unstake opens", () => {
  test("the wallet's account of the staked token is opened when it has none", () => {
    const plan = planUnstake(
      unlocked({ tokens: null }),
      0,
      false,
      planSettings(),
    );
    assert.deepEqual(stepsOf(plan.instructions, AT.program), [
      {
        does: "open",
        payer: AT.wallet,
        account: AT.walletTokens,
        owner: AT.wallet,
        mint: AT.token.mint,
      },
      { does: "withdraw" },
    ]);
  });

  test("a reward account the wallet lacks is opened before the withdrawal", () => {
    const plan = planUnstake(
      unlocked({}, { rewardAmounts: [0n, 50_000_000_000n] }),
      0,
      false,
      planSettings(),
    );
    assert.deepEqual(stepsOf(plan.instructions, AT.program), [
      {
        does: "open",
        payer: AT.wallet,
        account: AT.walletSol,
        owner: AT.wallet,
        mint: AT.wrappedSol.mint,
      },
      { does: "withdraw" },
    ]);
  });

  test("every account the wallet lacks is opened, and the withdrawal comes after", () => {
    const plan = planUnstake(
      unlocked(
        { tokens: null, wrappedSol: null },
        { rewardAmounts: [20_000_000n, 50_000_000_000n] },
      ),
      0,
      false,
      planSettings(),
    );
    const steps = stepsOf(plan.instructions, AT.program);
    const opened = steps.flatMap((step) =>
      step.does === "open" ? [step.account] : [],
    );
    assert.deepEqual(new Set(opened), new Set([AT.walletTokens, AT.walletSol]));
    assert.deepEqual(steps.at(-1), { does: "withdraw" });
    assert.equal(
      steps.findIndex((step) => step.does === "withdraw"),
      steps.length - 1,
    );
  });

  test("no account is opened for a vault that pays the stake nothing", () => {
    const plan = planUnstake(
      unlocked({ wrappedSol: null }),
      0,
      false,
      planSettings(),
    );
    assert.deepEqual(stepsOf(plan.instructions, AT.program), [
      { does: "withdraw" },
    ]);
  });
});

describe("unwrapping wrapped SOL on an unstake", () => {
  test("asked for, the wrapped SOL account is closed after the withdrawal", () => {
    const plan = planUnstake(
      unlocked(
        { wrappedSol: 5_000n },
        { rewardAmounts: [0n, 50_000_000_000n] },
      ),
      0,
      true,
      planSettings(),
    );
    assert.deepEqual(stepsOf(plan.instructions, AT.program), [
      { does: "withdraw" },
      UNWRAPS,
    ]);
    assert.equal(plan.summary.unwraps, true);
  });

  test("not asked for, nothing is closed", () => {
    const plan = planUnstake(
      unlocked(
        { wrappedSol: 5_000n },
        { rewardAmounts: [0n, 50_000_000_000n] },
      ),
      0,
      false,
      planSettings(),
    );
    assert.deepEqual(stepsOf(plan.instructions, AT.program), [
      { does: "withdraw" },
    ]);
    assert.equal(plan.summary.unwraps, false);
  });

  test("with no SOL paid and no wrapped SOL account, there is nothing to unwrap", () => {
    const plan = planUnstake(
      unlocked({ wrappedSol: null }),
      0,
      true,
      planSettings(),
    );
    assert.deepEqual(stepsOf(plan.instructions, AT.program), [
      { does: "withdraw" },
    ]);
    assert.equal(plan.summary.unwraps, false);
  });
});

describe("the lock-up", () => {
  /** When the model's 365-day stake can be withdrawn: 2027-06-01. */
  const unlocksAt = STAKED_AT + 365n * DAY;

  /**
   * The model pool at a time of a test's own, read with the wallet,
   * which has the 365-day stake and its staking tokens.
   *
   * @param chainTime - The chain's clock.
   * @param flags - The pool's switches.
   * @returns The snapshot.
   */
  function yearStakeAt(chainTime: bigint, flags = 0): PoolSnapshot {
    return walletSnapshot(
      { stakes: [modelStake(0)], stakeTokens: 1_294_685n },
      { chainTime, pool: modelPool({ flags }) },
    );
  }

  test("a stake still locked is refused, and the message says until when", () => {
    assert.throws(
      () => planUnstake(yearStakeAt(MODEL_TIME), 0, false, planSettings()),
      refusal(
        "This stake is still locked. It can be unstaked from " +
          "2027-06-01T00:00:00.000Z.",
        422,
      ),
    );
  });

  test("a stake is locked until the very second its lock-up ends", () => {
    assert.throws(
      () => planUnstake(yearStakeAt(unlocksAt - 1n), 0, false, planSettings()),
      refusal(
        "This stake is still locked. It can be unstaked from " +
          "2027-06-01T00:00:00.000Z.",
        422,
      ),
    );
    /*- The program refuses while the clock is before the end, so at
        the end itself the stake is free. */
    for (const chainTime of [unlocksAt, unlocksAt + 1n]) {
      const plan = planUnstake(
        yearStakeAt(chainTime),
        0,
        false,
        planSettings(),
      );
      assert.equal(plan.summary.kind, "unstake");
    }
  });

  test("with the pool's escape hatch on, a locked stake can be withdrawn", () => {
    const plan = planUnstake(
      yearStakeAt(MODEL_TIME, 1),
      0,
      false,
      planSettings(),
    );
    assert.equal(plan.summary.tokens?.amount, "10000000");
    assert.deepEqual(stepsOf(plan.instructions, AT.program), [
      { does: "withdraw" },
    ]);
  });

  test("the pool's other switches do not unlock a stake", () => {
    for (const flags of [4, 8, 16, 4 + 8 + 16]) {
      assert.throws(
        () =>
          planUnstake(yearStakeAt(MODEL_TIME, flags), 0, false, planSettings()),
        refusal(
          "This stake is still locked. It can be unstaked from " +
            "2027-06-01T00:00:00.000Z.",
          422,
        ),
      );
    }
  });
});

describe("the staking tokens an unstake burns", () => {
  test("a wallet that holds too few is refused, and the message gives both", () => {
    /*- The 365-day stake minted 12.94685 staking tokens, and the
        wallet holds 2. */
    const snapshot = walletSnapshot(
      { stakes: [modelStake(0)], stakeTokens: 200_000n },
      { chainTime: STAKED_AT + 366n * DAY },
    );
    assert.throws(
      () => planUnstake(snapshot, 0, false, planSettings()),
      refusal(
        "Unstaking this stake burns 12.94685 sGOPHER, and the wallet " +
          "holds 2 sGOPHER. Return the missing sGOPHER to the wallet first.",
        422,
      ),
    );
  });

  test("a wallet without a staking-token account is refused the same way", () => {
    assert.throws(
      () =>
        planUnstake(unlocked({ stakeTokens: null }), 0, false, planSettings()),
      refusal(
        "Unstaking this stake burns 10 sGOPHER, and the wallet holds 0 " +
          "sGOPHER. Return the missing sGOPHER to the wallet first.",
        422,
      ),
    );
  });

  test("exactly the staking tokens the stake minted are enough", () => {
    assert.throws(
      () =>
        planUnstake(
          unlocked({ stakeTokens: MINTED - 1n }),
          0,
          false,
          planSettings(),
        ),
      refusal(
        "Unstaking this stake burns 10 sGOPHER, and the wallet holds " +
          "9.99999 sGOPHER. Return the missing sGOPHER to the wallet first.",
        422,
      ),
    );
    const plan = planUnstake(
      unlocked({ stakeTokens: MINTED }),
      0,
      false,
      planSettings(),
    );
    assert.equal(plan.summary.stakeTokens?.amount, "1000000");
  });

  test("a pool switched to burn none asks the wallet for none", () => {
    const plan = planUnstake(
      unlocked({ stakeTokens: null }, { pool: modelPool({ flags: 16 }) }),
      0,
      false,
      planSettings(),
    );
    assert.deepEqual(plan.summary.stakeTokens, {
      symbol: "sGOPHER",
      decimals: 5,
      amount: "0",
    });
    assert.equal(plan.summary.tokens?.amount, "10000000");
  });
});

describe("an unstake that cannot be made", () => {
  test("a stake the wallet no longer has is refused, as the chain moved on", () => {
    const gone = refusal(
      "This stake is no longer there: it may have been unstaked " +
        "already. The wallet's stakes have been read again.",
      409,
    );
    assert.throws(
      () => planUnstake(unlocked(), 1, false, planSettings()),
      gone,
    );
    assert.throws(
      () => planUnstake(unlocked({ stakes: [] }), 0, false, planSettings()),
      gone,
    );
  });

  test("a snapshot read without the wallet cannot be planned from", () => {
    assert.throws(
      () => planUnstake(modelSnapshot(), 0, false, planSettings()),
      (error: unknown) =>
        error instanceof Error &&
        error.message === "a plan needs a snapshot read with the wallet",
    );
  });
});
