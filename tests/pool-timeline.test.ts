/**
 * Tests of the pool's timeline (`lib/staking/pool-timeline.ts`): every
 * open stake of the pool, from when it was made to when it unlocks,
 * with what it may claim now.
 *
 * The stakes are receipts on a chain held in memory, read as the Stats
 * section reads them (`readStats`). What a stake may claim is worked
 * out by hand from the program's rule, as
 * `docs/blockchain-contract-info.md` gives it: a reward is shared by
 * shares, and a stake's shares are its tokens times its weight.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  poolTimelineOf,
  type PoolSpanView,
} from "../lib/staking/pool-timeline.ts";
import { readShape } from "../lib/staking/pool-reader.ts";
import { readStats } from "../lib/staking/stats.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import { CLOCK_START } from "./helpers/fake-clock.ts";
import { fakeCreatures } from "./helpers/service-fakes.ts";
import {
  DAY,
  GOFURS,
  SOL,
  WORLD_TIME,
  serviceWorld,
  type ServiceWorld,
} from "./helpers/service-world.ts";

/** 1,000 shares: 1,000 whole tokens at a weight of 1, scaled by 10^9. */
const THOUSAND_SHARES = 1_000n * GOFURS * 1_000_000_000n;

/**
 * Reads the pool's timeline from what the world's chain holds.
 *
 * @param world - The world.
 * @returns The timeline.
 */
async function timelineOf(
  world: ServiceWorld,
): Promise<ReadonlyArray<PoolSpanView>> {
  const { client } = world.chain;
  const data = await readStats(
    client,
    world.pool,
    await readShape(client, world.pool),
    { labels: new Map() },
    fakeCreatures().creatures,
    () => CLOCK_START,
  );
  return poolTimelineOf(data.snapshot, data.receipts);
}

describe("poolTimelineOf", () => {
  test("each stake's span runs from when it was made to when it unlocks", async () => {
    const world = serviceWorld();
    const made = WORLD_TIME - 100n * DAY;
    await world.openStake(dummyAddress(11), 0, {
      lockupSeconds: 365n * DAY,
      depositedAt: made,
      amount: 10n * GOFURS,
      effectiveStake: 12_946_859_900_000_000n,
    });
    assert.deepEqual(await timelineOf(world), [
      {
        depositedAt: Number(made) * 1_000,
        unlocksAt: Number(made + 365n * DAY) * 1_000,
        amount: "10000000",
        claimable: ["0", "0"],
      },
    ]);
  });

  test("the stakes stand oldest first, whatever order the chain lists them in", async () => {
    const world = serviceWorld();
    const stake = { lockupSeconds: 60n * DAY, effectiveStake: 1n };
    await world.openStake(dummyAddress(11), 0, {
      ...stake,
      depositedAt: WORLD_TIME - 5n * DAY,
      amount: 3n,
    });
    await world.openStake(dummyAddress(12), 0, {
      ...stake,
      depositedAt: WORLD_TIME - 50n * DAY,
      amount: 1n,
    });
    await world.openStake(dummyAddress(11), 1, {
      ...stake,
      depositedAt: WORLD_TIME - 20n * DAY,
      amount: 2n,
    });
    const timeline = await timelineOf(world);
    assert.deepEqual(
      timeline.map(({ amount }) => amount),
      ["1", "2", "3"],
    );
    assert.deepEqual(
      timeline.map(({ unlocksAt, depositedAt }) => unlocksAt - depositedAt),
      [5_184_000_000, 5_184_000_000, 5_184_000_000],
    );
  });

  test("only open stakes are on it: an unstaked stake's receipt is gone, and so is its span", async () => {
    const world = serviceWorld();
    const stake = {
      lockupSeconds: 60n * DAY,
      depositedAt: WORLD_TIME - 90n * DAY,
      effectiveStake: 1n,
    };
    await world.openStake(dummyAddress(11), 0, { ...stake, amount: 1n });
    await world.openStake(dummyAddress(11), 1, { ...stake, amount: 2n });
    await world.closeStake(dummyAddress(11), 0);
    assert.deepEqual(
      (await timelineOf(world)).map(({ amount }) => amount),
      ["2"],
    );
  });

  test("a pool with no open stake has an empty timeline", async () => {
    assert.deepEqual(await timelineOf(serviceWorld()), []);
  });

  test("when 50 SOL arrive for 1,000 shares, a stake of 12.946859 shares may claim 0.647343 SOL", async () => {
    /*- The document's example. 10 GOFURS locked for 365 days weigh
        1.29468599, so the stake's effective stake is
        10,000,000 × 1,294,685,990 = 12,946,859,900,000,000. The count
        rises by 50 SOL ÷ 1,000 shares = 0.05 SOL a share, which is
        50 × 10^9 lamports × 10^18 ÷ 10^18 on the pool's scale. The
        stake's part is 50 × 10^9 × 12,946,859,900,000,000 ÷ 10^18
        = 647,342,995 lamports. */
    const world = serviceWorld();
    world.editPool({ totalWeightedStake: THOUSAND_SHARES });
    world.setAmount(
      world.solRewards.vault,
      world.solRewards.lastAmount + 50n * SOL,
    );
    await world.openStake(dummyAddress(11), 0, {
      lockupSeconds: 365n * DAY,
      depositedAt: WORLD_TIME - 10n * DAY,
      amount: 10n * GOFURS,
      effectiveStake: 12_946_859_900_000_000n,
    });
    const [span] = await timelineOf(world);
    assert.deepEqual(span?.claimable, ["0", "647342995"]);
  });

  test("what a stake may claim counts what the pool had counted before, from each reward vault", async () => {
    /*- A stake of 100 shares (100 GOFURS at a weight of 1) last
        claimed when the SOL count stood 10^10 lower, which is 0.01 SOL
        a share, and the GOFURS count 10^6 lower. So it had 1 SOL and
        0.1 GOFURS to claim. The 50 SOL that arrive for 1,000 shares
        add 100 × 0.05 = 5 SOL. */
    const world = serviceWorld();
    world.editPool({ totalWeightedStake: THOUSAND_SHARES });
    world.setAmount(
      world.solRewards.vault,
      world.solRewards.lastAmount + 50n * SOL,
    );
    await world.openStake(dummyAddress(11), 0, {
      lockupSeconds: 60n * DAY,
      depositedAt: WORLD_TIME - 10n * DAY,
      amount: 100n * GOFURS,
      effectiveStake: 100n * GOFURS * 1_000_000_000n,
      claimed: [
        world.tokenRewards.rewardsPerEffectiveStake - 1_000_000n,
        world.solRewards.rewardsPerEffectiveStake - 10_000_000_000n,
      ],
    });
    const [span] = await timelineOf(world);
    assert.deepEqual(span?.claimable, ["100000", "6000000000"]);
  });

  test("a pool with one reward vault gives one amount to claim", async () => {
    const world = serviceWorld();
    /*- An unused place holds no vault: thirty-two zero bytes. */
    world.editPool({ places: [{ at: 1, vault: dummyAddress(0) }] });
    await world.openStake(dummyAddress(11), 0, {
      lockupSeconds: 60n * DAY,
      depositedAt: WORLD_TIME - 10n * DAY,
      amount: 100n * GOFURS,
      effectiveStake: 100n * GOFURS * 1_000_000_000n,
    });
    const [span] = await timelineOf(world);
    assert.deepEqual(span?.claimable, ["0"]);
  });
});
