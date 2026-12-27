/**
 * Tests of the Stats section as the staking service serves it
 * (`lib/staking/service.ts`: `stats`): that it is read with the
 * service's settings, kept for the configured time, brought up to date
 * with the pool's past at each read, and searched without reading the
 * chain again.
 *
 * The pool is the hand-worked one of `helpers/service-stats.ts`: six
 * stakes of five wallets, 250 tokens for 400 shares, and seven holders
 * of the 4,000 tokens in circulation. `pool-stats-view.test.ts` works
 * each of its figures out.
 *
 * The settings are those of `helpers/service-fakes.ts`: the figures
 * are kept for 120,000 ms, the lock-ups are grouped at 120 and 400
 * days, two stakers are charted and four listed, and the heat maps
 * show three holders, or one neighbor each side of a searched wallet.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { PoolActivity } from "../lib/staking/history.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import { holdable } from "./helpers/base-held-reads.ts";
import { CLOCK_START, settleAll } from "./helpers/fake-clock.ts";
import { serviceHarness, serviceSettings } from "./helpers/service-fakes.ts";
import { statsWorld } from "./helpers/service-stats.ts";
import {
  SOL,
  tokenAccount,
  type ServiceWorld,
} from "./helpers/service-world.ts";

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

describe("stats", () => {
  test("the figures are read with the service's settings", async () => {
    const pool = await statsWorld();
    const { service } = serviceHarness(pool.world);
    const view = await service.stats("", false);
    assert.equal(view.slot, "1000");
    assert.equal(view.readAt, CLOCK_START);
    assert.equal(view.holders, 7);
    assert.equal(view.stakers, 5);
    assert.equal(view.openStakes, 6);
    /*- Lock-ups grouped at 120 and 400 days. */
    assert.deepEqual(
      view.lockups.map(({ fromDays, toDays, stakes }) => [
        fromDays,
        toDays,
        stakes,
      ]),
      [
        [60, 120, 4],
        [121, 400, 1],
        [401, 1095, 1],
      ],
    );
    /*- Two stakers charted, four listed. */
    assert.deepEqual(
      view.topStakers.map(({ owner, poolShare }) => [owner, poolShare]),
      [
        [pool.first, 0.8],
        [pool.second, 0.15],
      ],
    );
    assert.deepEqual(
      view.stakerList.map(({ rank, owner, seaCreature }) => [
        rank,
        owner,
        seaCreature,
      ]),
      [
        [1, pool.first, "size of 0.8"],
        [2, pool.second, "size of 0.15"],
        [3, pool.third, "size of 0.025"],
        [4, pool.fourth, "size of 0.0125"],
      ],
    );
    /*- Three holders on the heat maps. Neither the burn address, with
        617.602844 tokens, nor the pool's own vault is a holder. */
    assert.deepEqual(
      view.heatmap.cells.map(({ rank, owner, total }) => [rank, owner, total]),
      [
        [1, pool.exchange, "300000000"],
        [2, pool.first, "200000000"],
        [3, pool.second, "50000000"],
      ],
    );
    assert.equal(view.heatmap.mode, "top");
    assert.equal(view.heatmap.search, "none");
    assert.equal(view.heatmap.neighbors, 1);
  });

  test("the configured names of well-known accounts label the holders and the stakers", async () => {
    const pool = await statsWorld();
    const settings = serviceSettings(pool.world);
    const { service } = serviceHarness(pool.world, {
      settings: {
        ...settings,
        staking: {
          ...settings.staking,
          holderLabels: new Map([
            [pool.exchange, "An exchange's pool"],
            [pool.second, "A named staker"],
          ]),
        },
      },
    });
    const view = await service.stats("", false);
    assert.deepEqual(
      view.heatmap.cells.map(({ label }) => label),
      ["An exchange's pool", null, "A named staker"],
    );
    assert.deepEqual(
      view.topStakers.map(({ label }) => label),
      [null, "A named staker"],
    );
  });

  test("the figures are kept for the configured time, and then read again", async () => {
    const pool = await statsWorld();
    const { world } = pool;
    const { service, clock } = serviceHarness(world);
    await service.stats("", false);
    const asked = world.chain.asked.length;
    await world.closeStake(pool.fifth, 0);
    await clock.advance(119_999);
    const kept = await service.stats("", false);
    assert.equal(kept.openStakes, 6);
    assert.equal(kept.readAt, CLOCK_START);
    assert.deepEqual(askedSince(world, asked), []);
    await clock.advance(1);
    const read = await service.stats("", false);
    assert.equal(read.openStakes, 5);
    assert.equal(read.stakers, 4);
    assert.equal(read.readAt, CLOCK_START + 120_000);
    /*- The pool's figures, the stakes and the holders: one request
        each. Which accounts the pool names is not asked again. */
    assert.deepEqual(askedSince(world, asked).sort(), [
      "accounts",
      "programAccounts",
      "programAccounts",
    ]);
  });

  test("asked fresh, the figures are read again at once", async () => {
    const pool = await statsWorld();
    const { service } = serviceHarness(pool.world);
    await service.stats("", false);
    await pool.world.closeStake(pool.fifth, 0);
    assert.equal((await service.stats("", false)).openStakes, 6);
    assert.equal((await service.stats("", true)).openStakes, 5);
    assert.equal((await service.stats("", false)).openStakes, 5);
  });

  test("each read of the figures brings the pool's past up to date, once", async () => {
    const pool = await statsWorld();
    const { service, history } = serviceHarness(pool.world);
    assert.equal(history.catchUps, 0);
    await service.stats("", false);
    assert.equal(history.catchUps, 1);
    await service.stats(pool.first, false);
    assert.equal(history.catchUps, 1);
    await service.stats("", true);
    assert.equal(history.catchUps, 2);
  });

  test("asked fresh while the figures are being read, the pool's past is brought up to date beside that read, and once more with the one that follows it", async () => {
    const pool = await statsWorld();
    const { client } = pool.world.chain;
    const listed = holdable(client.programAccounts);
    const { service, history } = serviceHarness(pool.world, {
      chain: { ...client, programAccounts: listed.read },
    });
    const slow = listed.holdNext();
    const first = service.stats("", false);
    await slow.taken;
    assert.equal(history.catchUps, 1);
    const fresh = service.stats("", true);
    await settleAll();
    assert.equal(history.catchUps, 1, "the read that follows has not begun");
    slow.release();
    await Promise.all([first, fresh]);
    assert.equal(history.catchUps, 2);
  });

  test("the pool's transactions by day are handed on as the pool's past has them, and are missing until it has been read", async () => {
    const pool = await statsWorld();
    const { service, history } = serviceHarness(pool.world);
    assert.equal((await service.stats("", false)).activity, null);
    const activity: PoolActivity = {
      days: [
        { day: "2026-12-25", transactions: 3 },
        { day: "2027-01-10", transactions: 1 },
      ],
      from: "2026-12-25",
      to: "2027-01-15",
      complete: true,
      readAt: CLOCK_START,
    };
    history.activity = activity;
    /*- The figures are the kept ones. What the pool's past knows now
        is asked for each time. */
    assert.deepEqual((await service.stats("", false)).activity, activity);
  });

  test("a map that was last brought up to date before the figures' read began is told as behind, and one brought up to date since is not", async () => {
    const pool = await statsWorld();
    const { service, history, clock } = serviceHarness(pool.world);
    const mapReadAt = (readAt: number): PoolActivity => ({
      days: [{ day: "2026-12-25", transactions: 3 }],
      from: "2026-12-25",
      to: "2027-01-15",
      complete: true,
      readAt,
    });
    const isBehind = async (): Promise<boolean> =>
      (await service.stats("", false)).activityBehind;
    /*- No map yet, then one a browser kept at an earlier visit. */
    assert.equal(await isBehind(), true);
    history.activity = mapReadAt(CLOCK_START - 1);
    assert.equal(await isBehind(), true);
    history.activity = mapReadAt(CLOCK_START);
    assert.equal(await isBehind(), false);
    await clock.advance(1_000);
    assert.equal(await isBehind(), false, "the figures are the kept ones");
  });

  test("a past that is slow to read, or never answers, does not hold the figures up", async () => {
    const pool = await statsWorld();
    const settings = serviceSettings(pool.world);
    const { service, history } = serviceHarness(pool.world, {
      settings: {
        ...settings,
        history: { ...settings.history, statsWaitMs: 1 },
      },
    });
    let asked = 0;
    history.reading = () => {
      asked += 1;
      return new Promise(() => undefined);
    };
    const view = await service.stats("", false);
    assert.equal(asked, 1);
    assert.equal(view.openStakes, 6);
    assert.equal(view.activity, null);
  });
});

describe("stats: a search for a wallet", () => {
  test("a search is answered from the kept figures, and the chain is not read again", async () => {
    const pool = await statsWorld();
    const { world } = pool;
    const { service } = serviceHarness(world);
    await service.stats("", false);
    const asked = world.chain.asked.length;
    const { heatmap } = await service.stats(pool.fourth, false);
    assert.equal(heatmap.search, "found");
    assert.equal(heatmap.wallet, pool.fourth);
    assert.equal(heatmap.mode, "around");
    assert.equal(heatmap.highlight, 6);
    /*- One neighbor above and one below, as the settings say. */
    assert.deepEqual(
      heatmap.cells.map(({ rank, owner }) => [rank, owner]),
      [
        [5, pool.twoAccounts],
        [6, pool.fourth],
        [7, pool.fifth],
      ],
    );
    assert.deepEqual(askedSince(world, asked), []);
  });

  test("a wallet typed in other capitals is found, and named as the chain writes it", async () => {
    const pool = await statsWorld();
    const { service } = serviceHarness(pool.world);
    const typed = pool.fourth.toLowerCase();
    assert.notEqual(typed, pool.fourth);
    const { heatmap } = await service.stats(typed, false);
    assert.equal(heatmap.search, "found");
    assert.equal(heatmap.wallet, pool.fourth);
    assert.equal(heatmap.highlight, 6);
  });

  test("text that is no address is not refused: the search says so, and the largest holders are shown", async () => {
    const pool = await statsWorld();
    const { service } = serviceHarness(pool.world);
    const { heatmap } = await service.stats("not a wallet", false);
    assert.equal(heatmap.search, "invalid");
    assert.equal(heatmap.wallet, null);
    assert.equal(heatmap.mode, "top");
    assert.equal(heatmap.highlight, null);
    assert.deepEqual(
      heatmap.cells.map(({ rank }) => rank),
      [1, 2, 3],
    );
  });

  test("an address that holds none of the token is said to be absent", async () => {
    const pool = await statsWorld();
    const { service } = serviceHarness(pool.world);
    const { heatmap } = await service.stats(dummyAddress(99), false);
    assert.equal(heatmap.search, "absent");
    assert.equal(heatmap.wallet, null);
    assert.equal(heatmap.mode, "top");
  });
});

describe("stats: when the chain does not answer as before", () => {
  test("a pool that names one more reward vault has its accounts read again, and the figures are answered", async () => {
    const pool = await statsWorld();
    const { world } = pool;
    const { service, logs } = serviceHarness(world);
    await service.stats("", false);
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
    const view = await service.stats("", true);
    assert.equal(view.openStakes, 6);
    const said = () => logs.filter((line) => line.startsWith("[staking]"));
    assert.deepEqual(said(), [
      "[staking] the pool names other accounts than before: read again",
    ]);
    /*- The pool's page follows the new accounts with no further log. */
    const overview = await service.overview(null, true);
    assert.equal(overview.pool.rewards.length, 3);
    assert.equal(said().length, 1);
  });

  test("a failure of the chain reaches the caller as it is, and is not kept", async () => {
    const pool = await statsWorld();
    const { world } = pool;
    const { service } = serviceHarness(world);
    world.chain.state.failure = (method) =>
      method === "programAccounts" ? new Error("the endpoint is down") : null;
    await assert.rejects(service.stats("", false), {
      message: "the endpoint is down",
    });
    world.chain.state.failure = null;
    assert.equal((await service.stats("", false)).openStakes, 6);
  });
});
