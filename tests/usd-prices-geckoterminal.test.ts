/**
 * Tests of the app's GeckoTerminal client (`geckoTerminalClient` in
 * `lib/prices/usd-prices.ts`): what it asks, and how it reads an
 * answer.
 *
 * No test asks GeckoTerminal for anything. The client sends its
 * requests with Node's `fetch`, which each test replaces, for the one
 * call that needs it, with a stand-in that gives a made-up answer in
 * the words of GeckoTerminal's api (`helpers/service-geckoterminal.ts`).
 *
 * The client keeps to GeckoTerminal's limit of twenty requests a
 * minute, counted for the whole process. This file sends fewer, so no
 * test waits for its turn.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  geckoTerminalClient,
  poolSource,
  type GeckoTerminalAsk,
  type PoolClient,
} from "../lib/prices/usd-prices.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import {
  candlesAnswer,
  candlesUrl,
  fakeFetch,
  jsonAnswer,
  noAnswer,
  poolsAnswer,
  poolsUrl,
  withFetch,
  type Answer,
  type ListedPool,
} from "./helpers/service-geckoterminal.ts";

/** GeckoTerminal's name for the network in these tests. */
const NETWORK = "a-network-of-tests";

/** The token priced. */
const MINT = dummyAddress(60);

/** The token it trades against. */
const SOL = dummyAddress(61);

/** A token that is neither. */
const STRANGER = dummyAddress(62);

/** The pool GeckoTerminal lists first. */
const FIRST = dummyAddress(70);

/** The pool it lists second, with the token on its other side. */
const SECOND = dummyAddress(71);

/** The pool it lists third, which does not trade the token. */
const THIRD = dummyAddress(72);

/** The pool it lists fourth. */
const FOURTH = dummyAddress(73);

/** The pool it lists fifth: the deepest of all. */
const FIFTH = dummyAddress(74);

/** The token's pools, in the order GeckoTerminal lists them. */
const LISTED: ReadonlyArray<ListedPool> = [
  { address: FIRST, base: MINT, quote: SOL, reserveUsd: "1500.5" },
  { address: SECOND, base: SOL, quote: MINT, reserveUsd: "98000.25" },
  { address: THIRD, base: STRANGER, quote: SOL, reserveUsd: "250000.0" },
  { address: FOURTH, base: MINT, quote: SOL, reserveUsd: "7000" },
  { address: FIFTH, base: MINT, quote: SOL, reserveUsd: "999999.99" },
];

/** When the newest candle of these tests opened: seconds since 1970. */
const OPENED = 1_799_999_940;

/**
 * Makes the client, as the app does.
 *
 * @param changes - The settings a test sets itself.
 * @returns The client.
 */
function client(changes: Partial<GeckoTerminalAsk> = {}): PoolClient {
  return geckoTerminalClient({
    network: NETWORK,
    poolsConsidered: 4,
    timeoutMs: 15_000,
    stopping: new AbortController().signal,
    ...changes,
  });
}

/**
 * Asks the client for a pool's newest candle, answered by a stand-in.
 *
 * @param answer - What GeckoTerminal answers.
 * @returns What the client made of it.
 */
async function candleFrom(answer: Answer): Promise<unknown> {
  const fake = fakeFetch(new Map([[candlesUrl(NETWORK, FIRST, MINT), answer]]));
  return withFetch(fake.fetch, async () => client().newestCandle(FIRST, MINT));
}

describe("geckoTerminalClient: a token's pools", () => {
  test("the pools are asked of GeckoTerminal's own api, for the network named, with no key", async () => {
    const fake = fakeFetch(
      new Map([
        [poolsUrl(NETWORK, MINT), jsonAnswer(poolsAnswer(NETWORK, []))],
      ]),
    );
    await withFetch(fake.fetch, async () => client().pools(MINT));
    assert.deepEqual(
      fake.sent.map(({ url, headers }) => [url, headers]),
      [
        [
          `https://api.geckoterminal.com/api/v2/networks/a-network-of-tests/tokens/${MINT}/pools?page=1`,
          { accept: "application/json" },
        ],
      ],
    );
  });

  test("of the pools listed first, as many as configured, those that trade the token come back deepest first", async () => {
    const fake = fakeFetch(
      new Map([
        [poolsUrl(NETWORK, MINT), jsonAnswer(poolsAnswer(NETWORK, LISTED))],
      ]),
    );
    const pools = await withFetch(fake.fetch, async () => client().pools(MINT));
    /*- Four pools are looked at. The third trades another token. The
        fifth, deep as it is, is not among the four. */
    assert.deepEqual(
      pools.map((pool) => [pool.address, pool.liquidityUsd]),
      [
        [SECOND, 98_000.25],
        [FOURTH, 7_000],
        [FIRST, 1_500.5],
      ],
    );
    assert.equal(fake.sent.length, 1);
  });

  test("a pool whose holdings GeckoTerminal does not give counts as holding nothing", async () => {
    const fake = fakeFetch(
      new Map([
        [
          poolsUrl(NETWORK, MINT),
          jsonAnswer(
            poolsAnswer(NETWORK, [
              { address: FIRST, base: MINT, quote: SOL, reserveUsd: null },
              { address: FOURTH, base: MINT, quote: SOL, reserveUsd: "12.5" },
            ]),
          ),
        ],
      ]),
    );
    const pools = await withFetch(fake.fetch, async () => client().pools(MINT));
    assert.deepEqual(
      pools.map((pool) => [pool.address, pool.liquidityUsd]),
      [
        [FOURTH, 12.5],
        [FIRST, 0],
      ],
    );
  });

  test("a token that no pool trades has no pools", async () => {
    const fake = fakeFetch(
      new Map([
        [poolsUrl(NETWORK, MINT), jsonAnswer(poolsAnswer(NETWORK, []))],
      ]),
    );
    assert.deepEqual(
      await withFetch(fake.fetch, async () => client().pools(MINT)),
      [],
    );
  });

  test("an error from GeckoTerminal says its status and what was asked", async () => {
    const fake = fakeFetch(
      new Map([
        [poolsUrl(NETWORK, MINT), jsonAnswer({ errors: [] }, 404)],
        [candlesUrl(NETWORK, FIRST, MINT), jsonAnswer({ errors: [] }, 500)],
      ]),
    );
    await assert.rejects(
      withFetch(fake.fetch, async () => client().pools(MINT)),
      {
        message: `GeckoTerminal answered 404 for ${poolsUrl(NETWORK, MINT)}`,
      },
    );
    await assert.rejects(
      withFetch(fake.fetch, async () => client().newestCandle(FIRST, MINT)),
      {
        message: `GeckoTerminal answered 500 for ${candlesUrl(NETWORK, FIRST, MINT)}`,
      },
    );
  });
});

describe("geckoTerminalClient: a pool's newest candle", () => {
  test("the newest candle is asked as one candle of a minute, in US dollars, for the token", async () => {
    const fake = fakeFetch(
      new Map([
        [
          candlesUrl(NETWORK, FIRST, MINT),
          jsonAnswer(
            candlesAnswer(
              [[OPENED, 0.0121, 0.0125, 0.012, 0.01234, 345.67]],
              MINT,
              SOL,
            ),
          ),
        ],
      ]),
    );
    const candle = await withFetch(fake.fetch, async () =>
      client().newestCandle(FIRST, MINT),
    );
    assert.deepEqual(
      fake.sent.map(({ url }) => url),
      [
        `https://api.geckoterminal.com/api/v2/networks/a-network-of-tests/pools/${FIRST}/ohlcv/minute?aggregate=1&limit=1&currency=usd&token=${MINT}`,
      ],
    );
    /*- The candle's time is the time it opened, in milliseconds, and
        its price is its close: the fifth number of the six. */
    assert.deepEqual(candle, { at: 1_799_999_940_000, close: 0.01234 });
  });

  test("a pool that has not traded has no candle", async () => {
    assert.equal(
      await candleFrom(jsonAnswer(candlesAnswer([], MINT, SOL))),
      null,
    );
  });

  test("a candle with no price above zero is no candle", async () => {
    assert.equal(
      await candleFrom(
        jsonAnswer(candlesAnswer([[OPENED, 0, 0, 0, 0, 0]], MINT, SOL)),
      ),
      null,
    );
  });

  test("candles GeckoTerminal puts out of reach, with a 401, are no candle", async () => {
    assert.equal(await candleFrom(jsonAnswer({ errors: [] }, 401)), null);
  });

  test("an answer with no list of candles is an error that names the pool", async () => {
    await assert.rejects(candleFrom(jsonAnswer({ data: { attributes: {} } })), {
      message: `GeckoTerminal gave no candle list for pool ${FIRST}`,
    });
  });
});

describe("geckoTerminalClient: time limits and stopping", () => {
  test("a request that outlasts the time allowed is given up, and the error says so", async () => {
    const fake = fakeFetch(new Map([[poolsUrl(NETWORK, MINT), noAnswer]]));
    await assert.rejects(
      withFetch(fake.fetch, async () => client({ timeoutMs: 5 }).pools(MINT)),
      { message: "GeckoTerminal gave no answer within 0.005 seconds" },
    );
    assert.equal(fake.sent.length, 1);
  });

  test("a request under way ends when the app stops", async () => {
    const stopping = new AbortController();
    const reason = new Error("the app is stopping");
    const fake = fakeFetch(
      new Map<string, Answer>([
        [
          poolsUrl(NETWORK, MINT),
          (request) => {
            const ended = noAnswer(request);
            stopping.abort(reason);
            return ended;
          },
        ],
      ]),
    );
    await assert.rejects(
      withFetch(fake.fetch, async () =>
        client({ stopping: stopping.signal }).pools(MINT),
      ),
      (thrown) => thrown === reason,
    );
    assert.equal(fake.sent[0]?.signal?.aborted, true);
  });

  test("a wait for GeckoTerminal's limit ends when the app stops, and nothing is asked again", async () => {
    const stopping = new AbortController();
    const fake = fakeFetch(
      new Map<string, Answer>([
        [
          poolsUrl(NETWORK, MINT),
          () => {
            stopping.abort();
            return new Response("Too many requests", { status: 429 });
          },
        ],
      ]),
    );
    await assert.rejects(
      withFetch(fake.fetch, async () =>
        client({ stopping: stopping.signal }).pools(MINT),
      ),
      { name: "AbortError" },
    );
    assert.equal(fake.sent.length, 1);
  });
});

describe("a pool source over the GeckoTerminal client", () => {
  test("a token's price is the close of the fresh candle found among its deepest pools", async () => {
    const now = (OPENED + 120) * 1_000;
    const fake = fakeFetch(
      new Map([
        [poolsUrl(NETWORK, MINT), jsonAnswer(poolsAnswer(NETWORK, LISTED))],
        [
          candlesUrl(NETWORK, SECOND, MINT),
          jsonAnswer(
            candlesAnswer(
              [[OPENED - 10_800, 0.0118, 0.012, 0.0117, 0.0119, 20.5]],
              SOL,
              MINT,
            ),
          ),
        ],
        [
          candlesUrl(NETWORK, FOURTH, MINT),
          jsonAnswer(
            candlesAnswer(
              [[OPENED, 0.0121, 0.0125, 0.012, 0.01234, 345.67]],
              MINT,
              SOL,
            ),
          ),
        ],
      ]),
    );
    const source = poolSource(
      "GeckoTerminal",
      client(),
      {
        poolsTried: 2,
        minLiquidityUsd: 5_000,
        freshMs: 600_000,
        maxAgeMs: 172_800_000,
      },
      () => now,
    );
    const price = await withFetch(fake.fetch, async () => source.price(MINT));
    /*- Of the four pools looked at, two hold 5,000 US dollars or more.
        The deeper one last traded three hours ago. The other traded
        two minutes ago, so its close is the price. */
    assert.deepEqual(price, {
      usd: 0.01234,
      at: 1_799_999_940_000,
      source: "GeckoTerminal",
    });
    assert.deepEqual(
      fake.sent.map(({ url }) => url),
      [
        poolsUrl(NETWORK, MINT),
        candlesUrl(NETWORK, SECOND, MINT),
        candlesUrl(NETWORK, FOURTH, MINT),
      ],
    );
  });
});
