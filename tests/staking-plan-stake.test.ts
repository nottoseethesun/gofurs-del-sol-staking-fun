/**
 * Tests for the plan of a new stake (`planStake` in
 * `lib/staking/plan.ts`): its instructions, what it tells the page,
 * and each refusal with the sentence the person reads.
 *
 * The pool is a small one with round figures
 * (`helpers/staking-model.ts`), which follows the GOFURS pool's rule: a
 * weight of 1 at 60 days, rising in a straight line to 2 at 1,095
 * days. The staking tokens a stake mints are worked out by hand from
 * the rule in `docs/blockchain-contract-info.md`: the tokens times the
 * weight, with one digit dropped because the top weight is 2.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { receiptAddress } from "../lib/staking/addresses.ts";
import { depositInstruction } from "../lib/staking/instructions.ts";
import { planStake, type StakeRequest } from "../lib/staking/plan.ts";
import {
  DAY,
  model,
  modelPlaces,
  modelPool,
  modelShape,
  modelSnapshot,
  modelStake,
  planSettings,
  walletSnapshot,
} from "./helpers/staking-model.ts";
import { refusal } from "./helpers/staking-refusal.ts";
import { stepsOf } from "./helpers/staking-steps.ts";

/** The model pool's accounts and tokens. */
const AT = model();

/** A stake of 10 tokens for 365 days, as the wallet's fourth. */
const TEN_FOR_A_YEAR: StakeRequest = {
  amount: 10_000_000n,
  lockupSeconds: 365n * DAY,
  nonce: 3,
};

describe("a planned stake", () => {
  test("it is one deposit, which the wallet signs and pays for", async () => {
    const plan = await planStake(
      walletSnapshot(),
      TEN_FOR_A_YEAR,
      planSettings(),
    );
    assert.equal(plan.wallet, AT.wallet);
    assert.deepEqual(stepsOf(plan.instructions, AT.program), [
      { does: "deposit" },
    ]);
  });

  test("the deposit names the pool's accounts, the wallet's and the stake's terms", async () => {
    const plan = await planStake(
      walletSnapshot(),
      TEN_FOR_A_YEAR,
      planSettings(),
    );
    assert.deepEqual(
      plan.instructions.at(-1),
      depositInstruction({
        program: AT.program,
        stakePool: AT.stakePool,
        vault: AT.vault,
        stakeMint: AT.stakeToken.mint,
        owner: AT.wallet,
        from: AT.walletTokens,
        destination: AT.walletStakeTokens,
        /*- The receipt's address is made from the wallet, the pool and
            the stake's number. */
        receipt: await receiptAddress(AT.program, AT.wallet, AT.stakePool, 3),
        rewardVaults: [AT.tokenRewards, AT.solRewards],
        nonce: 3,
        amount: 10_000_000n,
        lockupDuration: 365n * DAY,
      }),
    );
  });

  test("the wallet's staking-token account is opened first when it has none", async () => {
    const plan = await planStake(
      walletSnapshot({ stakeTokens: null }),
      TEN_FOR_A_YEAR,
      planSettings(),
    );
    assert.deepEqual(stepsOf(plan.instructions, AT.program), [
      {
        does: "open",
        payer: AT.wallet,
        account: AT.walletStakeTokens,
        owner: AT.wallet,
        mint: AT.stakeToken.mint,
      },
      { does: "deposit" },
    ]);
  });

  test("an account the wallet has is not opened, even when it is empty", async () => {
    for (const stakeTokens of [0n, 7n]) {
      const plan = await planStake(
        walletSnapshot({ stakeTokens }),
        TEN_FOR_A_YEAR,
        planSettings(),
      );
      assert.deepEqual(stepsOf(plan.instructions, AT.program), [
        { does: "deposit" },
      ]);
    }
  });

  test("a pool without reward vaults is given none", async () => {
    const snapshot = modelSnapshot({
      shape: modelShape({ rewards: [] }),
      pool: modelPool({ rewardPools: modelPlaces([]) }),
      rewardAmounts: [],
      wallet: walletSnapshot().wallet,
    });
    const plan = await planStake(snapshot, TEN_FOR_A_YEAR, planSettings());
    /*- The program's own eleven accounts, and no vault after them. */
    assert.equal(plan.instructions.at(-1)?.accounts?.length, 11);
  });

  test("it holds no blockhash, no fee and no transfer of its own", async () => {
    const plan = await planStake(
      walletSnapshot({ stakeTokens: null }),
      TEN_FOR_A_YEAR,
      planSettings(),
    );
    assert.deepEqual(Object.keys(plan).sort(), [
      "instructions",
      "summary",
      "wallet",
    ]);
    assert.ok(
      stepsOf(plan.instructions, AT.program).every(
        (step) => step.does === "open" || step.does === "deposit",
      ),
    );
  });
});

describe("what a planned stake tells the page", () => {
  test("the stake's number, tokens, lock-up and the staking tokens it mints", async () => {
    const plan = await planStake(
      walletSnapshot(),
      TEN_FOR_A_YEAR,
      planSettings(),
    );
    /*- The contract document: 10 tokens for 365 days mint 12.94685
        staking tokens. The weight is 1,294,685,990, so the effective
        stake is 12,946,859,900,000,000. Over 10^9 that is 12,946,859,
        and one more digit goes because the top weight is 2. */
    assert.deepEqual(plan.summary, {
      kind: "stake",
      nonce: 3,
      tokens: { symbol: "GOPHER", decimals: 6, amount: "10000000" },
      stakeTokens: { symbol: "sGOPHER", decimals: 5, amount: "1294685" },
      rewards: [],
      lockupSeconds: 31_536_000,
      unwraps: false,
    });
  });

  test("the shortest lock-up mints a staking token a token, the longest two", async () => {
    /*- 10 tokens at a weight of 1 are 10,000,000 shares, and at 2 are
        20,000,000. A digit is dropped: 10.00000 and 20.00000 staking
        tokens of five decimal places. */
    const rows: ReadonlyArray<readonly [bigint, string]> = [
      [60n, "1000000"],
      [1_095n, "2000000"],
    ];
    for (const [days, minted] of rows) {
      const plan = await planStake(
        walletSnapshot(),
        { amount: 10_000_000n, lockupSeconds: days * DAY, nonce: 0 },
        planSettings(),
      );
      assert.equal(plan.summary.stakeTokens?.amount, minted);
      assert.equal(plan.summary.lockupSeconds, Number(days * DAY));
    }
  });

  test("another pool's weights give another amount of staking tokens", async () => {
    /*- A pool of 1.5 at 30 days to 4 at 130 days: 80 days weigh 2.75.
        10 tokens are 27,500,000 shares. The top weight of 4 drops one
        digit: 2,750,000. */
    const pool = modelPool({
      baseWeight: 1_500_000_000n,
      maxWeight: 4_000_000_000n,
      minDuration: 30n * DAY,
      maxDuration: 130n * DAY,
    });
    const plan = await planStake(
      walletSnapshot({}, { pool }),
      { amount: 10_000_000n, lockupSeconds: 80n * DAY, nonce: 0 },
      planSettings(),
    );
    assert.equal(plan.summary.stakeTokens?.amount, "2750000");
  });

  test("a pool switched to mint no staking tokens mints none", async () => {
    const plan = await planStake(
      walletSnapshot({ stakeTokens: null }, { pool: modelPool({ flags: 8 }) }),
      TEN_FOR_A_YEAR,
      planSettings(),
    );
    assert.deepEqual(plan.summary.stakeTokens, {
      symbol: "sGOPHER",
      decimals: 5,
      amount: "0",
    });
    /*- The program still reads the wallet's staking-token account, so
        it must exist. */
    assert.deepEqual(
      stepsOf(plan.instructions, AT.program).map((step) => step.does),
      ["open", "deposit"],
    );
  });
});

describe("a stake the program would refuse", () => {
  test("a pool with deposits switched off takes no stake", async () => {
    await assert.rejects(
      planStake(
        walletSnapshot({}, { pool: modelPool({ flags: 4 }) }),
        TEN_FOR_A_YEAR,
        planSettings(),
      ),
      refusal(
        "The stake pool is not taking new stakes: its administrator has " +
          "switched deposits off.",
        422,
      ),
    );
  });

  test("an amount of nothing is refused", async () => {
    for (const amount of [0n, -1n]) {
      await assert.rejects(
        planStake(
          walletSnapshot(),
          { ...TEN_FOR_A_YEAR, amount },
          planSettings(),
        ),
        refusal("Enter how much to stake.", 422),
      );
    }
  });

  test("more than the wallet holds is refused, and the message gives both", async () => {
    await assert.rejects(
      planStake(
        walletSnapshot({ tokens: 25_000_000n }),
        { ...TEN_FOR_A_YEAR, amount: 25_000_001n },
        planSettings(),
      ),
      refusal(
        "The wallet holds 25 GOPHER, which is less than the 25.000001 " +
          "GOPHER to stake.",
        422,
      ),
    );
    await assert.rejects(
      planStake(
        walletSnapshot({ tokens: null }),
        { ...TEN_FOR_A_YEAR, amount: 1_234_500_000n },
        planSettings(),
      ),
      refusal(
        "The wallet holds 0 GOPHER, which is less than the 1,234.5 " +
          "GOPHER to stake.",
        422,
      ),
    );
  });

  test("all the wallet holds can be staked", async () => {
    const plan = await planStake(
      walletSnapshot({ tokens: 25_000_000n }),
      { ...TEN_FOR_A_YEAR, amount: 25_000_000n },
      planSettings(),
    );
    assert.equal(plan.summary.tokens?.amount, "25000000");
  });

  test("a lock-up outside the pool's range is refused, with the range", async () => {
    for (const lockupSeconds of [
      0n,
      60n * DAY - 1n,
      1_095n * DAY + 1n,
      5_000n * DAY,
    ]) {
      await assert.rejects(
        planStake(
          walletSnapshot(),
          { ...TEN_FOR_A_YEAR, lockupSeconds },
          planSettings(),
        ),
        refusal("The lock-up must be from 60 to 1095 days.", 422),
      );
    }
  });

  test("the range in the message is the pool's own", async () => {
    const pool = modelPool({
      minDuration: 30n * DAY,
      maxDuration: 130n * DAY,
    });
    await assert.rejects(
      planStake(
        walletSnapshot({}, { pool }),
        { ...TEN_FOR_A_YEAR, lockupSeconds: 131n * DAY },
        planSettings(),
      ),
      refusal("The lock-up must be from 30 to 130 days.", 422),
    );
  });

  test("the pool's shortest and longest lock-ups are both taken", async () => {
    for (const lockupSeconds of [60n * DAY, 1_095n * DAY]) {
      const plan = await planStake(
        walletSnapshot(),
        { ...TEN_FOR_A_YEAR, lockupSeconds },
        planSettings(),
      );
      assert.equal(plan.summary.lockupSeconds, Number(lockupSeconds));
    }
  });

  test("a number past the stakes the app keeps is refused", async () => {
    for (const nonce of [8, 9, -1]) {
      await assert.rejects(
        planStake(
          walletSnapshot(),
          { ...TEN_FOR_A_YEAR, nonce },
          planSettings(),
        ),
        refusal(
          "This app keeps up to 8 stakes for a wallet, and this wallet " +
            "has that many. Unstake one first.",
          422,
        ),
      );
    }
    await assert.rejects(
      planStake(walletSnapshot(), TEN_FOR_A_YEAR, {
        ...planSettings(),
        receiptSlots: 3,
      }),
      refusal(
        "This app keeps up to 3 stakes for a wallet, and this wallet " +
          "has that many. Unstake one first.",
        422,
      ),
    );
  });

  test("the last number the app keeps is taken", async () => {
    const plan = await planStake(
      walletSnapshot(),
      { ...TEN_FOR_A_YEAR, nonce: 7 },
      planSettings(),
    );
    assert.equal(plan.summary.nonce, 7);
  });

  test("a number already in use is refused: the wallet's stakes have changed", async () => {
    await assert.rejects(
      planStake(
        walletSnapshot({ stakes: [modelStake(0), modelStake(3)] }),
        TEN_FOR_A_YEAR,
        planSettings(),
      ),
      refusal(
        "This wallet's stakes have changed since the page last read " +
          "them. They have been read again: check them, then stake " +
          "again if you still mean to.",
        409,
      ),
    );
  });

  test("a number between the wallet's stakes is taken", async () => {
    const plan = await planStake(
      walletSnapshot({ stakes: [modelStake(0), modelStake(2)] }),
      { ...TEN_FOR_A_YEAR, nonce: 1 },
      planSettings(),
    );
    assert.equal(plan.summary.nonce, 1);
  });

  test("a snapshot read without the wallet cannot be planned from", async () => {
    await assert.rejects(
      planStake(modelSnapshot(), TEN_FOR_A_YEAR, planSettings()),
      (error: unknown) =>
        error instanceof Error &&
        error.message === "a plan needs a snapshot read with the wallet",
    );
  });
});
