/**
 * Tests of how a pool source chooses a token's price in US dollars
 * among the token's pools (`lib/prices/usd-prices.ts`: `poolSource`).
 *
 * The pool-price service here is a stand-in, and the clock is the
 * test's own: no test asks a price service for anything.
 *
 * The rules are those of `docs/engineering.md`, "The Price Read". A
 * pool that holds less than the least allowed is left out. The newest
 * candle of the first pools is read, and its close is the price. A
 * fresh candle is taken at once. Otherwise the newest candle among the
 * pools tried is taken, unless it is older than the oldest allowed.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  poolSource,
  type NewestCandle,
  type PoolClient,
  type PoolRules,
  type PricedPool,
  type UsdPrice,
} from "../lib/prices/usd-prices.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import { CLOCK_START } from "./helpers/fake-clock.ts";

/** A minute, in milliseconds. */
const MINUTE = 60_000;

/** An hour, in milliseconds. */
const HOUR = 60 * MINUTE;

/** A day, in milliseconds. */
const DAY = 24 * HOUR;

/** How a pool is chosen in these tests: none is the shipped value. */
const RULES: PoolRules = {
  poolsTried: 2,
  minLiquidityUsd: 500,
  freshMs: 10 * MINUTE,
  maxAgeMs: 2 * DAY,
};

/** The token priced. */
const MINT = dummyAddress(60);

/** The deepest pool of the token. */
const DEEP = dummyAddress(70);

/** Its second pool. */
const MIDDLE = dummyAddress(71);

/** Its shallowest pool. */
const SHALLOW = dummyAddress(72);

/** A stand-in for a pool-price service. */
interface FakeClient {
  /** The client a pool source is given. */
  readonly client: PoolClient;
  /** Every question asked, in order: `pools` or `candle <pool>`. */
  readonly asked: Array<string>;
}

/**
 * Makes a pool-price service that answers what a test sets.
 *
 * @param pools - The token's pools, deepest first.
 * @param candles - Each pool's newest candle, by the pool's address;
 *   a pool not named has none.
 * @returns The client, and what it was asked.
 */
function fakeClient(
  pools: ReadonlyArray<PricedPool>,
  candles: ReadonlyMap<string, NewestCandle>,
): FakeClient {
  const asked: Array<string> = [];
  return {
    asked,
    client: {
      pools: async (mint) => {
        assert.equal(mint, MINT);
        asked.push("pools");
        return pools;
      },
      newestCandle: async (pool, mint) => {
        assert.equal(mint, MINT);
        asked.push(`candle ${pool}`);
        return candles.get(pool) ?? null;
      },
    },
  };
}

/**
 * A candle that opened some time before the clock's first reading.
 *
 * @param age - How long before, in milliseconds.
 * @param close - The price at its end, in US dollars.
 * @returns The candle.
 */
function candle(age: number, close: number): NewestCandle {
  return { at: CLOCK_START - age, close };
}

/** The token's three pools, deepest first. */
const THREE_POOLS: ReadonlyArray<PricedPool> = [
  { address: DEEP, liquidityUsd: 90_000 },
  { address: MIDDLE, liquidityUsd: 4_000 },
  { address: SHALLOW, liquidityUsd: 600 },
];

/**
 * Asks a pool source over a stand-in service for the token's price.
 *
 * @param fake - The stand-in service.
 * @param rules - How a pool is chosen.
 * @returns The price, or `null` for none.
 */
async function priceFrom(
  fake: FakeClient,
  rules: PoolRules = RULES,
): Promise<UsdPrice | null> {
  const source = poolSource(
    "A pool service",
    fake.client,
    rules,
    () => CLOCK_START,
  );
  return source.price(MINT);
}

describe("poolSource", () => {
  test("a fresh candle of the deepest pool is the price, and no other pool is asked", async () => {
    const fake = fakeClient(
      THREE_POOLS,
      new Map([
        [DEEP, candle(5 * MINUTE, 0.0123)],
        [MIDDLE, candle(MINUTE, 0.5)],
      ]),
    );
    assert.deepEqual(await priceFrom(fake), {
      usd: 0.0123,
      at: CLOCK_START - 5 * MINUTE,
      source: "A pool service",
    });
    assert.deepEqual(fake.asked, ["pools", `candle ${DEEP}`]);
  });

  test("with no fresh candle, the newest candle of the pools tried is the price, however deep its pool", async () => {
    const shallowNewer = fakeClient(
      THREE_POOLS,
      new Map([
        [DEEP, candle(3 * HOUR, 0.02)],
        [MIDDLE, candle(HOUR, 0.03)],
      ]),
    );
    assert.deepEqual(await priceFrom(shallowNewer), {
      usd: 0.03,
      at: CLOCK_START - HOUR,
      source: "A pool service",
    });
    const deepNewer = fakeClient(
      THREE_POOLS,
      new Map([
        [DEEP, candle(HOUR, 0.02)],
        [MIDDLE, candle(3 * HOUR, 0.03)],
      ]),
    );
    assert.deepEqual(await priceFrom(deepNewer), {
      usd: 0.02,
      at: CLOCK_START - HOUR,
      source: "A pool service",
    });
  });

  test("a fresh candle of a shallower pool is taken once the deeper pool's old one was read", async () => {
    const fake = fakeClient(
      THREE_POOLS,
      new Map([
        [DEEP, candle(3 * HOUR, 0.02)],
        [MIDDLE, candle(2 * MINUTE, 0.03)],
      ]),
    );
    assert.equal((await priceFrom(fake))?.usd, 0.03);
    assert.deepEqual(fake.asked, [
      "pools",
      `candle ${DEEP}`,
      `candle ${MIDDLE}`,
    ]);
  });

  test("a candle one millisecond younger than the fresh limit is taken at once", async () => {
    const fake = fakeClient(
      THREE_POOLS,
      new Map([
        [DEEP, candle(10 * MINUTE - 1, 0.02)],
        [MIDDLE, candle(MINUTE, 0.03)],
      ]),
    );
    assert.equal((await priceFrom(fake))?.usd, 0.02);
    assert.deepEqual(fake.asked, ["pools", `candle ${DEEP}`]);
  });

  test("a candle exactly as old as the fresh limit is not younger than it, so the next pool is asked too", async () => {
    const fake = fakeClient(
      THREE_POOLS,
      new Map([
        [DEEP, candle(10 * MINUTE, 0.02)],
        [MIDDLE, candle(MINUTE, 0.03)],
      ]),
    );
    /*- The settings say that a candle younger than the limit is taken
        at once. This one is not younger, and the next pool's is. */
    assert.equal((await priceFrom(fake))?.usd, 0.03);
    assert.deepEqual(fake.asked, [
      "pools",
      `candle ${DEEP}`,
      `candle ${MIDDLE}`,
    ]);
  });

  test("only as many pools as configured are asked for a candle", async () => {
    const candles = new Map([
      [DEEP, candle(3 * HOUR, 0.02)],
      [MIDDLE, candle(5 * HOUR, 0.03)],
      [SHALLOW, candle(MINUTE, 0.04)],
    ]);
    const two = fakeClient(THREE_POOLS, candles);
    assert.equal((await priceFrom(two))?.usd, 0.02);
    assert.deepEqual(two.asked, [
      "pools",
      `candle ${DEEP}`,
      `candle ${MIDDLE}`,
    ]);
    const three = fakeClient(THREE_POOLS, candles);
    assert.equal(
      (await priceFrom(three, { ...RULES, poolsTried: 3 }))?.usd,
      0.04,
    );
    assert.equal(three.asked.length, 4);
  });

  test("a pool that holds less than the least allowed is not asked, and one that holds just that is", async () => {
    const fake = fakeClient(
      [
        { address: DEEP, liquidityUsd: 500 },
        { address: MIDDLE, liquidityUsd: 499.99 },
      ],
      new Map([
        [DEEP, candle(3 * HOUR, 0.02)],
        [MIDDLE, candle(MINUTE, 0.03)],
      ]),
    );
    assert.equal((await priceFrom(fake))?.usd, 0.02);
    assert.deepEqual(fake.asked, ["pools", `candle ${DEEP}`]);
  });

  test("a token with no pool, or none deep enough, has no price", async () => {
    const none = fakeClient([], new Map());
    assert.equal(await priceFrom(none), null);
    assert.deepEqual(none.asked, ["pools"]);
    const shallow = fakeClient(
      [{ address: SHALLOW, liquidityUsd: 120 }],
      new Map([[SHALLOW, candle(MINUTE, 0.03)]]),
    );
    assert.equal(await priceFrom(shallow), null);
    assert.deepEqual(shallow.asked, ["pools"]);
  });

  test("a candle older than the oldest allowed gives no price, and one of just that age does", async () => {
    const tooOld = fakeClient(
      THREE_POOLS,
      new Map([
        [DEEP, candle(2 * DAY + 1, 0.02)],
        [MIDDLE, candle(40 * DAY, 0.03)],
      ]),
    );
    assert.equal(await priceFrom(tooOld), null);
    const oldEnough = fakeClient(
      THREE_POOLS,
      new Map([[DEEP, candle(2 * DAY, 0.02)]]),
    );
    assert.deepEqual(await priceFrom(oldEnough), {
      usd: 0.02,
      at: CLOCK_START - 2 * DAY,
      source: "A pool service",
    });
  });

  test("a pool with no candle, and a candle with no price above zero, are passed over", async () => {
    const fake = fakeClient(
      THREE_POOLS,
      new Map([
        [MIDDLE, candle(MINUTE, 0)],
        [SHALLOW, candle(HOUR, 0.04)],
      ]),
    );
    assert.deepEqual(await priceFrom(fake, { ...RULES, poolsTried: 3 }), {
      usd: 0.04,
      at: CLOCK_START - HOUR,
      source: "A pool service",
    });
    const nothing = fakeClient(
      THREE_POOLS,
      new Map([[DEEP, candle(MINUTE, -1)]]),
    );
    assert.equal(await priceFrom(nothing), null);
  });

  test("a failure of the service reaches the caller as it is", async () => {
    const down = new Error("the service answered 500");
    const noPools: PoolClient = {
      pools: async () => {
        throw down;
      },
      newestCandle: async () => null,
    };
    await assert.rejects(
      poolSource("A pool service", noPools, RULES, () => CLOCK_START).price(
        MINT,
      ),
      (thrown) => thrown === down,
    );
    const noCandle: PoolClient = {
      pools: async () => THREE_POOLS,
      newestCandle: async () => {
        throw down;
      },
    };
    await assert.rejects(
      poolSource("A pool service", noCandle, RULES, () => CLOCK_START).price(
        MINT,
      ),
      (thrown) => thrown === down,
    );
  });

  test("with no clock of its own, a pool source reads the computer's: a candle of 1970 is too old", async () => {
    const fake = fakeClient(
      THREE_POOLS,
      new Map([[DEEP, { at: 0, close: 2 }]]),
    );
    const source = poolSource("A pool service", fake.client, RULES);
    assert.equal(await source.price(MINT), null);
  });
});
