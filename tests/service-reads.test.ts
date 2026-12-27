/**
 * Tests of how the staking service reads the chain for its page
 * (`lib/staking/service.ts`): which text it takes for a wallet, that a
 * wallet is never answered with another wallet's figures, how long a
 * read is kept, and what it does when the pool names other accounts
 * than before or the chain cannot be read.
 *
 * A Solana address is 32 bytes written in base58, where a capital and
 * a small letter are two different digits. So the service takes an
 * address exactly as it is written, and two addresses that differ only
 * in the capitals of a letter are two wallets.
 *
 * The settings are those of `helpers/service-fakes.ts`: a read of the
 * pool and a wallet is kept for 3,000 ms, and the reads of three
 * wallets are kept at once.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { failureExplainer } from "../lib/staking/explain.ts";
import { keptChecker } from "../lib/staking/kept-schema.ts";
import { createStakingService, walletAddress } from "../lib/staking/service.ts";
import { UserError } from "../lib/user-error.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import { noLog } from "./helpers/base-log.ts";
import { settleAll } from "./helpers/fake-clock.ts";
import { fakeOrders } from "./helpers/fake-orders.ts";
import {
  fakeCreatures,
  fakeHistory,
  fakeTracker,
  gate,
  oneList,
  pastReadsOf,
  serviceHarness,
  serviceSettings,
} from "./helpers/service-fakes.ts";
import { walletWorld } from "./helpers/service-wallet.ts";
import {
  DAY,
  GOFURS,
  SOL,
  WORLD_TIME,
  serviceWorld,
  tokenAccount,
  type ServiceWorld,
} from "./helpers/service-world.ts";

/** A wallet whose address ends in a capital letter. */
const UPPER = dummyAddress(9);

/** The wallet whose address is the same, but for that letter's capital. */
const LOWER = dummyAddress(33);

/** What the service says of text that is no wallet address. */
const NOT_A_WALLET = {
  name: "UserError",
  status: 400,
  message: "That is not a Solana wallet address.",
};

/**
 * Puts the two look-alike wallets in a world. The first holds 3 SOL
 * and 7 GOFURS, and has one stake. The second holds 1 SOL and 2
 * GOFURS, and has none.
 *
 * @returns The world.
 */
async function lookAlikes(): Promise<ServiceWorld> {
  const world = serviceWorld();
  world.giveSol(UPPER, 3n * SOL);
  await world.giveTokens(UPPER, world.pool.mint, 7n * GOFURS);
  await world.openStake(UPPER, 0, {
    lockupSeconds: 60n * DAY,
    depositedAt: WORLD_TIME - 10n * DAY,
    amount: 12n * GOFURS,
    effectiveStake: 12_000_000_000_000_000n,
  });
  world.giveSol(LOWER, SOL);
  await world.giveTokens(LOWER, world.pool.mint, 2n * GOFURS);
  return world;
}

/**
 * What the chain was asked since a moment a test noted.
 *
 * @param world - The world.
 * @param since - How many requests the chain had been asked by then.
 * @returns The name of each request made after it, in order.
 */
function askedSince(world: ServiceWorld, since: number): Array<string> {
  return world.chain.asked.slice(since);
}

describe("walletAddress", () => {
  test("an address is taken exactly as it is written", () => {
    const wallet = dummyAddress(50);
    assert.equal(walletAddress(wallet), wallet);
  });

  test("addresses that differ only in the capitals of a letter are two wallets", () => {
    assert.equal(UPPER.toLowerCase(), LOWER.toLowerCase());
    assert.equal(walletAddress(UPPER), UPPER);
    assert.equal(walletAddress(LOWER), LOWER);
    assert.notEqual(walletAddress(UPPER), walletAddress(LOWER));
  });

  test("text that is no address is refused, in words the page can show", () => {
    const wallet = dummyAddress(50);
    const junk = [
      "",
      "wallet",
      ` ${wallet}`,
      `${wallet} `,
      wallet.slice(1),
      `${wallet}1`,
      "l".repeat(32),
      "0".repeat(32),
      `0x${"ab".repeat(32)}`,
      `${UPPER}${UPPER}`,
    ];
    for (const text of junk) {
      assert.throws(
        () => walletAddress(text),
        (thrown) => {
          assert.ok(thrown instanceof UserError, `for "${text}"`);
          assert.equal(thrown.status, 400);
          assert.equal(thrown.message, "That is not a Solana wallet address.");
          return true;
        },
      );
    }
  });

  test("every request that names a wallet refuses such text, and reads nothing", async () => {
    const world = serviceWorld();
    const { service } = serviceHarness(world);
    const { signal } = new AbortController();
    const wallet = "not-a-wallet";
    await assert.rejects(service.overview(wallet, false), NOT_A_WALLET);
    await assert.rejects(
      service.preview(wallet, GOFURS, 60n * DAY),
      NOT_A_WALLET,
    );
    await assert.rejects(
      service.prepareStake(
        { wallet, amount: GOFURS, lockupSeconds: 60n * DAY, nonce: 0 },
        signal,
      ),
      NOT_A_WALLET,
    );
    await assert.rejects(
      service.prepareClaim({ wallet, nonce: 0, unwrap: false }, signal),
      NOT_A_WALLET,
    );
    await assert.rejects(
      service.prepareUnstake({ wallet, nonce: 0, unwrap: false }, signal),
      NOT_A_WALLET,
    );
    await assert.rejects(service.history(wallet, false), NOT_A_WALLET);
    await assert.rejects(service.calendar(wallet, "ics", "UTC"), NOT_A_WALLET);
    await assert.rejects(service.historyProgress(wallet), NOT_A_WALLET);
    await assert.rejects(service.handKept({ wallet }), NOT_A_WALLET);
    await assert.rejects(service.takeKept(wallet), NOT_A_WALLET);
    assert.deepEqual(world.chain.asked, []);
  });
});

describe("a wallet's figures are its own", () => {
  test("each wallet is answered with its own balances and stakes, however alike the addresses", async () => {
    const world = await lookAlikes();
    const { service } = serviceHarness(world);
    const upper = await service.overview(UPPER, false);
    const lower = await service.overview(LOWER, false);
    assert.equal(upper.wallet?.address, UPPER);
    assert.equal(upper.wallet?.lamports, "3000000000");
    assert.equal(upper.wallet?.tokens.amount, "7000000");
    assert.deepEqual(
      upper.wallet?.stakes.map(({ amount }) => amount),
      ["12000000"],
    );
    assert.equal(lower.wallet?.address, LOWER);
    assert.equal(lower.wallet?.lamports, "1000000000");
    assert.equal(lower.wallet?.tokens.amount, "2000000");
    assert.deepEqual(lower.wallet?.stakes, []);
  });

  test("a read kept for one wallet is never handed to another", async () => {
    const world = await lookAlikes();
    const { service } = serviceHarness(world);
    await service.overview(UPPER, false);
    await service.overview(LOWER, false);
    const asked = world.chain.asked.length;
    const [lower, upper, none] = await Promise.all([
      service.overview(LOWER, false),
      service.overview(UPPER, false),
      service.overview(null, false),
    ]);
    assert.equal(lower.wallet?.address, LOWER);
    assert.equal(lower.wallet?.tokens.amount, "2000000");
    assert.equal(upper.wallet?.address, UPPER);
    assert.equal(upper.wallet?.tokens.amount, "7000000");
    assert.equal(none.wallet, null);
    /*- The two wallets were answered from what was kept for each. Only
        the pool with no wallet had to be read. */
    assert.deepEqual(askedSince(world, asked), ["accounts"]);
  });

  test("a wallet's transaction is shown to that wallet alone", async () => {
    const world = await lookAlikes();
    const { service } = serviceHarness(world);
    const prepared = await service.prepareStake(
      {
        wallet: UPPER,
        amount: GOFURS,
        lockupSeconds: 60n * DAY,
        nonce: 1,
      },
      new AbortController().signal,
    );
    assert.equal(prepared.wallet, UPPER);
    const upper = await service.overview(UPPER, false);
    const lower = await service.overview(LOWER, false);
    const none = await service.overview(null, false);
    assert.deepEqual(upper.transaction, prepared);
    assert.equal(lower.transaction, null);
    assert.equal(none.transaction, null);
  });

  test("a preview for one wallet counts that wallet's stakes, not another's", async () => {
    const world = await lookAlikes();
    world.editPool({ totalWeightedStake: 48_000_000_000_000_000n });
    const { service } = serviceHarness(world);
    const upper = await service.preview(UPPER, 12n * GOFURS, 60n * DAY);
    const lower = await service.preview(LOWER, 12n * GOFURS, 60n * DAY);
    /*- The pool has 48 shares, and the stake adds 12. The first wallet
        has 12 already: 24 of 60 after, 12 of 48 now. The second has
        none: 12 of 60 after. */
    assert.equal(upper.walletOfPool?.share, 0.4);
    assert.equal(upper.walletOfPoolNow?.share, 0.25);
    assert.equal(lower.walletOfPool?.share, 0.2);
    assert.equal(lower.walletOfPoolNow?.share, 0);
  });
});

describe("how long a read is kept", () => {
  test("within the configured time a request is answered from what was read, and the chain is not asked", async () => {
    const made = await walletWorld();
    const { world, wallet } = made;
    const { service, clock } = serviceHarness(world);
    await service.overview(wallet, false);
    const asked = world.chain.asked.length;
    world.setAmount(made.tokens, GOFURS);
    await clock.advance(2_999);
    const kept = await service.overview(wallet, false);
    assert.equal(kept.wallet?.tokens.amount, "30000000");
    assert.deepEqual(askedSince(world, asked), []);
  });

  test("once the configured time has passed, the figures are read again and the pool's accounts are not", async () => {
    const made = await walletWorld();
    const { world, wallet } = made;
    const { service, clock } = serviceHarness(world);
    await service.overview(wallet, false);
    const asked = world.chain.asked.length;
    world.setAmount(made.tokens, GOFURS);
    await clock.advance(3_000);
    const read = await service.overview(wallet, false);
    assert.equal(read.wallet?.tokens.amount, "1000000");
    assert.deepEqual(askedSince(world, asked), ["accounts"]);
  });

  test("a request for fresh figures reads at once, and what it read answers the next request", async () => {
    const made = await walletWorld();
    const { world, wallet } = made;
    const { service } = serviceHarness(world);
    await service.overview(wallet, false);
    world.setAmount(made.tokens, GOFURS);
    const fresh = await service.overview(wallet, true);
    assert.equal(fresh.wallet?.tokens.amount, "1000000");
    const asked = world.chain.asked.length;
    const next = await service.overview(wallet, false);
    assert.equal(next.wallet?.tokens.amount, "1000000");
    assert.deepEqual(askedSince(world, asked), []);
  });

  test("the client's parts that ask together share one read", async () => {
    const { world, wallet } = await walletWorld();
    const { service } = serviceHarness(world);
    await service.overview(null, false);
    const asked = world.chain.asked.length;
    const [one, other, preview] = await Promise.all([
      service.overview(wallet, false),
      service.overview(wallet, false),
      service.preview(wallet, GOFURS, 60n * DAY),
    ]);
    assert.deepEqual(askedSince(world, asked), ["accounts"]);
    assert.deepEqual(one.wallet, other.wallet);
    assert.equal(preview.walletOfPoolNow?.share, one.wallet?.ofPool.share);
  });

  test("given no clock of its own, the service keeps its reads by the computer's clock", async () => {
    const { world, wallet } = await walletWorld();
    /*- An hour, so that the computer's clock cannot run it out between
        the two requests. */
    const service = createStakingService({
      orders: fakeOrders(world.chain.client).orders,
      lists: oneList(pastReadsOf(world.chain.client)),
      poolHistoryOf: () => fakeHistory().history,
      settings: { ...serviceSettings(world), overviewCacheMs: 3_600_000 },
      creatures: fakeCreatures().creatures,
      tracker: fakeTracker().tracker,
      explain: failureExplainer(world.pool.program),
      prices: { known: () => ({}) },
      kept: keptChecker(),
      log: noLog(),
    });
    const first = await service.overview(wallet, false);
    const asked = world.chain.asked.length;
    const second = await service.overview(wallet, false);
    assert.deepEqual(second.wallet, first.wallet);
    assert.deepEqual(askedSince(world, asked), []);
  });

  test("the reads of the configured number of wallets are kept, and the one used longest ago is let go", async () => {
    const world = serviceWorld();
    const { service } = serviceHarness(world);
    const first = dummyAddress(51);
    const second = dummyAddress(52);
    const third = dummyAddress(53);
    const fourth = dummyAddress(54);
    await service.overview(first, false);
    await service.overview(second, false);
    await service.overview(third, false);
    /*- The first is used again, so the second is now the one used
        longest ago. A fourth wallet then takes its place. */
    await service.overview(first, false);
    await service.overview(fourth, false);
    const asked = world.chain.asked.length;
    await service.overview(first, false);
    await service.overview(third, false);
    await service.overview(fourth, false);
    assert.deepEqual(askedSince(world, asked), []);
    await service.overview(second, false);
    assert.deepEqual(askedSince(world, asked), ["accounts"]);
  });
});

describe("a wallet's read under way", () => {
  test("is shared by the wallet's next request, however many wallets are looked at meanwhile", async () => {
    const { world, wallet } = await walletWorld();
    const taken = gate();
    const goOn = gate();
    const { accounts } = world.chain.client;
    let isNextHeld = false;
    const { service } = serviceHarness(world, {
      chain: {
        ...world.chain.client,
        accounts: async (addresses, signal) => {
          const answer = await accounts(addresses, signal);
          if (isNextHeld) {
            isNextHeld = false;
            taken.open();
            await goOn.opened;
          }
          return answer;
        },
      },
    });
    /*- The pool's own accounts are read, and kept, with this one. */
    await service.overview(null, false);
    isNextHeld = true;
    const first = service.overview(wallet, false);
    await taken.opened;
    /*- The reads of three wallets are kept here. */
    for (const n of [51, 52, 53, 54]) {
      await service.overview(dummyAddress(n), false);
    }
    const asked = world.chain.asked.length;
    const second = service.overview(wallet, false);
    await settleAll();
    goOn.open();
    assert.deepEqual((await second).wallet, (await first).wallet);
    assert.deepEqual(askedSince(world, asked), []);
  });
});

describe("when the chain does not answer as before", () => {
  test("a pool that names one more reward vault has its accounts read again, and the log says so", async () => {
    const world = serviceWorld();
    const { service, clock, logs } = serviceHarness(world);
    const before = await service.overview(null, false);
    assert.equal(before.pool.rewards.length, 2);
    const added = dummyAddress(120);
    world.chain.accounts.set(
      added,
      tokenAccount(added, world.wrappedSol, world.pool.stakePool, 3n * SOL),
    );
    world.editPool({
      places: [
        { at: 2, vault: added, rewardsPerEffectiveStake: 0n, lastAmount: 0n },
      ],
    });
    await clock.advance(3_000);
    const after = await service.overview(null, false);
    /*- 3 SOL among the pool's 752.775092 shares is 0.003985254 SOL for
        a share, none of it counted by the pool yet. */
    assert.deepEqual(after.pool.rewards[2], {
      index: 2,
      vault: added,
      token: {
        mint: world.wrappedSol,
        symbol: "SOL",
        name: "Wrapped SOL for tests",
        decimals: 9,
      },
      waiting: "3000000000",
      uncounted: "3000000000",
      perTokenAtBaseWeight: "3985254",
    });
    assert.deepEqual(
      after.accounts
        .filter(({ label }) => label.startsWith("Reward Vault"))
        .map(({ label, address }) => [label, address]),
      [
        ["Reward Vault 1 (GOFURS)", world.tokenRewards.vault],
        ["Reward Vault 2 (SOL)", world.solRewards.vault],
        ["Reward Vault 3 (SOL)", added],
      ],
    );
    assert.deepEqual(logs, [
      "[staking] the pool names other accounts than before: read again",
    ]);
  });

  test("a wallet's read follows the pool's new accounts too", async () => {
    const made = await walletWorld();
    const { world, wallet } = made;
    const { service, logs } = serviceHarness(world);
    await service.overview(wallet, false);
    const added = dummyAddress(120);
    world.chain.accounts.set(
      added,
      tokenAccount(added, world.pool.mint, world.pool.stakePool, 0n),
    );
    world.editPool({
      places: [
        { at: 2, vault: added, rewardsPerEffectiveStake: 0n, lastAmount: 0n },
      ],
    });
    const after = await service.overview(wallet, true);
    /*- The new vault pays GOFURS, which reaches the wallet's GOFURS
        account, and has paid nothing yet. */
    assert.deepEqual(after.wallet?.rewards[2], {
      address: made.tokens,
      exists: true,
      amount: "30000000",
    });
    assert.deepEqual(after.wallet?.claimable, ["200000", "1000000000", "0"]);
    assert.deepEqual(
      logs.filter((line) => line.startsWith("[staking]")),
      ["[staking] the pool names other accounts than before: read again"],
    );
  });

  test("a failure of the chain reaches the caller as it is, and is not kept", async () => {
    const { world, wallet } = await walletWorld();
    const { service, logs } = serviceHarness(world);
    world.chain.state.failure = (method) =>
      method === "accounts" ? new Error("the endpoint is down") : null;
    await assert.rejects(service.overview(wallet, false), {
      message: "the endpoint is down",
    });
    /*- One request failed, and nothing was tried a second time. */
    assert.deepEqual(world.chain.asked, ["accounts"]);
    assert.deepEqual(logs, []);
    world.chain.state.failure = null;
    const view = await service.overview(wallet, false);
    assert.equal(view.wallet?.tokens.amount, "30000000");
  });

  test("a failure after the pool's accounts are known is not kept either", async () => {
    const { world, wallet } = await walletWorld();
    const { service } = serviceHarness(world);
    await service.overview(null, false);
    world.chain.state.failure = () => new Error("no answer in time");
    await assert.rejects(service.overview(wallet, false), {
      message: "no answer in time",
    });
    await assert.rejects(service.preview(wallet, GOFURS, 60n * DAY), {
      message: "no answer in time",
    });
    world.chain.state.failure = null;
    const view = await service.overview(wallet, false);
    assert.equal(view.wallet?.lamports, "5000000000");
  });
});
