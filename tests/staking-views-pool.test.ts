/**
 * Tests for the pool's figures as the page shows them
 * (`circulatingOf`, `rewardsNow` and `poolViewOf` in
 * `lib/staking/views.ts`).
 *
 * The known answer is the real pool, saved from mainnet
 * (`helpers/pool-fixture.ts`): its view must give the figures of "What
 * the Pool Held" in `docs/blockchain-contract-info.md`, which were read
 * from the chain at the same time. The other tests use a small pool
 * with round figures (`helpers/staking-model.ts`), and work each
 * expected figure out by hand from the program's rules.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { readShape, readSnapshot } from "../lib/staking/pool-reader.ts";
import type { PoolView } from "../lib/staking/view-types.ts";
import { circulatingOf, poolViewOf, rewardsNow } from "../lib/staking/views.ts";
import {
  CHAIN_TIME,
  poolChain,
  poolSettings,
} from "./helpers/staking-accounts.ts";
import {
  MODEL_TIME,
  model,
  modelPlace,
  modelPlaces,
  modelPool,
  modelShape,
  modelSnapshot,
} from "./helpers/staking-model.ts";

/** The model pool's accounts and tokens. */
const AT = model();

/** A pool with no switch on. */
const NO_FLAGS = {
  escapeHatch: false,
  depositsDisabled: false,
  depositIgnoresStakeTokens: false,
  withdrawIgnoresStakeTokens: false,
};

describe("the circulating supply", () => {
  test("it is the supply less what the burn addresses hold", () => {
    assert.equal(
      circulatingOf({ supply: 5_000_000_000n, burned: 1_250_000_000n }),
      3_750_000_000n,
    );
    assert.equal(
      circulatingOf({ supply: 5_000_000_000n, burned: 0n }),
      5_000_000_000n,
    );
  });

  test("it never falls below nothing", () => {
    assert.equal(circulatingOf({ supply: 7n, burned: 7n }), 0n);
    assert.equal(circulatingOf({ supply: 7n, burned: 8n }), 0n);
    assert.equal(circulatingOf({ supply: 0n, burned: 0n }), 0n);
  });
});

describe("each vault's rewards per effective stake, as a claim now counts them", () => {
  test("a vault that holds what the pool counted keeps the pool's count", () => {
    const pool = modelPool({
      rewardPools: modelPlaces([
        modelPlace(AT.tokenRewards, 11n, 300n),
        modelPlace(AT.solRewards, 7_000_000_000n, 20_000_000_000n),
      ]),
    });
    assert.deepEqual(
      rewardsNow(
        modelSnapshot({ pool, rewardAmounts: [300n, 20_000_000_000n] }),
      ),
      [11n, 7_000_000_000n],
    );
  });

  test("what arrived since the pool's count is shared over the pool's stake", () => {
    /*- The pool's stakes add up to 1,000 shares: 10^18 of effective
        stake. 20 tokens arrive in the first vault, and 50 SOL in the
        second, which had counted 7 × 10^9 with 20 SOL in it.
          20 × 10^6 × 10^18 ÷ 10^18 = 20,000,000
          7 × 10^9 + 50 × 10^9 × 10^18 ÷ 10^18 = 57 × 10^9 */
    const pool = modelPool({
      rewardPools: modelPlaces([
        modelPlace(AT.tokenRewards),
        modelPlace(AT.solRewards, 7_000_000_000n, 20_000_000_000n),
      ]),
    });
    assert.deepEqual(
      rewardsNow(
        modelSnapshot({ pool, rewardAmounts: [20_000_000n, 70_000_000_000n] }),
      ),
      [20_000_000n, 57_000_000_000n],
    );
  });

  test("a pool with no stake counts nothing more, whatever arrived", () => {
    const pool = modelPool({
      totalWeightedStake: 0n,
      rewardPools: modelPlaces([
        modelPlace(AT.tokenRewards, 11n, 0n),
        modelPlace(AT.solRewards, 13n, 0n),
      ]),
    });
    assert.deepEqual(
      rewardsNow(modelSnapshot({ pool, rewardAmounts: [500n, 900n] })),
      [11n, 13n],
    );
  });

  test("the figures follow the vaults in use, whatever places lie empty", () => {
    /*- The second vault sits in the pool's third place. What it holds
        is still the second of the amounts read. */
    const pool = modelPool({
      rewardPools: modelPlaces([
        modelPlace(AT.tokenRewards, 5n),
        null,
        modelPlace(AT.solRewards, 9n),
      ]),
    });
    assert.deepEqual(
      rewardsNow(modelSnapshot({ pool, rewardAmounts: [0n, 3_000_000_000n] })),
      [5n, 3_000_000_009n],
    );
  });

  test("a pool without reward vaults has no figure", () => {
    const pool = modelPool({ rewardPools: modelPlaces([]) });
    assert.deepEqual(
      rewardsNow(modelSnapshot({ pool, rewardAmounts: [] })),
      [],
    );
  });
});

describe("the real pool's view", () => {
  /**
   * The view of the saved pool, read from a chain held in memory.
   *
   * @returns The pool's view, its first transaction's time unknown.
   */
  async function realView(): Promise<PoolView> {
    const chain = poolChain();
    const settings = poolSettings();
    const shape = await readShape(chain.client, settings);
    const snapshot = await readSnapshot(chain.client, settings, shape, null);
    return poolViewOf(snapshot, null);
  }

  test("it gives the document's tokens staked, in existence and in shares", async () => {
    const view = await realView();
    /*- "GOFURS staked: 468.686838", "GOFURS in existence:
        4,617.602844, so 10.15% was staked", "Shares in all:
        752.775092", "Average weight: 1.606", "sGOFURS in existence:
        750.97850". */
    assert.equal(view.staked, "468686838");
    assert.equal(view.supply, "4617602844");
    assert.equal((view.stakedShare * 100).toFixed(2), "10.15");
    assert.equal(view.totalShares, "752775092");
    assert.equal(view.averageWeight.toFixed(3), "1.606");
    assert.equal(view.stakeSupply, "75097850");
  });

  test("it gives the document's rewards, waiting and counted for one share", async () => {
    const view = await realView();
    /*- "GOFURS waiting to be claimed: 0.319881", "SOL waiting to be
        claimed: 252.987925844", "GOFURS counted for one share, since
        the start: 0.028901", "SOL counted for one share: 1.885873523".
        One share is one whole token at the pool's base weight of 1. */
    assert.deepEqual(
      view.rewards.map((reward) => [
        reward.index,
        reward.waiting,
        reward.perTokenAtBaseWeight,
      ]),
      [
        [0, "319881", "28901"],
        [1, "252987925844", "1885873523"],
      ],
    );
    /*- The pool had counted all that its vaults held. */
    assert.deepEqual(
      view.rewards.map((reward) => reward.uncounted),
      ["0", "0"],
    );
  });

  test("it gives the document's weights, lock-ups and switches", async () => {
    const view = await realView();
    /*- A weight of 1 at 60 days, 2 at 1,095 days, and no switch on. */
    assert.equal(view.baseWeight, 1);
    assert.equal(view.maxWeight, 2);
    assert.equal(view.minLockupSeconds, 60 * 86_400);
    assert.equal(view.maxLockupSeconds, 1_095 * 86_400);
    assert.deepEqual(view.flags, NO_FLAGS);
  });

  test("its time is the chain's clock, in milliseconds", async () => {
    const view = await realView();
    assert.equal(view.chainTime, Number(CHAIN_TIME) * 1_000);
    assert.equal(
      new Date(view.chainTime).toISOString(),
      "2027-01-01T00:00:00.000Z",
    );
    assert.equal(view.slot, "1000");
  });
});

describe("a pool's view", () => {
  test("it gives every figure of the snapshot, as the page reads them", () => {
    /*- The model pool: 625 tokens staked of 5,000 in existence, an
        eighth. Its 1,000 shares over its 625 tokens weigh 1.6 on
        average. */
    assert.deepEqual(poolViewOf(modelSnapshot(), null), {
      slot: "4321",
      chainTime: 1_798_761_600_000,
      openedAt: null,
      token: AT.token,
      stakeToken: AT.stakeToken,
      staked: "625000000",
      supply: "5000000000",
      burned: "0",
      circulating: "5000000000",
      stakedShare: 0.125,
      totalShares: "1000000000",
      stakeSupply: "100000000",
      averageWeight: 1.6,
      baseWeight: 1,
      maxWeight: 2,
      minLockupSeconds: 5_184_000,
      maxLockupSeconds: 94_608_000,
      flags: NO_FLAGS,
      rewards: [
        {
          index: 0,
          vault: AT.tokenRewards,
          token: AT.token,
          waiting: "0",
          uncounted: "0",
          perTokenAtBaseWeight: "0",
        },
        {
          index: 1,
          vault: AT.solRewards,
          token: AT.wrappedSol,
          waiting: "0",
          uncounted: "0",
          perTokenAtBaseWeight: "0",
        },
      ],
    });
  });

  test("its times are in milliseconds, the pool's opening among them", () => {
    /*- 2024-04-11 00:00 UTC is 1,712,793,600 seconds after 1970. */
    const view = poolViewOf(
      modelSnapshot({ slot: 9n, chainTime: MODEL_TIME + 5n }),
      1_712_793_600n,
    );
    assert.equal(view.slot, "9");
    assert.equal(view.chainTime, 1_798_761_605_000);
    assert.equal(view.openedAt, 1_712_793_600_000);
    assert.equal(
      new Date(view.openedAt ?? 0).toISOString(),
      "2024-04-11T00:00:00.000Z",
    );
  });

  test("burned tokens leave the circulating supply, and raise the share staked", () => {
    /*- 1,000 of the 5,000 tokens are burned. The 625 staked are then
        625 of 4,000. */
    const view = poolViewOf(modelSnapshot({ burned: 1_000_000_000n }), null);
    assert.equal(view.burned, "1000000000");
    assert.equal(view.supply, "5000000000");
    assert.equal(view.circulating, "4000000000");
    assert.equal(view.stakedShare, 0.15625);
  });

  test("an empty pool has no shares, no average weight and no share staked", () => {
    const view = poolViewOf(
      modelSnapshot({
        pool: modelPool({ totalWeightedStake: 0n }),
        vaultAmount: 0n,
        stakeSupply: 0n,
        rewardAmounts: [0n, 4_000n],
      }),
      null,
    );
    assert.equal(view.staked, "0");
    assert.equal(view.totalShares, "0");
    assert.equal(view.averageWeight, 0);
    assert.equal(view.stakedShare, 0);
    /*- A reward that arrives while nobody stakes is counted for
        nobody. */
    assert.equal(view.rewards[1]?.waiting, "4000");
    assert.equal(view.rewards[1]?.perTokenAtBaseWeight, "0");
  });

  test("its weights and lock-ups are the pool's own", () => {
    const view = poolViewOf(
      modelSnapshot({
        pool: modelPool({
          baseWeight: 1_500_000_000n,
          maxWeight: 4_000_000_000n,
          minDuration: 30n * 86_400n,
          maxDuration: 130n * 86_400n,
        }),
      }),
      null,
    );
    assert.equal(view.baseWeight, 1.5);
    assert.equal(view.maxWeight, 4);
    assert.equal(view.minLockupSeconds, 2_592_000);
    assert.equal(view.maxLockupSeconds, 11_232_000);
  });

  test("its switches are the pool's", () => {
    const view = poolViewOf(
      modelSnapshot({ pool: modelPool({ flags: 1 + 4 }) }),
      null,
    );
    assert.deepEqual(view.flags, {
      ...NO_FLAGS,
      escapeHatch: true,
      depositsDisabled: true,
    });
  });
});

describe("a pool's rewards in its view", () => {
  /** The model pool, whose SOL vault had counted 7 × 10^9 at 20 SOL. */
  const counted = modelPool({
    rewardPools: modelPlaces([
      modelPlace(AT.tokenRewards),
      modelPlace(AT.solRewards, 7_000_000_000n, 20_000_000_000n),
    ]),
  });

  test("a vault's balance waits to be claimed, and the part not yet counted is told apart", () => {
    const view = poolViewOf(
      modelSnapshot({
        pool: counted,
        rewardAmounts: [20_000_000n, 70_000_000_000n],
      }),
      null,
    );
    assert.deepEqual(
      view.rewards.map((reward) => [reward.waiting, reward.uncounted]),
      [
        ["20000000", "20000000"],
        ["70000000000", "50000000000"],
      ],
    );
  });

  test("one whole token at the base weight has earned its share of each count", () => {
    /*- One whole token at a weight of 1 is 10^15 of effective stake:
        a thousandth of a millionth of the pool's 10^18. With the
        counts now at 20,000,000 and 57 × 10^9, it has earned
        20,000,000 × 10^15 ÷ 10^18 = 20,000 and 57,000,000. */
    const view = poolViewOf(
      modelSnapshot({
        pool: counted,
        rewardAmounts: [20_000_000n, 70_000_000_000n],
      }),
      null,
    );
    assert.deepEqual(
      view.rewards.map((reward) => reward.perTokenAtBaseWeight),
      ["20000", "57000000"],
    );
  });

  test("at a base weight of 1.5, one whole token earns half as much again", () => {
    const view = poolViewOf(
      modelSnapshot({
        pool: { ...counted, baseWeight: 1_500_000_000n },
        rewardAmounts: [20_000_000n, 70_000_000_000n],
      }),
      null,
    );
    assert.deepEqual(
      view.rewards.map((reward) => reward.perTokenAtBaseWeight),
      ["30000", "85500000"],
    );
  });

  test("a token of other decimal places is still counted by the whole token", () => {
    /*- With two decimal places a whole token is 100 units: 10^11 of
        effective stake at a weight of 1, so 57 × 10^9 × 10^11 ÷ 10^18
        = 5,700. */
    const shape = modelShape({ token: { ...AT.token, decimals: 2 } });
    const view = poolViewOf(
      modelSnapshot({
        shape,
        pool: counted,
        rewardAmounts: [0n, 70_000_000_000n],
      }),
      null,
    );
    assert.equal(view.rewards[1]?.perTokenAtBaseWeight, "5700");
  });

  test("a vault that holds less than was counted has nothing uncounted", () => {
    const view = poolViewOf(
      modelSnapshot({ pool: counted, rewardAmounts: [0n, 15_000_000_000n] }),
      null,
    );
    assert.equal(view.rewards[1]?.waiting, "15000000000");
    assert.equal(view.rewards[1]?.uncounted, "0");
    assert.equal(view.rewards[1]?.perTokenAtBaseWeight, "7000000");
  });

  test("each reward keeps its vault's place, token and address", () => {
    const pool = modelPool({
      rewardPools: modelPlaces([
        modelPlace(AT.tokenRewards),
        null,
        modelPlace(AT.solRewards, 0n, 1_000n),
      ]),
    });
    const shape = modelShape({
      rewards: [
        { index: 0, vault: AT.tokenRewards, token: AT.token },
        { index: 2, vault: AT.solRewards, token: AT.wrappedSol },
      ],
    });
    const view = poolViewOf(
      modelSnapshot({ pool, shape, rewardAmounts: [0n, 4_000n] }),
      null,
    );
    assert.deepEqual(view.rewards[1], {
      index: 2,
      vault: AT.solRewards,
      token: AT.wrappedSol,
      waiting: "4000",
      /*- 4,000 held, of which 1,000 were counted. */
      uncounted: "3000",
      /*- 3,000 × 10^18 ÷ 10^18 = 3,000 a unit of effective stake, and
          3,000 × 10^15 ÷ 10^18 = 3 for a whole token. */
      perTokenAtBaseWeight: "3",
    });
  });

  test("a pool without reward vaults shows none", () => {
    const view = poolViewOf(
      modelSnapshot({
        pool: modelPool({ rewardPools: modelPlaces([]) }),
        shape: modelShape({ rewards: [] }),
        rewardAmounts: [],
      }),
      null,
    );
    assert.deepEqual(view.rewards, []);
  });
});
