/**
 * What a token is worth in US dollars, as far as a price service says.
 *
 * The prices come through the `crypto-price-fetchers` package, which
 * holds the clients of the price services. This module asks, keeps
 * and ages what they answer; it holds no client of its own.
 *
 * A price service can take a long time: GeckoTerminal allows few
 * requests a minute, and its client waits its turn. So no request of
 * the page ever waits for a price. {@link UsdPrices.known} answers at
 * once with what is kept, and starts a round of asking in the
 * background when what is kept is old. A page that asks again later
 * gets the newer prices.
 *
 * A source that fails is said once in the log, and the next source is
 * asked. A token no source prices keeps the price it had, with the
 * time that price is from, so the page can say how old it is. A token
 * never priced has none, and the page then shows no dollars for it.
 *
 * With no api key, a token's price is the close of the newest candle
 * among its pools ({@link poolSource}): a candle is one minute of a
 * pool's trading. The pools are tried deepest first. A candle that is
 * fresh is taken at once. A token that trades seldom has no fresh
 * candle, and the newest one of the pools tried is taken, however deep
 * its pool: the deepest pool may not have traded for years.
 *
 * @module
 */
import { setTimeout as wait } from "node:timers/promises";
import {
  candlePage,
  candlePrice,
  geckoTerminalSettings,
  poolsByLiquidity,
  tokenPools,
} from "crypto-price-fetchers/dex-prices/geckoterminal";
import { reasonOf } from "../error-message.ts";
import type { Log } from "../log/log.ts";

/** A token's price. */
export interface UsdPrice {
  /** What one whole token is worth, in US dollars. */
  readonly usd: number;
  /** When the price is from, in milliseconds since 1970. */
  readonly at: number;
  /** The service that gave it. */
  readonly source: string;
}

/** A price service. */
export interface PriceSource {
  /** The service's name, as the page and the log give it. */
  readonly name: string;
  /** A token's price now; `null` when the service has none. */
  readonly price: (mint: string) => Promise<UsdPrice | null>;
}

/** A pool that trades a token. */
export interface PricedPool {
  /** The pool's address. */
  readonly address: string;
  /** What the pool holds, in US dollars. */
  readonly liquidityUsd: number;
}

/** The newest minute of a pool's trading. */
export interface NewestCandle {
  /** When the minute began, in milliseconds since 1970. */
  readonly at: number;
  /** The token's price at the minute's end, in US dollars. */
  readonly close: number;
}

/** The part of a pool-price service that a pool source asks. */
export interface PoolClient {
  /** The pools that trade a token, deepest first. */
  readonly pools: (mint: string) => Promise<ReadonlyArray<PricedPool>>;
  /** A pool's newest candle for a token; `null` when it has none. */
  readonly newestCandle: (
    pool: string,
    mint: string,
  ) => Promise<NewestCandle | null>;
}

/** How a pool source chooses among a token's pools. */
export interface PoolRules {
  /** How many pools, deepest first, are asked for a candle. */
  readonly poolsTried: number;
  /** The least a pool must hold, in US dollars, to be asked. */
  readonly minLiquidityUsd: number;
  /** A candle younger than this is taken at once, in ms. */
  readonly freshMs: number;
  /** A candle older than this gives no price, in ms. */
  readonly maxAgeMs: number;
}

/** How GeckoTerminal is asked. */
export interface GeckoTerminalAsk {
  /** GeckoTerminal's name for the network. */
  readonly network: string;
  /** How many of the pools listed first are looked at. */
  readonly poolsConsidered: number;
  /** How long one request may take, in ms. */
  readonly timeoutMs: number;
  /** Ends every wait and request when the app stops. */
  readonly stopping: AbortSignal;
}

/**
 * Asks GeckoTerminal, without a key, through `crypto-price-fetchers`.
 *
 * @param ask - The network, and the limits of a request.
 * @returns The client.
 */
export function geckoTerminalClient(ask: GeckoTerminalAsk): PoolClient {
  const settings = geckoTerminalSettings({
    timeoutMs: ask.timeoutMs,
    sleep: async (ms) => {
      await wait(ms, undefined, { signal: ask.stopping });
    },
    fetch: async (url, options) =>
      fetch(url, {
        ...options,
        signal:
          options.signal === undefined || options.signal === null
            ? ask.stopping
            : AbortSignal.any([options.signal, ask.stopping]),
      }),
  });
  return {
    pools: async (mint) =>
      poolsByLiquidity(
        await tokenPools({ network: ask.network, token: mint }, settings),
        ask.poolsConsidered,
      ),
    newestCandle: async (pool, mint) => {
      const page = await candlePage(
        {
          network: ask.network,
          pool,
          timeframe: "minute",
          token: mint,
          limit: 1,
        },
        settings,
      );
      const [candle] = page.candles;
      const opened = candle?.[0];
      return candle === undefined || opened === undefined
        ? null
        : { at: opened * 1_000, close: candlePrice(candle, "close") };
    },
  };
}

/**
 * A price source that reads a token's pools.
 *
 * @param name - The service's name.
 * @param client - Asks the service.
 * @param rules - How a pool is chosen.
 * @param now - The time, in milliseconds; tests pass their own.
 * @returns The source.
 */
export function poolSource(
  name: string,
  client: PoolClient,
  rules: PoolRules,
  now: () => number = Date.now,
): PriceSource {
  return {
    name,
    price: async (mint) => {
      const pools = (await client.pools(mint))
        .filter((pool) => pool.liquidityUsd >= rules.minLiquidityUsd)
        .slice(0, rules.poolsTried);
      let newest: NewestCandle | null = null;
      for (const pool of pools) {
        const candle = await client.newestCandle(pool.address, mint);
        if (candle !== null && candle.close > 0) {
          if (now() - candle.at < rules.freshMs) {
            return { usd: candle.close, at: candle.at, source: name };
          }
          if (newest === null || candle.at > newest.at) {
            newest = candle;
          }
        }
      }
      return newest === null || now() - newest.at > rules.maxAgeMs
        ? null
        : { usd: newest.close, at: newest.at, source: name };
    },
  };
}

/** What the keeper of prices uses. */
export interface UsdPricesDeps {
  /** The tokens to price, by mint. */
  readonly mints: ReadonlyArray<string>;
  /** The services, in the order they are asked. */
  readonly sources: ReadonlyArray<PriceSource>;
  /**
   * How long a price is kept before it is asked for again, in ms. It
   * is asked each time: the person can pick another
   * (`price-frequency.ts`).
   */
  readonly cacheMs: () => number;
  /** A token's ticker, by its mint, for the log. */
  readonly symbolOf: (mint: string) => string;
  /** The log. */
  readonly log: Log;
  /** The time, in milliseconds; tests pass their own. */
  readonly now?: () => number;
}

/** The prices the app keeps. */
export interface UsdPrices {
  /**
   * The prices known now, by mint. When they are old, a round of
   * asking starts in the background; this never waits for it.
   */
  readonly known: () => Readonly<Record<string, UsdPrice>>;
  /** Settles once the round under way, if any, has ended. */
  readonly settled: () => Promise<void>;
  /** Starts no further round, for a shutdown. */
  readonly stop: () => void;
}

/**
 * Keeps the tokens' prices.
 *
 * @param deps - The tokens, the services, and how long a price lasts.
 * @returns The keeper. It asks nothing until `known` is first called.
 */
export function createUsdPrices(deps: UsdPricesDeps): UsdPrices {
  const now = deps.now ?? Date.now;
  const kept = new Map<string, UsdPrice>();
  /*- What each source last failed with, for each token, so that the
      same failure is logged once and not at every round. */
  const said = new Map<string, string>();
  let askedAt = Number.NEGATIVE_INFINITY;
  let round: Promise<void> | null = null;
  let stopped = false;

  /** A token, by its ticker and its mint. */
  const named = (mint: string): string => `${deps.symbolOf(mint)} (${mint})`;

  /** Says that a source gave no price, unless the last line said so. */
  const tellNone = (source: string, mint: string, why: string): void => {
    const key = `${source} ${mint}`;
    if (!stopped && said.get(key) !== why) {
      said.set(key, why);
      deps.log.warn(
        `[prices] ${source} gave no price for ${named(mint)}: ${why}`,
      );
    }
  };

  const priceOf = async (mint: string): Promise<void> => {
    for (const source of deps.sources) {
      try {
        const price = await source.price(mint);
        if (price !== null) {
          kept.set(mint, price);
          said.delete(`${source.name} ${mint}`);
          deps.log.info(
            `[prices] ${source.name}: ${named(mint)} is $${price.usd}, as ` +
              `of ${new Date(price.at).toISOString()}`,
          );
          return;
        }
        tellNone(source.name, mint, "it knows of no recent trade");
      } catch (error) {
        tellNone(source.name, mint, reasonOf(error));
      }
    }
  };

  const ask = async (): Promise<void> => {
    for (const mint of deps.mints) {
      if (stopped) {
        return;
      }
      await priceOf(mint);
    }
  };

  return {
    known: () => {
      if (!stopped && round === null && now() - askedAt >= deps.cacheMs()) {
        askedAt = now();
        round = ask().finally(() => {
          round = null;
        });
      }
      return Object.fromEntries(kept);
    },
    settled: async () => {
      await round;
    },
    stop: () => {
      stopped = true;
    },
  };
}
