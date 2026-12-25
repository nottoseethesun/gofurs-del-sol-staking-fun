/**
 * Tests of the read behind the page's Stats section
 * (`lib/staking/stats.ts`: `readStats`, `stakersOf`, `sizeCounts`,
 * `monthsBetween`): every open stake's receipt and every token account
 * of the token, read from a chain held in memory.
 *
 * The pool is the hand-worked one of `helpers/service-stats.ts`: 250
 * tokens staked for 400 shares, by five wallets that hold 80%, 15%,
 * 2.5%, 1.25% and 1.25% of the pool.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { getAddressEncoder, type Address } from "@solana/kit";
import type { ChainClient } from "../lib/chain/chain-client.ts";
import type { StakeReceipt } from "../lib/staking/layouts.ts";
import { readShape } from "../lib/staking/pool-reader.ts";
import {
  monthsBetween,
  readStats,
  sizeCounts,
  stakersOf,
  type StatsData,
} from "../lib/staking/stats.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import { CLOCK_START } from "./helpers/fake-clock.ts";
import { fakeCreatures, type FakeCreatures } from "./helpers/service-fakes.ts";
import { statsWorld, type StatsWorld } from "./helpers/service-stats.ts";
import {
  GOFURS,
  WORLD_TIME,
  type ServiceWorld,
} from "./helpers/service-world.ts";

/** Where a receipt holds its stake pool's address, in bytes. */
const RECEIPT_POOL_AT = 72;

/**
 * Reads the Stats section's data from a world's chain.
 *
 * @param world - The world.
 * @param creatures - Names shares.
 * @param chain - The chain client; the world's own when omitted.
 * @param labels - Names for well-known accounts; none when omitted.
 * @returns The data.
 */
async function read(
  world: ServiceWorld,
  creatures: FakeCreatures = fakeCreatures(),
  chain: ChainClient = world.chain.client,
  labels: ReadonlyMap<string, string> = new Map(),
): Promise<StatsData> {
  return readStats(
    chain,
    world.pool,
    await readShape(world.chain.client, world.pool),
    { labels },
    creatures.creatures,
    () => CLOCK_START,
  );
}

/**
 * A stake's receipt, as far as the sums of a wallet's stakes read it.
 *
 * @param owner - The wallet the stake belongs to.
 * @param amount - The tokens staked.
 * @param effective - The tokens times the stake's weight.
 * @returns The receipt.
 */
function receiptOf(
  owner: Address,
  amount: bigint,
  effective: bigint,
): StakeReceipt {
  return {
    owner,
    payer: owner,
    stakePool: dummyAddress(2),
    lockupDuration: 5_184_000n,
    depositTimestamp: 1_750_000_000n,
    depositAmount: amount,
    effectiveStake: effective,
    claimedAmounts: [],
  };
}

describe("stakersOf", () => {
  test("a wallet's stakes are summed: its tokens, its shares and how many", () => {
    const one = dummyAddress(1);
    const other = dummyAddress(2);
    const stakers = stakersOf([
      receiptOf(one, 10n, 20n),
      receiptOf(other, 7n, 7n),
      receiptOf(one, 5n, 6n),
    ]);
    assert.deepEqual(
      [...stakers],
      [
        [one, { staked: 15n, effective: 26n, stakes: 2 }],
        [other, { staked: 7n, effective: 7n, stakes: 1 }],
      ],
    );
  });

  test("no stakes, no stakers", () => {
    assert.equal(stakersOf([]).size, 0);
  });
});

describe("sizeCounts", () => {
  test("the stakers of each size are counted, in the order the sizes first come", () => {
    const sizes = new Map<Address, string>([
      [dummyAddress(1), "🦐 Shy Shrimp"],
      [dummyAddress(2), "🦐 Shy Shrimp"],
      [dummyAddress(3), "🐋 Winning Whale"],
      [dummyAddress(4), "🦐 Shy Shrimp"],
    ]);
    assert.deepEqual(sizeCounts(sizes), [
      { seaCreature: "🦐 Shy Shrimp", stakers: 3 },
      { seaCreature: "🐋 Winning Whale", stakers: 1 },
    ]);
  });

  test("no stakers, no sizes", () => {
    assert.deepEqual(sizeCounts(new Map()), []);
  });
});

describe("monthsBetween", () => {
  test("every month from the first to the last is named, across a year's end", () => {
    assert.deepEqual(monthsBetween("2026-11", "2027-02"), [
      "2026-11",
      "2026-12",
      "2027-01",
      "2027-02",
    ]);
  });

  test("one month is itself, and a first month after the last gives none", () => {
    assert.deepEqual(monthsBetween("2027-03", "2027-03"), ["2027-03"]);
    assert.deepEqual(monthsBetween("2027-04", "2027-03"), []);
  });

  test("no more than fifty years of months are named", () => {
    const months = monthsBetween("2000-01", "2100-01");
    assert.equal(months.length, 600);
    assert.equal(months[0], "2000-01");
    assert.equal(months.at(-1), "2049-12");
  });
});

describe("readStats", () => {
  test("every open stake of the pool is read, and summed by wallet", async () => {
    const pool: StatsWorld = await statsWorld();
    const data = await read(pool.world);
    assert.equal(data.receipts.length, 6);
    assert.deepEqual(
      new Map(data.stakers),
      new Map([
        [
          pool.first,
          {
            staked: 180n * GOFURS,
            effective: 320_000_000_000_000_000n,
            stakes: 2,
          },
        ],
        [
          pool.second,
          {
            staked: 50n * GOFURS,
            effective: 60_000_000_000_000_000n,
            stakes: 1,
          },
        ],
        [
          pool.third,
          {
            staked: 10n * GOFURS,
            effective: 10_000_000_000_000_000n,
            stakes: 1,
          },
        ],
        [
          pool.fourth,
          { staked: 5n * GOFURS, effective: 5_000_000_000_000_000n, stakes: 1 },
        ],
        [
          pool.fifth,
          { staked: 5n * GOFURS, effective: 5_000_000_000_000_000n, stakes: 1 },
        ],
      ]),
    );
  });

  test("the pool is read at the same time, with no wallet, and the read is timed", async () => {
    const pool = await statsWorld();
    const data = await read(pool.world);
    assert.equal(data.snapshot.wallet, null);
    assert.equal(data.snapshot.chainTime, WORLD_TIME);
    assert.equal(data.snapshot.burned, 617_602_844n);
    assert.equal(data.readAt, CLOCK_START);
  });

  test("each staker's size is that of its share of all the stakes read, from the smallest up", async () => {
    const pool = await statsWorld();
    const creatures = fakeCreatures();
    const data = await read(pool.world, creatures);
    /*- Of 400 shares: 5, 5, 10, 60 and 320. */
    assert.deepEqual(creatures.asked, [0.0125, 0.0125, 0.025, 0.15, 0.8]);
    assert.deepEqual(
      new Map(data.stakerSizes),
      new Map([
        [pool.fourth, "size of 0.0125"],
        [pool.fifth, "size of 0.0125"],
        [pool.third, "size of 0.025"],
        [pool.second, "size of 0.15"],
        [pool.first, "size of 0.8"],
      ]),
    );
    assert.deepEqual(data.sizes, [
      { seaCreature: "size of 0.0125", stakers: 2 },
      { seaCreature: "size of 0.025", stakers: 1 },
      { seaCreature: "size of 0.15", stakers: 1 },
      { seaCreature: "size of 0.8", stakers: 1 },
    ]);
  });

  test("the holders are ranked by all they own, in the wallet and staked", async () => {
    const pool = await statsWorld();
    const data = await read(
      pool.world,
      fakeCreatures(),
      pool.world.chain.client,
      new Map([[pool.exchange, "An exchange's pool"]]),
    );
    assert.deepEqual(
      data.holders.map((holder) => [
        holder.rank,
        holder.owner,
        holder.held,
        holder.staked,
        holder.label,
      ]),
      [
        [1, pool.exchange, 300n * GOFURS, 0n, "An exchange's pool"],
        [2, pool.first, 20n * GOFURS, 180n * GOFURS, null],
        [3, pool.second, 0n, 50n * GOFURS, null],
        [4, pool.third, 10n * GOFURS, 10n * GOFURS, null],
        [5, pool.twoAccounts, 7n * GOFURS, 0n, null],
        [6, pool.fourth, 0n, 5n * GOFURS, null],
        [7, pool.fifth, 0n, 5n * GOFURS, null],
      ],
    );
  });

  test("the pool's own token accounts and the burn address are no holders", async () => {
    const pool = await statsWorld();
    const owners = (await read(pool.world)).holders.map(({ owner }) => owner);
    assert.equal(owners.includes(pool.world.pool.stakePool), false);
    assert.equal(owners.includes(pool.burn), false);
    assert.equal(owners.includes(pool.empty), false);
  });

  test("a stake of another pool, and a token account of another token, are not counted", async () => {
    const pool = await statsWorld();
    const { world } = pool;
    const stranger = dummyAddress(30);
    const elsewhere = await world.openStake(stranger, 0, {
      lockupSeconds: 5_184_000n,
      depositedAt: WORLD_TIME - 86_400n,
      amount: 999n * GOFURS,
      effectiveStake: 999n * GOFURS * 1_000_000_000n,
    });
    const account = world.chain.accounts.get(elsewhere);
    assert.ok(account !== undefined);
    const data = Uint8Array.from(account.data);
    data.set(getAddressEncoder().encode(dummyAddress(31)), RECEIPT_POOL_AT);
    world.chain.accounts.set(elsewhere, { ...account, data });
    await world.giveTokens(stranger, world.wrappedSol, 5_000n);
    const after = await read(world);
    assert.equal(after.receipts.length, 6);
    assert.equal(after.stakers.has(stranger), false);
    assert.equal(after.holders.length, 7);
  });

  test("a row the endpoint cut short is passed over", async () => {
    const pool = await statsWorld();
    const { client } = pool.world.chain;
    const chain: ChainClient = {
      ...client,
      programAccounts: async (program, query, signal) => {
        const answer = await client.programAccounts(program, query, signal);
        return query.slice === undefined
          ? answer
          : {
              ...answer,
              accounts: [
                ...answer.accounts,
                { address: dummyAddress(32), data: new Uint8Array(39) },
              ],
            };
      },
    };
    const data = await read(pool.world, fakeCreatures(), chain);
    assert.equal(data.holders.length, 7);
  });

  test("a pool with no open stake has no stakers, and its holders are those of the token", async () => {
    const pool = await statsWorld();
    const { world } = pool;
    for (const [wallet, nonce] of [
      [pool.first, 0],
      [pool.first, 1],
      [pool.second, 0],
      [pool.third, 0],
      [pool.fourth, 0],
      [pool.fifth, 0],
    ] as const) {
      await world.closeStake(wallet, nonce);
    }
    const creatures = fakeCreatures();
    const data = await read(world, creatures);
    assert.deepEqual(data.receipts, []);
    assert.equal(data.stakers.size, 0);
    assert.deepEqual(data.sizes, []);
    assert.deepEqual(creatures.asked, []);
    assert.deepEqual(
      data.holders.map(({ owner }) => owner),
      [pool.exchange, pool.first, pool.third, pool.twoAccounts],
    );
  });
});
