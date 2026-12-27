/**
 * Tests for the rewards the two stake timelines draw
 * (`app/staking/ui/timeline-rewards.ts`): which of the pool's reward
 * vaults is drawn where, and how an amount is written.
 *
 * An amount of the staked token is written to two decimal places, and
 * one of the other reward token to six. The digits past them are
 * dropped, never rounded up. An amount too small for those places is
 * written to its first two digits instead, so that an amount that is
 * not nothing is never written as nothing.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  amountWords,
  rewardPlaces,
} from "../app/staking/ui/timeline-rewards.ts";
import { tokenMarks } from "../app/staking/ui/marks.ts";
import type { PoolView, TokenView } from "../lib/staking/view-types.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import {
  STAKED_TEXT,
  TIED,
  gofurs,
  poolOf,
  sol,
  wordsOf,
} from "./helpers/timeline-stakes.ts";

/**
 * Makes a third reward token, with a mint of its own.
 *
 * @param decimals - How many decimal places its smallest unit is.
 * @returns The token.
 */
function other(decimals: number): TokenView {
  return {
    mint: dummyAddress(4),
    symbol: "TKN",
    name: "Made-up token",
    decimals,
  };
}

/**
 * Makes a pool whose staked token has other decimal places than
 * GOFURS has.
 *
 * @param decimals - How many decimal places its smallest unit is.
 * @returns The pool. It pays no reward.
 */
function poolStaking(decimals: number): PoolView {
  return { ...poolOf([]), token: { ...gofurs(), decimals } };
}

/**
 * Writes an amount of the staked token as the tests expect it: the
 * token's mark, a space that does not break, and the number.
 *
 * @param number - The number.
 * @returns Such as `$gofurs 1.5`, with that space.
 */
function staked(number: string): string {
  return `${STAKED_TEXT}${TIED}${number}`;
}

/**
 * Writes an amount of another token as the tests expect it: the
 * number, a space that does not break, and the token's ticker.
 *
 * @param number - The number.
 * @param symbol - The ticker.
 * @returns Such as `1.5 SOL`, with that space.
 */
function of(number: string, symbol: string): string {
  return `${number}${TIED}${symbol}`;
}

describe("rewardPlaces", () => {
  test("the vault that pays the staked token is drawn on the bars, and the other on an axis of its own", () => {
    assert.deepEqual(rewardPlaces(poolOf([gofurs(), sol()])), {
      same: 0,
      other: 1,
      otherToken: sol(),
    });
  });

  test("the vaults are found wherever they stand in the pool's order", () => {
    assert.deepEqual(rewardPlaces(poolOf([sol(), gofurs()])), {
      same: 1,
      other: 0,
      otherToken: sol(),
    });
  });

  test("of several other reward tokens, the first alone is drawn", () => {
    assert.deepEqual(rewardPlaces(poolOf([gofurs(), sol(), other(6)])), {
      same: 0,
      other: 1,
      otherToken: sol(),
    });
    assert.deepEqual(rewardPlaces(poolOf([other(6), sol()])), {
      same: null,
      other: 0,
      otherToken: other(6),
    });
  });

  test("a pool that pays only the staked token has no other token to draw", () => {
    assert.deepEqual(rewardPlaces(poolOf([gofurs()])), {
      same: 0,
      other: null,
      otherToken: null,
    });
  });

  test("a pool that pays only another token has nothing to draw on the bars", () => {
    assert.deepEqual(rewardPlaces(poolOf([sol()])), {
      same: null,
      other: 0,
      otherToken: sol(),
    });
  });

  test("a pool with no reward vault draws no reward", () => {
    assert.deepEqual(rewardPlaces(poolOf([])), {
      same: null,
      other: null,
      otherToken: null,
    });
  });

  test("a reward token is the staked token by its mint, not by its ticker", () => {
    const namesake: TokenView = { ...other(6), symbol: "GOFURS" };
    const renamed: TokenView = { ...gofurs(), symbol: "OLD" };
    assert.deepEqual(rewardPlaces(poolOf([namesake, renamed])), {
      same: 1,
      other: 0,
      otherToken: namesake,
    });
  });
});

describe("amountWords, of the staked token", () => {
  const words = wordsOf(poolOf([gofurs(), sol()]));

  test("an amount is written after the token's mark, to two decimal places at most", () => {
    assert.equal(words.staked(2_000_000n), staked("2"));
    assert.equal(words.staked(2_500_000n), staked("2.5"));
    assert.equal(words.staked(3_250_000n), staked("3.25"));
  });

  test("the digits past the second place are dropped, never rounded up", () => {
    assert.equal(words.staked(1_234_567_891n), staked("1,234.56"));
    assert.equal(words.staked(1_999_999n), staked("1.99"));
    assert.equal(words.staked(19_999n), staked("0.01"));
  });

  test("a large amount has its thousands grouped", () => {
    assert.equal(words.staked(4_618_000_000n), staked("4,618"));
    assert.equal(words.staked(1_234_567_891_234n), staked("1,234,567.89"));
  });

  test("nothing is written as 0", () => {
    assert.equal(words.staked(0n), staked("0"));
  });

  test("an amount too small for two places is written to its first two digits", () => {
    assert.equal(words.staked(4_123n), staked("0.0041"));
    assert.equal(words.staked(123n), staked("0.00012"));
    assert.equal(words.staked(42n), staked("0.000042"));
  });

  test("the digits past a small amount's first two are dropped, never rounded up", () => {
    assert.equal(words.staked(4_199n), staked("0.0041"));
    assert.equal(words.staked(9_999n), staked("0.0099"));
  });

  test("a small amount has no zero written after its last digit", () => {
    assert.equal(words.staked(9_000n), staked("0.009"));
    assert.equal(words.staked(100n), staked("0.0001"));
  });

  test("the smallest amount of the token is written in full", () => {
    assert.equal(words.staked(1n), staked("0.000001"));
  });

  test("the smallest amount that two places hold is written to two places", () => {
    assert.equal(words.staked(10_000n), staked("0.01"));
  });

  test("a staked token of nine decimal places has a small amount written the same way", () => {
    const fine = wordsOf(poolStaking(9));
    assert.equal(fine.staked(420n), staked("0.00000042"));
    assert.equal(fine.staked(4_123_000n), staked("0.0041"));
    assert.equal(fine.staked(1_500_000_000n), staked("1.5"));
  });

  test("a staked token of fewer than two decimal places is written to those it has", () => {
    assert.equal(wordsOf(poolStaking(1)).staked(25n), staked("2.5"));
    assert.equal(wordsOf(poolStaking(0)).staked(25n), staked("25"));
    assert.equal(wordsOf(poolStaking(0)).staked(0n), staked("0"));
  });
});

describe("amountWords, of the other reward token", () => {
  const words = wordsOf(poolOf([gofurs(), sol()]));

  test("an amount is written before the token's ticker, to six decimal places at most", () => {
    assert.equal(words.other(27_400_000n), of("0.0274", "SOL"));
    assert.equal(words.other(1_500_000_000n), of("1.5", "SOL"));
    assert.equal(words.other(1_234_567_891n), of("1.234567", "SOL"));
    assert.equal(words.other(1_999_999_999n), of("1.999999", "SOL"));
  });

  test("nothing is written as 0, and a large amount has its thousands grouped", () => {
    assert.equal(words.other(0n), of("0", "SOL"));
    assert.equal(words.other(2_000_000_000_000n), of("2,000", "SOL"));
  });

  test("an amount too small for six places is written to its first two digits", () => {
    assert.equal(words.other(420n), of("0.00000042", "SOL"));
    assert.equal(words.other(999n), of("0.00000099", "SOL"));
    assert.equal(words.other(12n), of("0.000000012", "SOL"));
    assert.equal(words.other(1n), of("0.000000001", "SOL"));
  });

  test("an amount that six places hold is written to six places", () => {
    assert.equal(words.other(1_000n), of("0.000001", "SOL"));
    assert.equal(words.other(4_123n), of("0.000004", "SOL"));
  });

  test("a token of few decimal places is written to those it has", () => {
    assert.equal(wordsOf(poolOf([other(0)])).other(5n), of("5", "TKN"));
    assert.equal(wordsOf(poolOf([other(1)])).other(5n), of("0.5", "TKN"));
    assert.equal(wordsOf(poolOf([other(2)])).other(7n), of("0.07", "TKN"));
  });

  test("a pool with no other reward token writes nothing", () => {
    assert.equal(wordsOf(poolOf([gofurs()])).other(5n), "");
    assert.equal(wordsOf(poolOf([])).other(0n), "");
  });
});

describe("amountWords, of an amount's number alone", () => {
  const words = wordsOf(poolOf([gofurs(), sol()]));

  test("it has the digits that the amount has with its token", () => {
    for (const amount of [0n, 42n, 4_123n, 1_999_999n, 1_234_567_891n]) {
      const { stakedNumber, staked: whole } = words;
      assert.equal(whole(amount), staked(stakedNumber(amount)));
    }
    for (const amount of [0n, 420n, 1_000n, 27_400_000n, 1_234_567_891n]) {
      const { otherNumber, other: whole } = words;
      assert.equal(whole(amount), of(otherNumber(amount), "SOL"));
    }
    assert.equal(words.stakedNumber(1_234_567_891n), "1,234.56");
    assert.equal(words.otherNumber(420n), "0.00000042");
  });

  test("a pool with no other reward token writes nothing", () => {
    assert.equal(wordsOf(poolOf([gofurs()])).otherNumber(5n), "");
  });
});

describe("amountWords, of the pool it is given", () => {
  test("the other token is the one the places name, not one the pool is searched for", () => {
    const pool = poolOf([gofurs(), sol()]);
    const marks = tokenMarks(STAKED_TEXT);
    marks.setPool(pool);
    const words = amountWords(marks, pool, {
      same: 0,
      other: 1,
      otherToken: other(2),
    });
    assert.equal(words.other(150n), of("1.5", "TKN"));
    assert.equal(words.staked(1_500_000n), staked("1.5"));
  });
});
