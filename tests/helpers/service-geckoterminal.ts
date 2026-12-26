/**
 * Test helper: answers in the words of GeckoTerminal's api, and a
 * stand-in for Node's `fetch` that gives them, for the tests of the
 * app's GeckoTerminal client (`geckoTerminalClient` in
 * `lib/prices/usd-prices.ts`).
 *
 * The answers are made up: every address in them is a test's own, and
 * no test asks GeckoTerminal for anything. Their shape is the one
 * GeckoTerminal's api gives: a list of pools for a token, each with
 * what it holds in US dollars and its two tokens, and a list of candles
 * for a pool, each the time it opened, its open, high, low and close
 * prices, and the volume traded.
 *
 * @module
 */

/** GeckoTerminal's own api, which is asked without a key. */
const GECKO_TERMINAL_API = "https://api.geckoterminal.com/api/v2";

/** A pool as GeckoTerminal lists it for a token. */
export interface ListedPool {
  /** The pool's address. */
  readonly address: string;
  /** The token GeckoTerminal calls the pool's base. */
  readonly base: string;
  /** The pool's other token. */
  readonly quote: string;
  /**
   * What the pool holds, in US dollars, as GeckoTerminal writes it;
   * `null` when it gives none.
   */
  readonly reserveUsd: string | null;
}

/**
 * The address GeckoTerminal lists a token's pools at.
 *
 * @param network - GeckoTerminal's name for the network.
 * @param mint - The token.
 * @returns The address.
 */
export function poolsUrl(network: string, mint: string): string {
  return `${GECKO_TERMINAL_API}/networks/${network}/tokens/${mint}/pools?page=1`;
}

/**
 * The address GeckoTerminal gives a pool's newest minute candle at,
 * priced in US dollars for one of the pool's tokens.
 *
 * @param network - GeckoTerminal's name for the network.
 * @param pool - The pool.
 * @param mint - The token the candle prices.
 * @returns The address.
 */
export function candlesUrl(
  network: string,
  pool: string,
  mint: string,
): string {
  return `${GECKO_TERMINAL_API}/networks/${network}/pools/${pool}/ohlcv/minute?aggregate=1&limit=1&currency=usd&token=${mint}`;
}

/**
 * GeckoTerminal's list of the pools that trade a token.
 *
 * @param network - GeckoTerminal's name for the network.
 * @param pools - The pools, in the order GeckoTerminal lists them.
 * @returns The answer's body.
 */
export function poolsAnswer(
  network: string,
  pools: ReadonlyArray<ListedPool>,
): unknown {
  return {
    data: pools.map((pool, index) => ({
      id: `${network}_${pool.address}`,
      type: "pool",
      attributes: {
        base_token_price_usd: "0.01234",
        base_token_price_native_currency: "0.0000878",
        quote_token_price_usd: "140.5",
        quote_token_price_native_currency: "1.0",
        address: pool.address,
        name: `Pool ${index + 1} of a test`,
        pool_created_at: "2026-04-11T10:00:00Z",
        fdv_usd: "56789.12",
        market_cap_usd: null,
        price_change_percentage: { m5: "0", h1: "0", h6: "0.4", h24: "-1.2" },
        volume_usd: { m5: "0.0", h1: "0.0", h6: "12.5", h24: "345.67" },
        reserve_in_usd: pool.reserveUsd,
      },
      relationships: {
        base_token: { data: { id: `${network}_${pool.base}`, type: "token" } },
        quote_token: {
          data: { id: `${network}_${pool.quote}`, type: "token" },
        },
        dex: { data: { id: "a-dex-of-a-test", type: "dex" } },
      },
    })),
  };
}

/**
 * GeckoTerminal's list of a pool's candles.
 *
 * @param candles - The candles, newest first: each the time it opened,
 *   in seconds since 1970, its open, high, low and close prices, and
 *   the volume traded.
 * @param base - The token GeckoTerminal calls the pool's base.
 * @param quote - The pool's other token.
 * @returns The answer's body.
 */
export function candlesAnswer(
  candles: ReadonlyArray<ReadonlyArray<number>>,
  base: string,
  quote: string,
): unknown {
  return {
    data: {
      id: "a-request-of-a-test",
      type: "ohlcv_request_response",
      attributes: { ohlcv_list: candles },
    },
    meta: {
      base: {
        address: base,
        name: "Gofurs for tests",
        symbol: "GOFURS",
        coingecko_coin_id: null,
      },
      quote: {
        address: quote,
        name: "Wrapped SOL for tests",
        symbol: "SOL",
        coingecko_coin_id: null,
      },
    },
  };
}

/** One request the stand-in for `fetch` was sent. */
export interface SentRequest {
  /** The address asked. */
  readonly url: string;
  /** The request's headers, their names in lower case. */
  readonly headers: Readonly<Record<string, string>>;
  /** What ends the request early; `null` when nothing does. */
  readonly signal: AbortSignal | null;
}

/** What the stand-in answers a request with. */
export type Answer = (request: SentRequest) => Response | Promise<Response>;

/** A stand-in for Node's `fetch`. */
export interface FakeFetch {
  /** The stand-in, in the shape of Node's `fetch`. */
  readonly fetch: typeof fetch;
  /** Every request it was sent, in order. */
  readonly sent: Array<SentRequest>;
}

/**
 * Makes a stand-in for Node's `fetch` that answers the addresses a
 * test names, and fails for any other. So nothing a test does reaches
 * the network.
 *
 * @param answers - The answer to each address.
 * @returns The stand-in, and what it was sent.
 */
export function fakeFetch(answers: ReadonlyMap<string, Answer>): FakeFetch {
  const sent: Array<SentRequest> = [];
  const stand: typeof fetch = async (input, init) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    const request: SentRequest = {
      url,
      headers: Object.fromEntries(new Headers(init?.headers)),
      signal: init?.signal ?? null,
    };
    sent.push(request);
    const answer = answers.get(url);
    if (answer === undefined) {
      throw new Error(`the test answers no request for ${url}`);
    }
    return answer(request);
  };
  return { fetch: stand, sent };
}

/**
 * An answer with a body of JSON.
 *
 * @param body - The body.
 * @param status - The answer's status; 200 when omitted.
 * @returns The answer.
 */
export function jsonAnswer(body: unknown, status = 200): Answer {
  return () =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
}

/**
 * An answer that never comes. The request ends only when its signal
 * does, with the signal's reason, as a request of Node's `fetch` does.
 * Until then it keeps the process running, as an open connection does.
 *
 * @param request - The request.
 * @returns A promise that rejects once the request's signal ends it.
 */
export function noAnswer(request: SentRequest): Promise<Response> {
  return new Promise((_resolve, reject) => {
    const { signal } = request;
    if (signal === null) {
      reject(new Error("the request carries nothing that could end it"));
      return;
    }
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    /*- A timer that is cleared before it is ever due: it stands for
        the connection, and nothing waits for it. */
    const connection = setInterval(() => undefined, 3_600_000);
    signal.addEventListener("abort", () => {
      clearInterval(connection);
      reject(signal.reason);
    });
  });
}

/**
 * Runs work with a stand-in in place of Node's `fetch`.
 *
 * @param stand - The stand-in.
 * @param work - The work that sends requests.
 * @returns What the work returned.
 */
export async function withFetch<T>(
  stand: typeof fetch,
  work: () => Promise<T>,
): Promise<T> {
  /*-
   *  TEST-ONLY global swap: `geckoTerminalClient` sends its requests
   *  with Node's own `fetch`, and takes no fetch from its caller, so
   *  there is no seam for it. Restored pristine in the `finally`
   *  below, immediately after the call that needed it.
   */
  const realFetch = globalThis.fetch;
  globalThis.fetch = stand;
  try {
    return await work();
  } finally {
    globalThis.fetch = realFetch;
  }
}
