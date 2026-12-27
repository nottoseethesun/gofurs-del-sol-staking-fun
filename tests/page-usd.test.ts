/**
 * Tests of what the page says an amount of a token is worth in US
 * dollars (`app/staking/ui/usd.ts`).
 *
 * A value is the amount times the price, written to the cent. A token
 * with no price has no value: the page writes `---`, and never a
 * guess, and a sum that would leave a held token out is `---` too.
 *
 * The prices of the tests are made up. Most are sums of halves and
 * quarters, which a floating-point number holds exactly, so each
 * expected value is the one a hand calculation gives. Where a value
 * is rounded to the cent, it is chosen well away from half a cent.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  priceText,
  pricedTokens,
  pricesText,
  samePrices,
  usdText,
  wholeTokens,
  worthOf,
  worthText,
  type Prices,
} from "../app/staking/ui/usd.ts";
import { pageToken } from "./helpers/page-views.ts";
import { cents, gofurs, poolOf, sol } from "./helpers/timeline-stakes.ts";

/** The staked token of the tests: six decimal places. */
const GOFURS = pageToken("GOFURS", 6, 1);

/** SOL: nine decimal places. */
const SOL = pageToken("SOL", 9, 3);

/** A token no price is known for. */
const UNPRICED = pageToken("NOPRICE", 6, 4);

/** When the made-up prices are from: 2026-12-25 15:42 UTC. */
const READ_AT = Date.UTC(2026, 11, 25, 15, 42);

/**
 * Makes up prices for the staked token and for SOL.
 *
 * @param gofurs - What one GOFURS is worth, in US dollars.
 * @param sol - What one SOL is worth.
 * @returns The prices, by each token's mint.
 */
function pricesOf(gofurs: number, sol: number): Prices {
  return {
    [GOFURS.mint]: { usd: gofurs, at: READ_AT, source: "First Source" },
    [SOL.mint]: { usd: sol, at: READ_AT, source: "Second Source" },
  };
}

describe("wholeTokens", () => {
  test("moves the decimal point down by the token's decimal places", () => {
    assert.equal(wholeTokens("1500250000", 6), 1_500.25);
    assert.equal(wholeTokens(500_000_000n, 9), 0.5);
    assert.equal(wholeTokens("1", 6), 0.000001);
    assert.equal(wholeTokens(5n, 0), 5);
    assert.equal(wholeTokens("0", 9), 0);
  });

  test("keeps the size of the largest amount the network holds", () => {
    /*- 2^64 - 1 with six decimal places: 18,446,744,073,709.551615. */
    const largest = wholeTokens(18_446_744_073_709_551_615n, 6);
    assert.ok(Math.abs(largest - 18_446_744_073_709.55) < 0.01);
  });
});

describe("usdText", () => {
  test("writes dollars and cents, the dollars grouped in threes", () => {
    assert.equal(usdText(1_234.56), "$1,234.56");
    assert.equal(usdText(1_234.5), "$1,234.50");
    assert.equal(usdText(1_000_000), "$1,000,000.00");
    assert.equal(usdText(0.25), "$0.25");
  });

  test("rounds to the nearest cent", () => {
    assert.equal(usdText(1_234.567), "$1,234.57");
    assert.equal(usdText(1_234.564), "$1,234.56");
    assert.equal(usdText(0.019), "$0.02");
    assert.equal(usdText(0.996), "$1.00");
  });

  test("writes a value under a cent as less than a cent, and not as nothing", () => {
    assert.equal(usdText(0.004), "<$0.01");
    assert.equal(usdText(0.0099), "<$0.01");
    assert.equal(usdText(0.000000002), "<$0.01");
  });

  test("writes a cent as a cent, and nothing as nothing", () => {
    assert.equal(usdText(0.01), "$0.01");
    assert.equal(usdText(0), "$0.00");
  });

  test("writes a value it does not have as missing", () => {
    assert.equal(usdText(null), "---");
    assert.equal(usdText(Number.NaN), "---");
    assert.equal(usdText(Number.POSITIVE_INFINITY), "---");
  });
});

describe("priceText", () => {
  test("writes a price of a dollar or more to the cent", () => {
    assert.equal(priceText(182.4), "$182.40");
    assert.equal(priceText(1), "$1.00");
    assert.equal(priceText(1_234.567), "$1,234.57");
  });

  test("keeps four digits that count of a price under a dollar", () => {
    assert.equal(priceText(0.1234), "$0.1234");
    assert.equal(priceText(0.00001234), "$0.00001234");
    assert.equal(priceText(0.002), "$0.002");
  });

  test("rounds a price under a dollar at its fourth digit that counts", () => {
    assert.equal(priceText(0.000012345678), "$0.00001235");
    assert.equal(priceText(0.123449), "$0.1234");
  });

  test("writes a price it does not have as missing", () => {
    assert.equal(priceText(Number.NaN), "---");
    assert.equal(priceText(Number.POSITIVE_INFINITY), "---");
  });
});

describe("worthOf", () => {
  test("adds up each amount times its price", () => {
    /*- 1,500.25 at $2.50 is $3,750.625, and half a SOL at $0.25 is
        $0.125: $3,750.75 together. */
    const holdings = [
      { amount: "1500250000", token: GOFURS },
      { amount: 500_000_000n, token: SOL },
    ];
    assert.equal(worthOf(holdings, pricesOf(2.5, 0.25)), 3_750.75);
  });

  test("prices each token by its own mint", () => {
    const prices = pricesOf(4, 0.5);
    assert.equal(worthOf([{ amount: "2000000", token: GOFURS }], prices), 8);
    assert.equal(worthOf([{ amount: "2000000000", token: SOL }], prices), 1);
  });

  test("gives no value when a held token has no price, and makes no guess", () => {
    const holdings = [
      { amount: "1500250000", token: GOFURS },
      { amount: "1", token: UNPRICED },
    ];
    assert.equal(worthOf(holdings, pricesOf(2.5, 0.25)), null);
    assert.equal(worthOf(holdings, {}), null);
  });

  test("needs no price for a token of which nothing is held", () => {
    const holdings = [
      { amount: "0", token: UNPRICED },
      { amount: 0n, token: UNPRICED },
      { amount: "4000000", token: GOFURS },
    ];
    assert.equal(worthOf(holdings, pricesOf(0.5, 100)), 2);
  });

  test("values nothing held at nothing, with or without prices", () => {
    assert.equal(worthOf([], pricesOf(2.5, 0.25)), 0);
    assert.equal(worthOf([{ amount: "0", token: GOFURS }], {}), 0);
  });
});

describe("worthText", () => {
  test("writes the value as an estimate", () => {
    const holdings = [
      { amount: "1500250000", token: GOFURS },
      { amount: "500000000", token: SOL },
    ];
    assert.equal(worthText(holdings, pricesOf(2.5, 0.25)), "≈ $3,750.75");
  });

  test("rounds a sum of everyday prices to the cent", () => {
    /*- 1,500.25 at $0.002 is $3.0005, and half a SOL at $182.40 is
        $91.20: $94.2005 together. */
    const holdings = [
      { amount: "1500250000", token: GOFURS },
      { amount: "500000000", token: SOL },
    ];
    assert.equal(worthText(holdings, pricesOf(0.002, 182.4)), "≈ $94.20");
  });

  test("writes a value under a cent as less than a cent", () => {
    const dust = [{ amount: "1", token: GOFURS }];
    assert.equal(worthText(dust, pricesOf(0.002, 182.4)), "≈ <$0.01");
  });

  test("writes missing, and no figure, when a held token has no price", () => {
    const holdings = [
      { amount: "1500250000", token: GOFURS },
      { amount: "500000000", token: SOL },
    ];
    const gofursOnly: Prices = {
      [GOFURS.mint]: { usd: 2.5, at: READ_AT, source: "First Source" },
    };
    assert.equal(worthText(holdings, gofursOnly), "---");
    assert.equal(worthText(holdings, {}), "---");
  });
});

describe("pricedTokens", () => {
  test("lists the staked token first, then each other reward token", () => {
    assert.deepEqual(pricedTokens(poolOf([sol(), cents()])), [
      gofurs(),
      sol(),
      cents(),
    ]);
  });

  test("lists a token once, however many of the pool's reward vaults pay it", () => {
    assert.deepEqual(pricedTokens(poolOf([gofurs(), sol(), gofurs(), sol()])), [
      gofurs(),
      sol(),
    ]);
    assert.deepEqual(pricedTokens(poolOf([])), [gofurs()]);
  });
});

describe("samePrices", () => {
  test("two reads that give every token one price are the same, whenever each was read", () => {
    const later: Prices = {
      [GOFURS.mint]: { usd: 2.5, at: READ_AT + 600_000, source: "Another" },
      [SOL.mint]: { usd: 100, at: READ_AT + 600_000, source: "Another" },
    };
    assert.equal(samePrices(pricesOf(2.5, 100), later), true);
    assert.equal(samePrices({}, {}), true);
  });

  test("a price that moved makes them differ", () => {
    assert.equal(samePrices(pricesOf(2.5, 100), pricesOf(2.5, 101)), false);
  });

  test("a price that only one read has makes them differ, whichever read it is", () => {
    const gofursOnly: Prices = {
      [GOFURS.mint]: { usd: 2.5, at: READ_AT, source: "First Source" },
    };
    assert.equal(samePrices(pricesOf(2.5, 100), gofursOnly), false);
    assert.equal(samePrices(gofursOnly, pricesOf(2.5, 100)), false);
    assert.equal(samePrices({}, gofursOnly), false);
  });
});

describe("pricesText", () => {
  test("names each token's price and where it is from, then when the prices are from", () => {
    const text = pricesText([GOFURS, SOL], pricesOf(0.00001234, 182.4));
    const lead =
      "1 GOFURS ≈ $0.00001234 (First Source)\u00a0· 1 SOL ≈ $182.40 (Second Source)" +
      "\u00a0· prices from 2026-12-25 15:42 UTC\u00a0· ";
    assert.ok(text.startsWith(lead), text);
    assert.match(
      text.slice(lead.length),
      /^\d{4}-\d{2}-\d{2} \d{2}:\d{2} \S+$/,
    );
  });

  test("gives the time of the oldest price, so no price looks fresher than it is", () => {
    const earlier = Date.UTC(2026, 11, 24, 8, 5);
    const prices: Prices = {
      [GOFURS.mint]: { usd: 0.5, at: READ_AT, source: "First Source" },
      [SOL.mint]: { usd: 182.4, at: earlier, source: "Second Source" },
    };
    for (const tokens of [
      [GOFURS, SOL],
      [SOL, GOFURS],
    ]) {
      assert.match(
        pricesText(tokens, prices),
        /\u00a0· prices from 2026-12-24 08:05 UTC\u00a0· /,
      );
    }
  });

  test("says which token has no price, and still gives the others", () => {
    const solOnly: Prices = {
      [SOL.mint]: { usd: 182.4, at: READ_AT, source: "Second Source" },
    };
    const text = pricesText([GOFURS, SOL], solOnly);
    const lead =
      "no price for GOFURS\u00a0· 1 SOL ≈ $182.40 (Second Source)" +
      "\u00a0· prices from 2026-12-25 15:42 UTC\u00a0· ";
    assert.ok(text.startsWith(lead), text);
  });

  test("says that no value is shown when no price has been read yet", () => {
    const sentence =
      "No price has been read yet, so no value in US dollars is shown. Staking works the same without it.";
    assert.equal(pricesText([GOFURS, SOL], {}), sentence);
    assert.equal(pricesText([], pricesOf(2.5, 0.25)), sentence);
  });
});
