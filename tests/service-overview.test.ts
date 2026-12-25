/**
 * Tests of what the staking service tells the page about the pool, a
 * wallet's place in it, and a stake being considered
 * (`lib/staking/service.ts`: `overview` and `preview`).
 *
 * The pool is the saved one, on a chain held in memory. Its figures
 * are those of `docs/blockchain-contract-info.md`, "What the Pool
 * Held": 468.686838 GOFURS staked of 4,617.602844 in existence, for
 * 752.775092 shares, with 1.885873523 SOL and 0.028901 GOFURS counted
 * for one share. The wallet is the hand-worked one of
 * `helpers/service-wallet.ts`. A stake's weight and shares follow the
 * same document's table: 10 GOFURS for 365 days have 12.946859 shares.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { decodeStakePool } from "../lib/staking/layouts.ts";
import { UserError } from "../lib/user-error.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import { CLOCK_START } from "./helpers/fake-clock.ts";
import { POOL_LABELS, poolAccount } from "./helpers/pool-fixture.ts";
import { serviceHarness } from "./helpers/service-fakes.ts";
import { walletWorld } from "./helpers/service-wallet.ts";
import {
  DAY,
  GOFURS,
  SOL,
  WORLD_TIME,
  serviceWorld,
  type ServiceWorld,
} from "./helpers/service-world.ts";

/** What the service says when a stake being considered cannot be. */
const NOT_A_STAKE = {
  name: "UserError",
  status: 422,
  message: "Enter an amount above zero and a lock-up the pool allows.",
};

/**
 * How the saved pool's two tokens are shown in a world.
 *
 * @param world - The world.
 * @returns The staked token, the staking token and wrapped SOL.
 */
function tokensOf(world: ServiceWorld) {
  return {
    gofurs: {
      mint: world.pool.mint,
      symbol: "GOFURS",
      name: "Gofurs for tests",
      decimals: 6,
    },
    stakeToken: {
      mint: world.stakeMint,
      symbol: "sGOFURS",
      name: "Staked Gofurs for tests",
      decimals: 5,
    },
    sol: {
      mint: world.wrappedSol,
      symbol: "SOL",
      name: "Wrapped SOL for tests",
      decimals: 9,
    },
  };
}

describe("overview: the pool", () => {
  test("the pool's figures are those the chain holds", async () => {
    const world = serviceWorld();
    const { service } = serviceHarness(world);
    const tokens = tokensOf(world);
    const view = await service.overview(null, false);
    assert.deepEqual(view.pool, {
      slot: "1000",
      chainTime: 1_800_000_000_000,
      openedAt: null,
      token: tokens.gofurs,
      stakeToken: tokens.stakeToken,
      staked: "468686838",
      supply: "4617602844",
      burned: "0",
      circulating: "4617602844",
      stakedShare: 0.10150003234,
      totalShares: "752775092",
      stakeSupply: "75097850",
      averageWeight: 1.606136617693,
      baseWeight: 1,
      maxWeight: 2,
      minLockupSeconds: 5_184_000,
      maxLockupSeconds: 94_608_000,
      flags: {
        escapeHatch: false,
        depositsDisabled: false,
        depositIgnoresStakeTokens: false,
        withdrawIgnoresStakeTokens: false,
      },
      rewards: [
        {
          index: 0,
          vault: world.tokenRewards.vault,
          token: tokens.gofurs,
          waiting: "319881",
          uncounted: "0",
          perTokenAtBaseWeight: "28901",
        },
        {
          index: 1,
          vault: world.solRewards.vault,
          token: tokens.sol,
          waiting: "252987925844",
          uncounted: "0",
          perTokenAtBaseWeight: "1885873523",
        },
      ],
    });
  });

  test("with no wallet named there is no wallet, and no transaction", async () => {
    const world = serviceWorld();
    const { service } = serviceHarness(world);
    const view = await service.overview(null, false);
    assert.equal(view.wallet, null);
    assert.equal(view.transaction, null);
    assert.deepEqual(view.prices, {});
  });

  test("the accounts listed are the ones the pool itself names", async () => {
    const world = serviceWorld();
    const { service } = serviceHarness(world);
    const pool = decodeStakePool(
      poolAccount(world.fixture, POOL_LABELS.pool).data,
    );
    const view = await service.overview(null, false);
    assert.deepEqual(
      view.accounts.map(({ label, address }) => [label, address]),
      [
        ["Staking program", world.fixture.program],
        [POOL_LABELS.pool, world.pool.stakePool],
        [POOL_LABELS.token, world.pool.mint],
        [POOL_LABELS.stakeToken, world.stakeMint],
        [POOL_LABELS.vault, world.vault],
        [POOL_LABELS.tokenRewards, world.tokenRewards.vault],
        [POOL_LABELS.solRewards, world.solRewards.vault],
        ["Pool authority", pool.authority],
        ["Pool creator", pool.creator],
      ],
    );
    for (const { about } of view.accounts) {
      assert.match(about, /^[A-Z].*\.$/s);
    }
  });

  test("the configured burn addresses are listed, and their tokens leave the circulating supply", async () => {
    const { world, burn } = await walletWorld();
    const { service } = serviceHarness(world);
    const view = await service.overview(null, false);
    assert.deepEqual(view.accounts.at(-1), {
      label: "Burn address",
      address: burn,
      about:
        "No one holds this address's key. GOFURS sent to it is gone for good, so the app leaves it out of the circulating supply.",
    });
    assert.equal(view.pool.burned, "617602844");
    assert.equal(view.pool.circulating, "4000000000");
    /*- 468.686838 staked of 4,000 in circulation. */
    assert.equal(view.pool.stakedShare, 0.1171717095);
  });

  test("when the pool opened is told once the pool's past has been read", async () => {
    const world = serviceWorld();
    const { service, history } = serviceHarness(world);
    assert.equal((await service.overview(null, false)).pool.openedAt, null);
    history.opened = 1_712_800_000n;
    assert.equal(
      (await service.overview(null, false)).pool.openedAt,
      1_712_800_000_000,
    );
  });

  test("an overview starts no reading of the pool's past, which the page's browser may have kept", async () => {
    const world = serviceWorld();
    const { service, history } = serviceHarness(world);
    await service.overview(null, false);
    await service.overview(null, true);
    /*- Only a read of the Stats figures brings the pool's past up to
        date. The page hands over what its browser kept before it asks
        for those. */
    assert.equal(history.catchUps, 0);
    assert.deepEqual(history.seeded, []);
  });

  test("the prices are handed on as they are known", async () => {
    const world = serviceWorld();
    const { service, prices } = serviceHarness(world);
    prices[world.pool.mint] = {
      usd: 0.0125,
      at: CLOCK_START - 60_000,
      source: "A price service",
    };
    const view = await service.overview(null, false);
    assert.deepEqual(view.prices, {
      [world.pool.mint]: {
        usd: 0.0125,
        at: CLOCK_START - 60_000,
        source: "A price service",
      },
    });
    assert.equal(view.prices[world.wrappedSol], undefined);
  });

  test("rewards that reached a vault since the pool last counted are counted as a claim would count them", async () => {
    const { world } = await walletWorld();
    const { service } = serviceHarness(world);
    world.setAmount(
      world.solRewards.vault,
      world.solRewards.lastAmount + 5n * SOL,
    );
    const [, sol] = (await service.overview(null, false)).pool.rewards;
    /*- 5 SOL among 200 shares is 0.025 SOL more for a share, on top of
        the 1.885873523 the pool had counted. */
    assert.equal(sol?.waiting, "257987925844");
    assert.equal(sol?.uncounted, "5000000000");
    assert.equal(sol?.perTokenAtBaseWeight, "1910873523");
  });
});

describe("overview: a wallet", () => {
  test("the wallet's balances, its stake, what it may claim and its shares of the supply and of the pool", async () => {
    const made = await walletWorld();
    const { service, creatures } = serviceHarness(made.world);
    const view = await service.overview(made.wallet, false);
    assert.deepEqual(view.wallet, {
      address: made.wallet,
      lamports: "5000000000",
      tokens: { address: made.tokens, exists: true, amount: "30000000" },
      stakeTokens: {
        address: made.stakeTokens,
        exists: true,
        amount: "200000",
      },
      rewards: [
        { address: made.tokens, exists: true, amount: "30000000" },
        { address: made.wrappedSol, exists: false, amount: "0" },
      ],
      stakes: [
        {
          nonce: 0,
          receipt: made.receipt,
          amount: "10000000",
          shares: "20000000",
          weight: 2,
          lockupSeconds: 94_608_000,
          depositedAt: 1_791_360_000_000,
          unlocksAt: 1_885_968_000_000,
          unlocked: false,
          stakeTokens: "2000000",
          poolShare: 0.1,
          claimable: ["200000", "1000000000"],
        },
      ],
      staked: "10000000",
      shares: "20000000",
      claimable: ["200000", "1000000000"],
      ofSupply: { share: 0.01, seaCreature: "size of 0.01" },
      ofPool: { share: 0.1, seaCreature: "size of 0.1" },
      freeNonce: 1,
      slotsLookedUp: 4,
      stakeTokensShort: "1800000",
    });
    /*- The sizes asked for are of the wallet's share of the supply,
        then of its share of the pool. */
    assert.deepEqual(creatures.asked, [0.01, 0.1]);
    assert.equal(view.pool.totalShares, "200000000");
  });

  test("a stake may claim its part of rewards the pool has yet to count", async () => {
    const made = await walletWorld();
    const { world } = made;
    const { service } = serviceHarness(world);
    world.setAmount(
      world.solRewards.vault,
      world.solRewards.lastAmount + 5n * SOL,
    );
    const view = await service.overview(made.wallet, false);
    /*- A tenth of the 5 SOL, on top of the 1 SOL counted already. */
    assert.deepEqual(view.wallet?.claimable, ["200000", "1500000000"]);
    assert.deepEqual(view.wallet?.stakes[0]?.claimable, [
      "200000",
      "1500000000",
    ]);
  });

  test("a stake whose lock-up has ended by the chain's clock is unlocked", async () => {
    const made = await walletWorld();
    const { service } = serviceHarness(made.world);
    made.world.setClock(made.stakedAt + 1_095n * DAY - 1n);
    const before = await service.overview(made.wallet, true);
    assert.equal(before.wallet?.stakes[0]?.unlocked, false);
    made.world.setClock(made.stakedAt + 1_095n * DAY);
    const after = await service.overview(made.wallet, true);
    assert.equal(after.wallet?.stakes[0]?.unlocked, true);
    assert.equal(after.pool.chainTime, 1_885_968_000_000);
  });

  test("a wallet the chain has never seen has nothing, and its first stake number is free", async () => {
    const { world } = await walletWorld();
    const { service } = serviceHarness(world);
    const stranger = dummyAddress(51);
    const view = await service.overview(stranger, false);
    assert.equal(view.wallet?.address, stranger);
    assert.equal(view.wallet?.lamports, "0");
    assert.equal(view.wallet?.tokens.exists, false);
    assert.equal(view.wallet?.tokens.amount, "0");
    assert.deepEqual(view.wallet?.stakes, []);
    assert.equal(view.wallet?.staked, "0");
    assert.equal(view.wallet?.shares, "0");
    assert.deepEqual(view.wallet?.claimable, ["0", "0"]);
    assert.deepEqual(view.wallet?.ofSupply, {
      share: 0,
      seaCreature: "size of 0",
    });
    assert.deepEqual(view.wallet?.ofPool, {
      share: 0,
      seaCreature: "size of 0",
    });
    assert.equal(view.wallet?.freeNonce, 0);
    assert.equal(view.wallet?.stakeTokensShort, "0");
    assert.equal(view.transaction, null);
  });

  test("text that is no wallet address is refused, and nothing is read", async () => {
    const { world } = await walletWorld();
    const { service } = serviceHarness(world);
    await assert.rejects(service.overview("not a wallet", false), {
      name: "UserError",
      status: 400,
      message: "That is not a Solana wallet address.",
    });
    assert.deepEqual(world.chain.asked, []);
  });
});

describe("preview", () => {
  test("a stake's shares follow the pool's table of lock-ups", async () => {
    const world = serviceWorld();
    const { service } = serviceHarness(world);
    const shares: Array<[number, string]> = [];
    for (const days of [60, 90, 180, 365, 730, 1_095]) {
      const view = await service.preview(
        null,
        10n * GOFURS,
        BigInt(days) * DAY,
      );
      shares.push([days, view.shares]);
    }
    assert.deepEqual(shares, [
      [60, "10000000"],
      [90, "10289855"],
      [180, "11159420"],
      [365, "12946859"],
      [730, "16473429"],
      [1_095, "20000000"],
    ]);
  });

  test("10 GOFURS for 365 days: its weight, its staking tokens, its unlock and its shares of the supply and of the pool", async () => {
    const world = serviceWorld();
    const { service, creatures } = serviceHarness(world);
    const view = await service.preview(null, 10n * GOFURS, 365n * DAY);
    assert.deepEqual(view, {
      amount: "10000000",
      lockupSeconds: 31_536_000,
      weight: 1.29468599,
      shares: "12946859",
      stakeTokens: "1294685",
      unlocksAt: Number(WORLD_TIME + 365n * DAY) * 1_000,
      /*- 10 of the 4,617.602844 GOFURS in existence. */
      stakeOfSupply: {
        share: 0.002165625831,
        seaCreature: "size of 0.002165625831",
      },
      /*- 12.946859 shares, of the pool's 752.775092 and these. */
      stakeOfPool: {
        share: 0.016908043259,
        seaCreature: "size of 0.016908043259",
      },
      walletOfPool: null,
      walletOfPoolNow: null,
    });
    assert.deepEqual(creatures.asked, [0.002165625831, 0.016908043259]);
  });

  test("for a wallet, the preview adds the stake to what the wallet has in the pool", async () => {
    const made = await walletWorld();
    const { service } = serviceHarness(made.world);
    const view = await service.preview(made.wallet, 10n * GOFURS, 1_095n * DAY);
    /*- The new stake has 20 shares, as the wallet's first has: 20 of
        220 for the stake alone, 40 of 220 for the wallet after it, and
        20 of 200 for the wallet now. */
    assert.deepEqual(
      [
        view.stakeOfSupply.share,
        view.stakeOfPool.share,
        view.walletOfPool?.share,
        view.walletOfPoolNow?.share,
      ],
      [0.0025, 0.090909090909, 0.181818181818, 0.1],
    );
    assert.equal(view.walletOfPool?.seaCreature, "size of 0.181818181818");
    assert.equal(view.walletOfPoolNow?.seaCreature, "size of 0.1");
    assert.equal(view.stakeTokens, "2000000");
  });

  test("the shortest and the longest lock-up are allowed, and a second beyond either is refused", async () => {
    const world = serviceWorld();
    const { service } = serviceHarness(world);
    const shortest = await service.preview(null, GOFURS, 60n * DAY);
    assert.equal(shortest.weight, 1);
    const longest = await service.preview(null, GOFURS, 1_095n * DAY);
    assert.equal(longest.weight, 2);
    await assert.rejects(
      service.preview(null, GOFURS, 60n * DAY - 1n),
      NOT_A_STAKE,
    );
    await assert.rejects(
      service.preview(null, GOFURS, 1_095n * DAY + 1n),
      NOT_A_STAKE,
    );
  });

  test("an amount of nothing, or less, is refused in words the page can show", async () => {
    const world = serviceWorld();
    const { service } = serviceHarness(world);
    for (const amount of [0n, -1n]) {
      await assert.rejects(
        service.preview(null, amount, 365n * DAY),
        (thrown) => {
          assert.ok(thrown instanceof UserError);
          assert.equal(thrown.status, 422);
          assert.equal(
            thrown.message,
            "Enter an amount above zero and a lock-up the pool allows.",
          );
          return true;
        },
      );
    }
  });

  test("the smallest amount there is can be previewed", async () => {
    const world = serviceWorld();
    const { service } = serviceHarness(world);
    const view = await service.preview(null, 1n, 1_095n * DAY);
    assert.equal(view.amount, "1");
    assert.equal(view.shares, "2");
    assert.equal(view.stakeTokens, "0");
  });

  test("text that is no wallet address is refused", async () => {
    const world = serviceWorld();
    const { service } = serviceHarness(world);
    await assert.rejects(service.preview("no wallet", GOFURS, 365n * DAY), {
      name: "UserError",
      status: 400,
      message: "That is not a Solana wallet address.",
    });
  });
});
