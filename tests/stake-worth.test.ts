/**
 * Tests for what the two charts of stakes say in US dollars
 * (`app/staking/ui/stake-worth.ts`).
 *
 * The rule: every value is an amount times today's price, for a stake
 * of the past, for an open one, and for the days still to come. The
 * app never shows a value at the price of another day, so the words
 * beside the values say which prices they use. A value whose price is
 * not known is written as `---`, and never guessed.
 *
 * In these tests a GOFURS is worth 2 dollars, and a SOL 100.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  WORTH_CAPTION,
  WORTH_LEAD,
  WORTH_NOTE,
  drawnRewards,
  earnedWorth,
  pricesUsed,
  worthLines,
} from "../app/staking/ui/stake-worth.ts";
import { rewardPlaces } from "../app/staking/ui/timeline-rewards.ts";
import {
  PRICED_AT,
  PRICE_SOURCE,
  assertBothZones,
  cents,
  gofurs,
  poolOf,
  pricesToday,
  sol,
} from "./helpers/timeline-stakes.ts";

/** The pool: it pays the staked token, and SOL. */
const POOL = poolOf([gofurs(), sol()]);

describe("the words beside the values", () => {
  test("each of them says that the prices are today's, and that the values are in US dollars", () => {
    for (const words of [WORTH_LEAD, WORTH_NOTE, WORTH_CAPTION]) {
      assert.match(words, /today's prices/i);
      assert.match(words, /\$usd\b|US dollars/);
    }
  });

  test("a chart's note names the past, the present and the future", () => {
    assert.match(WORTH_NOTE, /past, present and future/);
  });
});

describe("drawnRewards", () => {
  test("a pool that pays both tokens has a part for each, the staked token's first", () => {
    assert.deepEqual(drawnRewards(POOL, rewardPlaces(POOL), 7n, 9n), [
      { amount: 7n, token: gofurs() },
      { amount: 9n, token: sol() },
    ]);
  });

  test("a pool that pays one of them has that one's part alone, and one that pays none has no part", () => {
    const same = poolOf([gofurs()]);
    assert.deepEqual(drawnRewards(same, rewardPlaces(same), 7n, 0n), [
      { amount: 7n, token: gofurs() },
    ]);
    const other = poolOf([sol()]);
    assert.deepEqual(drawnRewards(other, rewardPlaces(other), 0n, 9n), [
      { amount: 9n, token: sol() },
    ]);
    const none = poolOf([]);
    assert.deepEqual(drawnRewards(none, rewardPlaces(none), 0n, 0n), []);
  });

  test("earnings that are not known in a token the pool pays are not known at all", () => {
    const places = rewardPlaces(POOL);
    assert.equal(drawnRewards(POOL, places, null, null), null);
    assert.equal(drawnRewards(POOL, places, 7n, null), null);
    assert.equal(drawnRewards(POOL, places, null, 9n), null);
    const none = poolOf([]);
    assert.deepEqual(drawnRewards(none, rewardPlaces(none), null, null), []);
  });
});

describe("earnedWorth", () => {
  test("the earnings are worth the sum of their parts at today's prices", () => {
    const earned = [
      { amount: 250_000n, token: gofurs() },
      { amount: 10_000_000n, token: sol() },
    ];
    assert.equal(earnedWorth({ earned }, pricesToday()), "≈ $1.50");
  });

  test("earnings that are not known have no value, and are not worth nothing", () => {
    assert.equal(earnedWorth({ earned: null }, pricesToday()), "---");
    const nothing = [{ amount: 0n, token: gofurs() }];
    assert.equal(earnedWorth({ earned: nothing }, pricesToday()), "≈ $0.00");
  });
});

describe("worthLines", () => {
  /** Two tokens staked. */
  const staked = { amount: 2_000_000n, token: gofurs() };

  test("the lines say which prices they use, what is staked is worth, and what was earned is worth in all", () => {
    /*- A quarter of a GOFURS is half a dollar, and a hundredth of a SOL
        is one dollar. */
    const earned = [
      { amount: 250_000n, token: gofurs() },
      { amount: 10_000_000n, token: sol() },
    ];
    assert.deepEqual(
      worthLines({ staked, earned, verb: "Earned" }, pricesToday()),
      ["At today's prices, in $usd:", "Staked ≈ $4.00", "Earned ≈ $1.50"],
    );
  });

  test("the earnings are called what the chart calls them", () => {
    const earned = [{ amount: 0n, token: gofurs() }];
    const lines = worthLines(
      { staked, earned, verb: "To Claim Now" },
      pricesToday(),
    );
    assert.equal(lines[2], "To Claim Now ≈ $0.00");
  });

  test("a pool that pays no reward has no line of earnings", () => {
    assert.deepEqual(
      worthLines({ staked, earned: [], verb: "Earned" }, pricesToday()),
      ["At today's prices, in $usd:", "Staked ≈ $4.00"],
    );
  });

  test("earnings that are not known have a line, with a missing value", () => {
    assert.deepEqual(
      worthLines({ staked, earned: null, verb: "Earned" }, pricesToday()),
      ["At today's prices, in $usd:", "Staked ≈ $4.00", "Earned ---"],
    );
  });

  test("a sum that lacks a price is missing, and is not made of the parts that have one", () => {
    const earned = [
      { amount: 250_000n, token: gofurs() },
      { amount: 5n, token: cents() },
    ];
    assert.deepEqual(
      worthLines({ staked, earned, verb: "Earned" }, pricesToday()),
      ["At today's prices, in $usd:", "Staked ≈ $4.00", "Earned ---"],
    );
  });
});

describe("pricesUsed", () => {
  test("the sentence says that the stake's dates play no part, then each price and when they are from", () => {
    const lead =
      "Values in US dollars use today's prices, whatever the stake's " +
      `dates: 1 GOFURS ≈ $2.00 (${PRICE_SOURCE})\u00a0· 1 SOL ≈ $100.00 ` +
      `(${PRICE_SOURCE})\u00a0· prices from `;
    const said = pricesUsed(POOL, pricesToday());
    assert.ok(said.startsWith(lead), said);
    assert.ok(said.endsWith("."), said);
    assert.equal(PRICED_AT, Date.UTC(2026, 11, 25, 11));
    assertBothZones(said.slice(lead.length, -1), "2026-12-25 11:00 UTC");
  });

  test("a token the pool pays that has no price is named", () => {
    const said = pricesUsed(poolOf([gofurs(), cents()]), pricesToday());
    assert.match(said, /whatever the stake's dates: 1 GOFURS ≈ \$2\.00/);
    assert.match(said, /· no price for CENT\u00a0·/);
  });

  test("with no price at all, the sentence says that no value is shown", () => {
    const said =
      "No price has been read yet, so no value in US dollars is shown. " +
      "Staking works the same without it.";
    assert.equal(pricesUsed(POOL, {}), said);
    /*- A price of a token the pool does not have is no price here. */
    const { [sol().mint]: solPrice } = pricesToday();
    assert.ok(solPrice !== undefined);
    assert.equal(
      pricesUsed(poolOf([gofurs()]), { [sol().mint]: solPrice }),
      said,
    );
  });
});
