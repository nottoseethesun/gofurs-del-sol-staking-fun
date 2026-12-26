/**
 * Tests for a wallet's stakes and a stake being considered, as the
 * page shows them (`stakeViewsOf`, `walletViewOf` and `previewOf` in
 * `lib/staking/views.ts`).
 *
 * The pool is a small one with round figures
 * (`helpers/staking-model.ts`), which follows the GOFURS pool's rule.
 * Each expected figure is worked out by hand from the rules of
 * `docs/blockchain-contract-info.md`: shares are tokens times weight,
 * a reward is shared by shares, and a stake mints its shares in
 * staking tokens with one digit dropped.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { previewOf, stakeViewsOf, walletViewOf } from "../lib/staking/views.ts";
import type { PoolSnapshot } from "../lib/staking/pool-reader.ts";
import type {
  PreviewView,
  StakeView,
  WalletView,
} from "../lib/staking/view-types.ts";
import {
  DAY,
  MODEL_TIME,
  STAKED_AT,
  fakeSeaCreatures,
  model,
  modelPlace,
  modelPlaces,
  modelPool,
  modelShape,
  modelSnapshot,
  modelStake,
  modelWallet,
  walletSnapshot,
  type ModelHoldings,
} from "./helpers/staking-model.ts";

/** The model pool's accounts and tokens. */
const AT = model();

/** 10 tokens for 60 days: a weight of 1, so 10 shares. */
const SHORT = { lockupDuration: 60n * DAY, effectiveStake: 10n ** 16n };

/** What arrives in the two reward vaults: 20 tokens and 50 SOL. */
const ARRIVED = [20_000_000n, 50_000_000_000n];

/**
 * The views of the model wallet's stakes.
 *
 * @param holdings - What the wallet holds.
 * @param changes - The snapshot's fields a test sets itself.
 * @returns Each stake's view.
 */
function stakeViews(
  holdings: ModelHoldings,
  changes: Partial<PoolSnapshot> = {},
): ReadonlyArray<StakeView> {
  const wallet = modelWallet(holdings);
  return stakeViewsOf(modelSnapshot({ wallet, ...changes }), wallet);
}

/**
 * The view of the model wallet.
 *
 * @param holdings - What the wallet holds.
 * @param changes - The snapshot's fields a test sets itself.
 * @returns The wallet's view, with shares named by a fake.
 */
async function walletView(
  holdings: ModelHoldings,
  changes: Partial<PoolSnapshot> = {},
): Promise<WalletView> {
  const wallet = modelWallet(holdings);
  return walletViewOf(
    modelSnapshot({ wallet, ...changes }),
    wallet,
    8,
    fakeSeaCreatures().creatures,
  );
}

describe("a stake's view", () => {
  test("it gives the stake's figures, as the page reads them", () => {
    /*- 10 tokens for 365 days weigh 1.29468599, so 12.946859 shares:
        12,946,859,900,000,000 of the pool's 10^18. Made on
        2026-06-01, the stake is locked until 2027-06-01. */
    assert.deepEqual(stakeViews({ stakes: [modelStake(0)] }), [
      {
        nonce: 0,
        receipt: modelStake(0).address,
        amount: "10000000",
        shares: "12946859",
        weight: 1.29468599,
        lockupSeconds: 31_536_000,
        depositedAt: 1_780_272_000_000,
        unlocksAt: 1_811_808_000_000,
        unlocked: false,
        stakeTokens: "1294685",
        poolShare: 0.0129468599,
        claimable: ["0", "0"],
      },
    ]);
  });

  test("its times are when it was made and when its lock-up ends", () => {
    const [view] = stakeViews({ stakes: [modelStake(0)] });
    assert.ok(view !== undefined);
    assert.equal(
      new Date(view.depositedAt).toISOString(),
      "2026-06-01T00:00:00.000Z",
    );
    assert.equal(
      new Date(view.unlocksAt).toISOString(),
      "2027-06-01T00:00:00.000Z",
    );
  });

  test("the shortest lock-up weighs 1 and the longest 2", () => {
    const views = stakeViews({
      stakes: [
        modelStake(0, SHORT),
        modelStake(1, {
          lockupDuration: 1_095n * DAY,
          effectiveStake: 2n * 10n ** 16n,
        }),
      ],
    });
    assert.deepEqual(
      views.map((view) => [view.weight, view.shares, view.stakeTokens]),
      [
        [1, "10000000", "1000000"],
        [2, "20000000", "2000000"],
      ],
    );
  });

  test("it may claim its share of what arrived, counted or not", () => {
    /*- Of 20 tokens and 50 SOL for 1,000 shares, 12.946859 shares
        earn 258,937 units of the token and 647,342,995 lamports. */
    const [view] = stakeViews(
      { stakes: [modelStake(0)] },
      { rewardAmounts: ARRIVED },
    );
    assert.deepEqual(view?.claimable, ["258937", "647342995"]);
  });

  test("it may claim only the rise since its own count", () => {
    const pool = modelPool({
      rewardPools: modelPlaces([
        modelPlace(AT.tokenRewards),
        modelPlace(AT.solRewards, 7_000_000_000n, 20_000_000_000n),
      ]),
    });
    const stake = modelStake(0, {
      ...SHORT,
      claimedAmounts: [0n, 7_000_000_000n, 0n, 0n, 0n, 0n, 0n, 0n, 0n, 0n],
    });
    /*- The count is 7 × 10^9, as the stake recorded, while the vault
        holds the 20 SOL that were counted: nothing to claim. With 70
        SOL in the vault, 50 are shared: 0.5 SOL for 10 shares. */
    const before = stakeViews(
      { stakes: [stake] },
      { pool, rewardAmounts: [0n, 20_000_000_000n] },
    );
    const after = stakeViews(
      { stakes: [stake] },
      { pool, rewardAmounts: [0n, 70_000_000_000n] },
    );
    assert.deepEqual(before[0]?.claimable, ["0", "0"]);
    assert.deepEqual(after[0]?.claimable, ["0", "500000000"]);
  });

  test("its count for a vault is read from the vault's place in the pool", () => {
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
      ...SHORT,
      claimedAmounts: [
        0n,
        49_000_000_000n,
        10_000_000_000n,
        ...[0n, 0n, 0n, 0n, 0n, 0n, 0n],
      ],
    });
    /*- The stake recorded 10 × 10^9 for the pool's third place, where
        the SOL vault is. It is paid for the other 40 × 10^9. */
    const [view] = stakeViews(
      { stakes: [stake] },
      { pool, shape, rewardAmounts: [0n, 50_000_000_000n] },
    );
    assert.deepEqual(view?.claimable, ["0", "400000000"]);
  });

  test("it is locked until the second its lock-up ends, by the chain's clock", () => {
    const unlocksAt = STAKED_AT + 365n * DAY;
    const at = (chainTime: bigint): boolean | undefined =>
      stakeViews({ stakes: [modelStake(0)] }, { chainTime })[0]?.unlocked;
    assert.equal(at(MODEL_TIME), false);
    assert.equal(at(unlocksAt - 1n), false);
    assert.equal(at(unlocksAt), true);
    assert.equal(at(unlocksAt + 1n), true);
  });

  test("with the pool's escape hatch on, its lock-up still runs to the date it was made for", () => {
    /*- The pool's view says that the hatch is open. That a stake can be
        unstaked early does not end its lock-up. */
    const [view] = stakeViews(
      { stakes: [modelStake(0)] },
      { pool: modelPool({ flags: 1 }) },
    );
    assert.equal(view?.unlocked, false);
    assert.equal(view?.unlocksAt, 1_811_808_000_000);
  });

  test("in a pool switched to burn no staking tokens, unstaking it burns none", () => {
    /*- The contract document, of the pool's switch of value 16: "A
        withdrawal burns no staking tokens". */
    const [view] = stakeViews(
      { stakes: [modelStake(0)] },
      { pool: modelPool({ flags: 16 }) },
    );
    assert.equal(view?.stakeTokens, "0");
    assert.equal(view?.shares, "12946859");
  });

  test("the pool's other switches leave what unstaking burns as it is", () => {
    for (const flags of [1, 4, 8]) {
      const [view] = stakeViews(
        { stakes: [modelStake(0)] },
        { pool: modelPool({ flags }) },
      );
      assert.equal(view?.stakeTokens, "1294685");
    }
  });

  test("it keeps earning after its lock-up has ended", () => {
    const [view] = stakeViews(
      { stakes: [modelStake(0, SHORT)] },
      { rewardAmounts: ARRIVED },
    );
    assert.equal(view?.unlocked, true);
    assert.deepEqual(view?.claimable, ["200000", "500000000"]);
  });

  test("a wallet's stakes come in the order of their numbers", () => {
    const views = stakeViews({
      stakes: [modelStake(0), modelStake(2, SHORT), modelStake(5)],
    });
    assert.deepEqual(
      views.map((view) => [view.nonce, view.receipt]),
      [
        [0, modelStake(0).address],
        [2, modelStake(2).address],
        [5, modelStake(5).address],
      ],
    );
  });

  test("a wallet without stakes has no views", () => {
    assert.deepEqual(stakeViews({}), []);
  });
});

describe("a wallet's view", () => {
  test("a wallet without stakes shows what it holds, and no share of the pool", async () => {
    const view = await walletView({
      lamports: 3_000_000_000n,
      tokens: 25_000_000n,
      stakeTokens: null,
      wrappedSol: 5_000n,
    });
    /*- 25 tokens of the 5,000 in existence are 0.5%. */
    assert.deepEqual(view, {
      address: AT.wallet,
      lamports: "3000000000",
      tokens: { address: AT.walletTokens, exists: true, amount: "25000000" },
      stakeTokens: {
        address: AT.walletStakeTokens,
        exists: false,
        amount: "0",
      },
      rewards: [
        { address: AT.walletTokens, exists: true, amount: "25000000" },
        { address: AT.walletSol, exists: true, amount: "5000" },
      ],
      stakes: [],
      staked: "0",
      shares: "0",
      claimable: ["0", "0"],
      ofSupply: { share: 0.005, seaCreature: "creature of 0.005" },
      ofPool: { share: 0, seaCreature: "creature of 0" },
      freeNonce: 0,
      slotsLookedUp: 8,
      stakeTokensShort: "0",
    });
  });

  test("its stakes are summed: tokens, shares and what they may claim", async () => {
    /*- Two stakes of 10 tokens, of 12.946859 and of 10 shares. Of 20
        tokens and 50 SOL they earn 258,937 + 200,000 units of the
        token and 647,342,995 + 500,000,000 lamports. */
    const view = await walletView(
      {
        stakes: [modelStake(0), modelStake(1, SHORT)],
        stakeTokens: 2_294_685n,
      },
      { rewardAmounts: ARRIVED },
    );
    assert.equal(view.staked, "20000000");
    assert.equal(view.shares, "22946859");
    assert.deepEqual(view.claimable, ["458937", "1147342995"]);
    assert.deepEqual(
      view.stakes.map((stake) => stake.nonce),
      [0, 1],
    );
    assert.equal(view.freeNonce, 2);
  });

  test("its share of the supply counts its tokens, staked or not", async () => {
    /*- 25 tokens held and 20 staked are 45 of 5,000: 0.9%. With 500
        burned, they are 45 of 4,500: 1%. */
    const holdings = { stakes: [modelStake(0), modelStake(1, SHORT)] };
    assert.equal((await walletView(holdings)).ofSupply.share, 0.009);
    assert.equal(
      (await walletView(holdings, { burned: 500_000_000n })).ofSupply.share,
      0.01,
    );
  });

  test("its share of the pool is its shares over the pool's", async () => {
    const view = await walletView({
      stakes: [modelStake(0), modelStake(1, SHORT)],
    });
    /*- 22.946859 of 1,000 shares. */
    assert.deepEqual(view.ofPool, {
      share: 0.0229468599,
      seaCreature: "creature of 0.0229468599",
    });
  });

  test("each share is named by the namer it is given", async () => {
    const wallet = modelWallet({ stakes: [modelStake(0, SHORT)] });
    const namer = fakeSeaCreatures();
    const view = await walletViewOf(
      modelSnapshot({ wallet }),
      wallet,
      8,
      namer.creatures,
    );
    /*- 35 of 5,000 tokens, and 10 of 1,000 shares. */
    assert.deepEqual(
      namer.asked.toSorted((a, b) => a - b),
      [0.007, 0.01],
    );
    assert.equal(view.ofSupply.seaCreature, "creature of 0.007");
    assert.equal(view.ofPool.seaCreature, "creature of 0.01");
  });

  test("it says how many staking tokens the wallet lacks to unstake everything", async () => {
    /*- The two stakes minted 12.94685 and 10.00000 staking tokens:
        2,294,685 units. A wallet with 2,000,000 lacks 294,685. */
    const stakes = [modelStake(0), modelStake(1, SHORT)];
    const short = await walletView({ stakes, stakeTokens: 2_000_000n });
    assert.equal(short.stakeTokensShort, "294685");
    const none = await walletView({ stakes, stakeTokens: null });
    assert.equal(none.stakeTokensShort, "2294685");
    for (const stakeTokens of [2_294_685n, 9_000_000n]) {
      const enough = await walletView({ stakes, stakeTokens });
      assert.equal(enough.stakeTokensShort, "0");
    }
  });

  test("a pool that burns no staking tokens leaves the wallet short of none", async () => {
    const view = await walletView(
      { stakes: [modelStake(0)], stakeTokens: null },
      { pool: modelPool({ flags: 16 }) },
    );
    assert.equal(view.stakeTokensShort, "0");
  });

  test("it passes on the next stake's number and the slots looked up", async () => {
    const wallet = modelWallet({ stakes: [modelStake(0)], freeNonce: null });
    const view = await walletViewOf(
      modelSnapshot({ wallet }),
      wallet,
      3,
      fakeSeaCreatures().creatures,
    );
    assert.equal(view.freeNonce, null);
    assert.equal(view.slotsLookedUp, 3);
  });
});

describe("a stake being considered", () => {
  /**
   * The preview of a stake in the model pool.
   *
   * @param amount - The tokens to stake.
   * @param days - The lock-up asked for, in days.
   * @param snapshot - The pool, and the wallet when one is named.
   * @returns What the stake would be.
   */
  async function preview(
    amount: bigint,
    days: bigint,
    snapshot: PoolSnapshot = modelSnapshot(),
  ): Promise<PreviewView> {
    return previewOf(
      snapshot,
      amount,
      days * DAY,
      fakeSeaCreatures().creatures,
    );
  }

  test("10 tokens for 365 days are what the contract document says", async () => {
    /*- A weight of 1.29468599, so 12.946859 shares, and 12.94685
        staking tokens. */
    const view = await preview(10_000_000n, 365n);
    assert.equal(view.amount, "10000000");
    assert.equal(view.lockupSeconds, 31_536_000);
    assert.equal(view.weight, 1.29468599);
    assert.equal(view.shares, "12946859");
    assert.equal(view.stakeTokens, "1294685");
  });

  test("with no wallet named, it gives the stake's own figures and shares", async () => {
    /*- 250 tokens for 60 days: a weight of 1, so 250 shares. Added to
        the pool's 1,000 they are 250 of 1,250, a fifth. They are 250
        of the 5,000 tokens in existence, a twentieth. Staked at the
        model's clock, 2027-01-01, they unlock on 2027-03-02. */
    assert.deepEqual(await preview(250_000_000n, 60n), {
      amount: "250000000",
      lockupSeconds: 5_184_000,
      weight: 1,
      shares: "250000000",
      stakeTokens: "25000000",
      unlocksAt: 1_803_945_600_000,
      stakeOfSupply: { share: 0.05, seaCreature: "creature of 0.05" },
      stakeOfPool: { share: 0.2, seaCreature: "creature of 0.2" },
      walletOfPool: null,
      walletOfPoolNow: null,
    });
  });

  test("its lock-up would end that long after the chain's clock", async () => {
    const view = await preview(250_000_000n, 60n);
    assert.equal(
      new Date(view.unlocksAt).toISOString(),
      "2027-03-02T00:00:00.000Z",
    );
    const later = await preview(
      250_000_000n,
      60n,
      modelSnapshot({ chainTime: MODEL_TIME + 86_400n }),
    );
    assert.equal(
      new Date(later.unlocksAt).toISOString(),
      "2027-03-03T00:00:00.000Z",
    );
  });

  test("with a wallet named, it gives the wallet's share now and after", async () => {
    /*- The wallet has 10 shares of the pool's 1,000: 1%. With 250
        more it has 260 of 1,250: 20.8%. */
    const view = await preview(
      250_000_000n,
      60n,
      walletSnapshot({ stakes: [modelStake(0, SHORT)] }),
    );
    assert.deepEqual(view.walletOfPoolNow, {
      share: 0.01,
      seaCreature: "creature of 0.01",
    });
    assert.deepEqual(view.walletOfPool, {
      share: 0.208,
      seaCreature: "creature of 0.208",
    });
    assert.equal(view.stakeOfPool.share, 0.2);
  });

  test("a wallet without stakes has no share now, and the stake's share after", async () => {
    const view = await preview(250_000_000n, 60n, walletSnapshot());
    assert.equal(view.walletOfPoolNow?.share, 0);
    assert.equal(view.walletOfPool?.share, 0.2);
  });

  test("a lock-up longer than the pool's longest counts as the longest", async () => {
    const view = await preview(10_000_000n, 2_000n);
    assert.equal(view.lockupSeconds, 94_608_000);
    assert.equal(view.weight, 2);
    assert.equal(view.shares, "20000000");
    assert.equal(view.stakeTokens, "2000000");
    /*- 1,095 days after 2027-01-01, which holds one leap day. */
    assert.equal(
      new Date(view.unlocksAt).toISOString(),
      "2029-12-31T00:00:00.000Z",
    );
  });

  test("a lock-up shorter than the pool's shortest is refused", async () => {
    await assert.rejects(
      previewOf(
        modelSnapshot(),
        10_000_000n,
        60n * DAY - 1n,
        fakeSeaCreatures().creatures,
      ),
      (error: unknown) =>
        error instanceof RangeError &&
        error.message === "the lock-up is shorter than the pool's shortest",
    );
  });

  test("burned tokens are left out of the supply the stake is a share of", async () => {
    /*- 250 of the 4,000 tokens not burned. */
    const view = await preview(
      250_000_000n,
      60n,
      modelSnapshot({ burned: 1_000_000_000n }),
    );
    assert.equal(view.stakeOfSupply.share, 0.0625);
  });

  test("in an empty pool, the stake would be the whole pool", async () => {
    const view = await preview(
      250_000_000n,
      60n,
      modelSnapshot({ pool: modelPool({ totalWeightedStake: 0n }) }),
    );
    assert.equal(view.stakeOfPool.share, 1);
  });

  test("in a pool switched to mint no staking tokens, it would mint none", async () => {
    /*- The contract document, of the pool's switch of value 8: "A new
        stake mints no staking tokens". */
    const view = await preview(
      10_000_000n,
      365n,
      modelSnapshot({ pool: modelPool({ flags: 8 }) }),
    );
    assert.equal(view.stakeTokens, "0");
    assert.equal(view.shares, "12946859");
  });
});
