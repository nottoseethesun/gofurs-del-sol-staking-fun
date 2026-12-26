/**
 * Tests for token amounts as text, and for the digits of an amount a
 * person typed (`lib/format-amount.ts`). An amount is a whole number
 * of the token's smallest unit. Shown, it has a decimal point:
 * 1,500,000 of a token with six decimals is `1.5`.
 *
 * Each expected text is worked out by hand from the amount's digits.
 * No digit may be lost to rounding, so the cases go up to the largest
 * amount the network holds: 2^64 - 1.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  formatAmount,
  formatShare,
  typedDigits,
} from "../lib/format-amount.ts";

/** The largest amount the network holds in one number: 2^64 - 1. */
const LARGEST = 18_446_744_073_709_551_615n;

describe("formatAmount", () => {
  test("puts the decimal point where the token's decimals say", () => {
    assert.equal(formatAmount(1_500_000n, 6), "1.5");
    assert.equal(formatAmount(1_234_500_000n, 6), "1,234.5");
    assert.equal(formatAmount(123_456n, 5), "1.23456");
    assert.equal(formatAmount(1_500_000_000n, 9), "1.5");
  });

  test("groups the whole part's digits in threes", () => {
    assert.equal(formatAmount(999n, 0), "999");
    assert.equal(formatAmount(1_000n, 0), "1,000");
    assert.equal(formatAmount(12_345n, 0), "12,345");
    assert.equal(formatAmount(123_456n, 0), "123,456");
    assert.equal(formatAmount(1_000_000n, 0), "1,000,000");
    assert.equal(formatAmount(12_345_678n, 0), "12,345,678");
  });

  test("never groups the digits after the point", () => {
    assert.equal(formatAmount(1_234_567_123_456n, 6), "1,234,567.123456");
    assert.equal(formatAmount(1_123_456_789n, 9), "1.123456789");
  });

  test("shows every digit when no places are given", () => {
    assert.equal(formatAmount(1n, 6), "0.000001");
    assert.equal(formatAmount(1n, 9), "0.000000001");
    assert.equal(formatAmount(1_999_999n, 6), "1.999999");
  });

  test("drops trailing zeros, and the point with them", () => {
    assert.equal(formatAmount(5_000_000n, 6), "5");
    assert.equal(formatAmount(5_100_000n, 6), "5.1");
    assert.equal(formatAmount(100n, 2), "1");
    assert.equal(formatAmount(1_000_000_000_000n, 6), "1,000,000");
  });

  test("writes zero as 0, whatever the decimals", () => {
    assert.equal(formatAmount(0n, 0), "0");
    assert.equal(formatAmount(0n, 6), "0");
    assert.equal(formatAmount(0n, 6, 2), "0");
  });

  test("drops the digits past the places asked for, and never rounds up", () => {
    assert.equal(formatAmount(1_999_999n, 6, 2), "1.99");
    assert.equal(formatAmount(1_999_999n, 6, 0), "1");
    assert.equal(formatAmount(999_999n, 6, 2), "0.99");
    assert.equal(formatAmount(1_234_567_890n, 6, 3), "1,234.567");
  });

  test("shows no more places than the amount needs", () => {
    assert.equal(formatAmount(1_500_000n, 6, 4), "1.5");
    assert.equal(formatAmount(1_010_999n, 6, 3), "1.01");
    assert.equal(formatAmount(1_000_999n, 6, 3), "1");
    assert.equal(formatAmount(999n, 6, 2), "0");
  });

  test("shows every digit when more places are asked for than there are", () => {
    assert.equal(formatAmount(1_500_000n, 6, 9), "1.5");
    assert.equal(formatAmount(1_234_567n, 6, 9), "1.234567");
  });

  test("writes the largest amount the network holds, to its last digit", () => {
    assert.equal(formatAmount(LARGEST, 0), "18,446,744,073,709,551,615");
    assert.equal(formatAmount(LARGEST, 6), "18,446,744,073,709.551615");
    assert.equal(formatAmount(LARGEST, 9), "18,446,744,073.709551615");
    assert.equal(formatAmount(LARGEST, 6, 2), "18,446,744,073,709.55");
  });

  test("writes an amount below zero with its sign first", () => {
    assert.equal(formatAmount(-1_500_000n, 6), "-1.5");
    assert.equal(formatAmount(-1_234_500_000n, 6), "-1,234.5");
    assert.equal(formatAmount(-1n, 6), "-0.000001");
  });
});

describe("typedDigits", () => {
  test("splits a typed amount at its point", () => {
    assert.deepEqual(typedDigits("1.5"), { whole: "1", fraction: "5" });
    assert.deepEqual(typedDigits("1500.25"), { whole: "1500", fraction: "25" });
    assert.deepEqual(typedDigits("5"), { whole: "5", fraction: "" });
  });

  test("takes an amount that begins or ends with its point", () => {
    assert.deepEqual(typedDigits(".5"), { whole: "", fraction: "5" });
    assert.deepEqual(typedDigits("1."), { whole: "1", fraction: "" });
  });

  test("keeps the digits as written, zeros included", () => {
    assert.deepEqual(typedDigits("007.250"), { whole: "007", fraction: "250" });
    assert.deepEqual(typedDigits("0"), { whole: "0", fraction: "" });
  });

  test("refuses text with no digit in it", () => {
    assert.equal(typedDigits(""), null);
    assert.equal(typedDigits("."), null);
  });

  test("refuses a comma, and does not guess what it means", () => {
    assert.equal(typedDigits("1,234.5"), null);
    assert.equal(typedDigits("1,5"), null);
    assert.equal(typedDigits(","), null);
  });

  test("refuses a sign, an exponent and a second point", () => {
    for (const typed of ["-1", "+1", "1e5", "1E5", "1.2.3", "1..2"]) {
      assert.equal(typedDigits(typed), null, typed);
    }
  });

  test("refuses a space, a line break, and any other writing of a number", () => {
    const spaced = [" 1", "1 ", "1 000", "1\n"];
    const written = ["1_000", "0x10", "١٢", "１２", "Infinity", "NaN", "abc"];
    for (const typed of [...spaced, ...written]) {
      assert.equal(typedDigits(typed), null, JSON.stringify(typed));
    }
  });
});

describe("formatShare", () => {
  test("writes a share as a percentage", () => {
    assert.equal(formatShare(0.25), "25%");
    assert.equal(formatShare(0.5), "50%");
    assert.equal(formatShare(1), "100%");
  });

  test("writes one decimal place from ten percent up, when there is one", () => {
    assert.equal(formatShare(0.125), "12.5%");
    assert.equal(formatShare(0.3333), "33.3%");
    assert.equal(formatShare(0.6667), "66.7%");
    assert.equal(formatShare(0.1), "10%");
  });

  test("writes two decimal places below ten percent, when there are any", () => {
    assert.equal(formatShare(0.0042), "0.42%");
    assert.equal(formatShare(0.0123456), "1.23%");
    assert.equal(formatShare(0.05), "5%");
    assert.equal(formatShare(0.0001), "0.01%");
  });

  test("writes a share under a hundredth of a percent to two digits that count", () => {
    assert.equal(formatShare(0.000031), "0.0031%");
    assert.equal(formatShare(0.00000123), "0.00012%");
    assert.equal(formatShare(0.000000015), "0.0000015%");
  });

  test("writes the smallest shares in full too, never with an exponent", () => {
    assert.equal(formatShare(0.000000002), "0.0000002%");
    assert.equal(formatShare(0.000000000001), "0.0000000001%");
  });

  test("writes no share, or none that can be told, as 0%", () => {
    for (const share of [0, -0.1, Number.NaN, Infinity, -Infinity]) {
      assert.equal(formatShare(share), "0%", String(share));
    }
  });
});
