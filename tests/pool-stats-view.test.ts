/**
 * Tests of the Stats section as the page takes it
 * (`lib/staking/stats.ts`: `statsViewOf`): the stakes by lock-up and by
 * month, the largest stakers, the weight of each lock-up, the heat
 * maps and the pool's timeline.
 *
 * The pool is the hand-worked one of `helpers/service-stats.ts`: six
 * stakes of 250 tokens and 400 shares, of five wallets, with 4,000
 * tokens in circulation, on 2027-01-15.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { readShape } from "../lib/staking/pool-reader.ts";
import type { PoolActivity } from "../lib/staking/history.ts";
import {
  readStats,
  statsViewOf,
  type StatsData,
  type StatsOptions,
} from "../lib/staking/stats.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import { CLOCK_START } from "./helpers/fake-clock.ts";
import { fakeCreatures } from "./helpers/service-fakes.ts";
import { statsWorld, type StatsWorld } from "./helpers/service-stats.ts";
import { DAY, GOFURS, utcSeconds } from "./helpers/service-world.ts";

/**
 * The Stats section's configuration in these tests: none is the
 * shipped value.
 *
 * @param pool - The hand-worked pool, two of whose wallets are named.
 * @param changes - The settings a test sets itself.
 * @returns The options.
 */
function options(
  pool: StatsWorld,
  changes: Partial<StatsOptions> = {},
): StatsOptions {
  return {
    top: 3,
    neighbors: 1,
    topStakers: 2,
    listedStakers: 4,
    lockupBucketDays: [120, 400],
    labels: new Map([
      [pool.exchange, "An exchange's pool"],
      [pool.second, "A named staker"],
    ]),
    ...changes,
  };
}

/**
 * Reads the Stats section's data from the hand-worked pool's chain.
 *
 * @param pool - The pool.
 * @returns The data.
 */
async function read(pool: StatsWorld): Promise<StatsData> {
  const { world } = pool;
  const data = await readStats(
    world.chain.client,
    world.pool,
    await readShape(world.chain.client, world.pool),
    options(pool),
    fakeCreatures().creatures,
    () => CLOCK_START,
  );
  return { ...data, beganAt: CLOCK_START };
}

/**
 * Closes stakes of the hand-worked pool, as unstakes do.
 *
 * @param pool - The pool.
 * @param keepUnlocked - Whether to leave the one stake that is
 *   unlocked already: the first wallet's second.
 */
async function closeStakes(
  pool: StatsWorld,
  keepUnlocked: boolean,
): Promise<void> {
  const { world } = pool;
  await world.closeStake(pool.first, 0);
  await world.closeStake(pool.second, 0);
  await world.closeStake(pool.third, 0);
  await world.closeStake(pool.fourth, 0);
  await world.closeStake(pool.fifth, 0);
  if (!keepUnlocked) {
    await world.closeStake(pool.first, 1);
  }
}

describe("statsViewOf: the pool's stakes", () => {
  test("the holders, the stakers and the open stakes are counted", async () => {
    const pool = await statsWorld();
    const view = statsViewOf(await read(pool), options(pool), "", null);
    assert.equal(view.slot, pool.world.chain.state.slot.toString());
    assert.equal(view.readAt, CLOCK_START);
    assert.equal(view.holders, 7);
    assert.equal(view.stakers, 5);
    assert.equal(view.openStakes, 6);
  });

  test("the stakes are grouped by lock-up at the configured days, each with its share of the tokens and of the pool", async () => {
    const pool = await statsWorld();
    const view = statsViewOf(await read(pool), options(pool), "", null);
    /*- Four stakes of 60 days hold 60 of 250 tokens and 60 of 400
        shares. The stake of 267 days holds 50 tokens and 60 shares.
        The stake of 1,095 days holds 140 tokens and 280 shares. */
    assert.deepEqual(view.lockups, [
      {
        fromDays: 60,
        toDays: 120,
        stakes: 4,
        tokens: "60000000",
        tokenShare: 0.24,
        poolShare: 0.15,
      },
      {
        fromDays: 121,
        toDays: 400,
        stakes: 1,
        tokens: "50000000",
        tokenShare: 0.2,
        poolShare: 0.15,
      },
      {
        fromDays: 401,
        toDays: 1095,
        stakes: 1,
        tokens: "140000000",
        tokenShare: 0.56,
        poolShare: 0.7,
      },
    ]);
  });

  test("configured days outside the pool's shortest and longest lock-up make no group", async () => {
    const pool = await statsWorld();
    const view = statsViewOf(
      await read(pool),
      options(pool, { lockupBucketDays: [30, 60, 120, 400, 1095, 2000] }),
      "",
      null,
    );
    assert.deepEqual(
      view.lockups.map((group) => [group.fromDays, group.toDays, group.stakes]),
      [
        [60, 120, 4],
        [121, 400, 1],
        [401, 1095, 1],
      ],
    );
  });

  test("with no days configured, one group holds every stake", async () => {
    const pool = await statsWorld();
    const view = statsViewOf(
      await read(pool),
      options(pool, { lockupBucketDays: [] }),
      "",
      null,
    );
    assert.deepEqual(view.lockups, [
      {
        fromDays: 60,
        toDays: 1095,
        stakes: 6,
        tokens: "250000000",
        tokenShare: 1,
        poolShare: 1,
      },
    ]);
  });

  test("a lock-up that ends on a group's last day is in it, and one a part of a day longer is in the next", async () => {
    const pool = await statsWorld();
    const stake = {
      depositedAt: utcSeconds(2027, 1, 12),
      amount: GOFURS,
      effectiveStake: GOFURS * 1_000_000_000n,
    };
    await pool.world.openStake(dummyAddress(16), 0, {
      ...stake,
      lockupSeconds: 120n * DAY,
    });
    await pool.world.openStake(dummyAddress(17), 0, {
      ...stake,
      lockupSeconds: 120n * DAY + DAY / 2n,
    });
    const view = statsViewOf(await read(pool), options(pool), "", null);
    assert.deepEqual(
      view.lockups.map((group) => group.stakes),
      [5, 2, 1],
    );
  });

  test("the stakes are counted by the month they unlock, those unlocked already first", async () => {
    const pool = await statsWorld();
    const view = statsViewOf(await read(pool), options(pool), "", null);
    assert.deepEqual(view.unlocks[0], {
      month: null,
      stakes: 1,
      tokens: "40000000",
    });
    /*- Every month from the chain's own, 2027-01, to the last unlock,
        2029-11: thirty-five of them, so the chart's axis has no gap. */
    const months = view.unlocks.slice(1);
    assert.equal(months.length, 35);
    assert.deepEqual(months[0], { month: "2027-01", stakes: 0, tokens: "0" });
    assert.deepEqual(
      months.filter((month) => month.stakes > 0),
      [
        { month: "2027-02", stakes: 2, tokens: "15000000" },
        { month: "2027-03", stakes: 1, tokens: "5000000" },
        { month: "2027-08", stakes: 1, tokens: "50000000" },
        { month: "2029-11", stakes: 1, tokens: "140000000" },
      ],
    );
    assert.deepEqual(
      months.slice(11, 14).map((month) => month.month),
      ["2027-12", "2028-01", "2028-02"],
    );
  });

  test("the open stakes are counted by the month they were made, with every month between", async () => {
    const pool = await statsWorld();
    const view = statsViewOf(await read(pool), options(pool), "", null);
    assert.deepEqual(view.deposits, [
      { month: "2026-08", stakes: 1, tokens: "40000000" },
      { month: "2026-09", stakes: 0, tokens: "0" },
      { month: "2026-10", stakes: 0, tokens: "0" },
      { month: "2026-11", stakes: 1, tokens: "140000000" },
      { month: "2026-12", stakes: 3, tokens: "65000000" },
      { month: "2027-01", stakes: 1, tokens: "5000000" },
    ]);
  });

  test("when every stake is unlocked already, no month follows", async () => {
    const pool = await statsWorld();
    await closeStakes(pool, true);
    const view = statsViewOf(await read(pool), options(pool), "", null);
    assert.deepEqual(view.unlocks, [
      { month: null, stakes: 1, tokens: "40000000" },
    ]);
    assert.deepEqual(view.deposits, [
      { month: "2026-08", stakes: 1, tokens: "40000000" },
    ]);
  });

  test("every open stake is on the timeline, oldest first", async () => {
    const pool = await statsWorld();
    const view = statsViewOf(await read(pool), options(pool), "", null);
    assert.deepEqual(
      view.timeline.map((span) => [span.depositedAt, span.amount]),
      [
        [Number(utcSeconds(2026, 8, 15)) * 1_000, "40000000"],
        [Number(utcSeconds(2026, 11, 10)) * 1_000, "140000000"],
        [Number(utcSeconds(2026, 12, 1)) * 1_000, "50000000"],
        [Number(utcSeconds(2026, 12, 20)) * 1_000, "10000000"],
        [Number(utcSeconds(2026, 12, 25)) * 1_000, "5000000"],
        [Number(utcSeconds(2027, 1, 10)) * 1_000, "5000000"],
      ],
    );
    assert.equal(
      view.timeline[1]?.unlocksAt,
      Number(utcSeconds(2029, 11, 9)) * 1_000,
    );
  });

  test("a pool with no open stake has empty charts, and groups of nothing", async () => {
    const pool = await statsWorld();
    await closeStakes(pool, false);
    const view = statsViewOf(await read(pool), options(pool), "", null);
    assert.equal(view.openStakes, 0);
    assert.equal(view.stakers, 0);
    assert.deepEqual(view.unlocks, [{ month: null, stakes: 0, tokens: "0" }]);
    assert.deepEqual(view.deposits, []);
    assert.deepEqual(view.topStakers, []);
    assert.deepEqual(view.stakerList, []);
    assert.deepEqual(view.sizes, []);
    assert.deepEqual(view.timeline, []);
    assert.deepEqual(view.lockups[0], {
      fromDays: 60,
      toDays: 120,
      stakes: 0,
      tokens: "0",
      tokenShare: 0,
      poolShare: 0,
    });
  });
});

describe("statsViewOf: the stakers", () => {
  test("the charted stakers are the largest by share of the pool, as many as configured", async () => {
    const pool = await statsWorld();
    const view = statsViewOf(await read(pool), options(pool), "", null);
    assert.deepEqual(view.topStakers, [
      {
        owner: pool.first,
        label: null,
        tokens: "180000000",
        stakes: 2,
        poolShare: 0.8,
      },
      {
        owner: pool.second,
        label: "A named staker",
        tokens: "50000000",
        stakes: 1,
        poolShare: 0.15,
      },
    ]);
  });

  test("the stakers' list gives each one's rank, share, Sea Creature size and stake count", async () => {
    const pool = await statsWorld();
    const view = statsViewOf(await read(pool), options(pool), "", null);
    assert.deepEqual(view.stakerList, [
      {
        rank: 1,
        owner: pool.first,
        label: null,
        tokens: "180000000",
        stakes: 2,
        poolShare: 0.8,
        seaCreature: "size of 0.8",
      },
      {
        rank: 2,
        owner: pool.second,
        label: "A named staker",
        tokens: "50000000",
        stakes: 1,
        poolShare: 0.15,
        seaCreature: "size of 0.15",
      },
      {
        rank: 3,
        owner: pool.third,
        label: null,
        tokens: "10000000",
        stakes: 1,
        poolShare: 0.025,
        seaCreature: "size of 0.025",
      },
      {
        rank: 4,
        owner: pool.fourth,
        label: null,
        tokens: "5000000",
        stakes: 1,
        poolShare: 0.0125,
        seaCreature: "size of 0.0125",
      },
    ]);
  });

  test("stakers with the same shares stand in the order of their addresses", async () => {
    const pool = await statsWorld();
    assert.ok(pool.fourth < pool.fifth);
    const view = statsViewOf(
      await read(pool),
      options(pool, { listedStakers: 100 }),
      "",
      null,
    );
    assert.deepEqual(
      view.stakerList.map((staker) => [staker.rank, staker.owner]),
      [
        [1, pool.first],
        [2, pool.second],
        [3, pool.third],
        [4, pool.fourth],
        [5, pool.fifth],
      ],
    );
  });

  test("the list may be shorter than the chart: each has as many as configured", async () => {
    const pool = await statsWorld();
    const view = statsViewOf(
      await read(pool),
      options(pool, { topStakers: 3, listedStakers: 1 }),
      "",
      null,
    );
    assert.deepEqual(
      view.topStakers.map((staker) => staker.owner),
      [pool.first, pool.second, pool.third],
    );
    assert.deepEqual(
      view.stakerList.map((staker) => staker.owner),
      [pool.first],
    );
  });

  test("the stakers of each Sea Creature size are counted, from the smallest share up", async () => {
    const pool = await statsWorld();
    const view = statsViewOf(await read(pool), options(pool), "", null);
    assert.deepEqual(view.sizes, [
      { seaCreature: "size of 0.0125", stakers: 2 },
      { seaCreature: "size of 0.025", stakers: 1 },
      { seaCreature: "size of 0.15", stakers: 1 },
      { seaCreature: "size of 0.8", stakers: 1 },
    ]);
  });

  test("the weight of a lock-up runs in a straight line from 1 at 60 days to 2 at 1,095 days", async () => {
    const pool = await statsWorld();
    const view = statsViewOf(await read(pool), options(pool), "", null);
    /*- Twenty-one points, 51.75 days and 0.05 of weight apart; a
        point's days are rounded to whole days. */
    assert.deepEqual(
      view.weightCurve.map((point) => point.days),
      [
        60, 112, 164, 215, 267, 319, 371, 422, 474, 526, 578, 629, 681, 733,
        785, 836, 888, 940, 992, 1043, 1095,
      ],
    );
    assert.deepEqual(
      view.weightCurve.map((point) => point.weight),
      Array.from({ length: 21 }, (_, step) => (20 + step) / 20),
    );
  });
});

describe("statsViewOf: the heat maps and the pool's activity", () => {
  test("with no wallet searched for, the squares are the largest holders", async () => {
    const pool = await statsWorld();
    const { heatmap } = statsViewOf(await read(pool), options(pool), "", null);
    assert.deepEqual(
      {
        ...heatmap,
        cells: heatmap.cells.map(({ program: _, ...cell }) => cell),
      },
      {
        cells: [
          {
            rank: 1,
            owner: pool.exchange,
            label: "An exchange's pool",
            total: "300000000",
            staked: "0",
            supplyShare: 0.075,
            poolShare: 0,
          },
          {
            rank: 2,
            owner: pool.first,
            label: null,
            total: "200000000",
            staked: "180000000",
            supplyShare: 0.05,
            poolShare: 0.8,
          },
          {
            rank: 3,
            owner: pool.second,
            label: "A named staker",
            total: "50000000",
            staked: "50000000",
            supplyShare: 0.0125,
            poolShare: 0.15,
          },
        ],
        mode: "top",
        highlight: null,
        search: "none",
        wallet: null,
        neighbors: 1,
      },
    );
  });

  test("a searched wallet among the largest holders is highlighted where it stands", async () => {
    const pool = await statsWorld();
    const { heatmap } = statsViewOf(
      await read(pool),
      options(pool),
      pool.first,
      null,
    );
    assert.equal(heatmap.mode, "top");
    assert.equal(heatmap.highlight, 2);
    assert.equal(heatmap.search, "found");
    assert.equal(heatmap.wallet, pool.first);
    assert.deepEqual(
      heatmap.cells.map((cell) => cell.rank),
      [1, 2, 3],
    );
  });

  test("a searched wallet further down moves the squares to its neighbors above and below", async () => {
    const pool = await statsWorld();
    const { heatmap } = statsViewOf(
      await read(pool),
      options(pool),
      pool.fourth,
      null,
    );
    assert.equal(heatmap.mode, "around");
    assert.equal(heatmap.highlight, 6);
    assert.deepEqual(
      heatmap.cells.map((cell) => [cell.rank, cell.owner]),
      [
        [5, pool.twoAccounts],
        [6, pool.fourth],
        [7, pool.fifth],
      ],
    );
    assert.equal(heatmap.neighbors, 1);
  });

  test("a wallet typed in other capitals is found, and named as the chain writes it", async () => {
    const pool = await statsWorld();
    const typed = pool.fourth.toLowerCase();
    assert.notEqual(typed, pool.fourth);
    const { heatmap } = statsViewOf(
      await read(pool),
      options(pool),
      typed,
      null,
    );
    assert.equal(heatmap.search, "found");
    assert.equal(heatmap.wallet, pool.fourth);
    assert.equal(heatmap.highlight, 6);
  });

  test("an address that holds none of the token, and text that is no address, show the largest holders", async () => {
    const pool = await statsWorld();
    const data = await read(pool);
    for (const [typed, search] of [
      [dummyAddress(77), "absent"],
      ["not an address", "invalid"],
    ] as const) {
      const { heatmap } = statsViewOf(data, options(pool), typed, null);
      assert.equal(heatmap.search, search);
      assert.equal(heatmap.mode, "top");
      assert.equal(heatmap.highlight, null);
      assert.equal(heatmap.wallet, null);
      assert.equal(heatmap.cells.length, 3);
    }
  });

  test("the pool's activity is handed on as it is known: not at all, or by day", async () => {
    const pool = await statsWorld();
    const data = await read(pool);
    assert.equal(statsViewOf(data, options(pool), "", null).activity, null);
    const activity: PoolActivity = {
      days: [{ day: "2027-01-14", transactions: 3 }],
      from: "2024-04-11",
      to: "2027-01-15",
      complete: true,
      readAt: CLOCK_START,
    };
    assert.deepEqual(
      statsViewOf(data, options(pool), "", activity).activity,
      activity,
    );
  });
});
