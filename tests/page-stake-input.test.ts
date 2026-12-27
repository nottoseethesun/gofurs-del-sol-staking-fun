/**
 * Tests of what a person types into the stake form
 * (`app/staking/ui/stake-input.ts`): an amount of the token, and a
 * lock-up in days, and what the server is asked about the two.
 *
 * An amount is read digit for digit, so it reaches the network exact.
 * Anything the page cannot be sure of is refused with a sentence that
 * says what to change: a comma, a sign, an exponent, more decimal
 * places than the token has, zero, and more than the wallet holds. A
 * lock-up is a whole number of days inside the pool's range.
 *
 * Each expected amount is worked out by hand from the digits typed.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  amountAsTyped,
  daysRange,
  presetDays,
  presetLabel,
  previewAsked,
  readAmount,
  readDays,
  type DaysRange,
  type Read,
} from "../app/staking/ui/stake-input.ts";

/** The staked token of the tests: six decimal places. */
const GOFURS = { symbol: "GOFURS", decimals: 6 };

/** A token that has no decimal places. */
const WHOLE = { symbol: "WHOLE", decimals: 0 };

/** A token with nine decimal places, as SOL has. */
const NINE = { symbol: "NINE", decimals: 9 };

/** The largest amount the network holds in one number: 2^64 - 1. */
const LARGEST = 18_446_744_073_709_551_615n;

/** How many seconds a day has. */
const DAY = 86_400;

/** The lock-ups the pool of the tests takes: 30 to 1,095 days. */
const RANGE: DaysRange = { min: 30, max: 1_095 };

/** What the form says of anything that is not digits and one point. */
const DIGITS_PLEASE =
  "Write the amount in digits, with a point for decimals: 1500.25, and not 1,500.25.";

/** What the form says of a lock-up that is not a whole number. */
const WHOLE_DAYS_PLEASE = "Write the lock-up as a whole number of days.";

/**
 * Takes the value out of a read that must have succeeded.
 *
 * @param read - The read.
 * @returns Its value.
 */
function valueOf<T>(read: Read<T>): T {
  assert.ok(read.ok, read.ok ? "" : `refused: ${read.problem}`);
  return read.value;
}

/**
 * Takes the sentence out of a read that must have been refused.
 *
 * @param read - The read.
 * @returns What the person is told to change.
 */
function problemOf<T>(read: Read<T>): string {
  assert.ok(!read.ok, "the value was taken, and should have been refused");
  return read.problem;
}

describe("readAmount", () => {
  test("reads an amount into the token's smallest unit, digit for digit", () => {
    assert.equal(valueOf(readAmount("1500.25", GOFURS, null)), 1_500_250_000n);
    assert.equal(valueOf(readAmount("1", GOFURS, null)), 1_000_000n);
    assert.equal(valueOf(readAmount("0.000001", GOFURS, null)), 1n);
    assert.equal(valueOf(readAmount("12.345678", GOFURS, null)), 12_345_678n);
    assert.equal(valueOf(readAmount("0.5", NINE, null)), 500_000_000n);
  });

  test("takes a point with no digit before it, or none after it", () => {
    assert.equal(valueOf(readAmount(".5", GOFURS, null)), 500_000n);
    assert.equal(valueOf(readAmount("5.", GOFURS, null)), 5_000_000n);
  });

  test("ignores the spaces around what was typed, and zeros in front", () => {
    assert.equal(valueOf(readAmount("  42 ", GOFURS, null)), 42_000_000n);
    assert.equal(valueOf(readAmount("\t7.5\n", GOFURS, null)), 7_500_000n);
    assert.equal(valueOf(readAmount("007", GOFURS, null)), 7_000_000n);
  });

  test("loses no digit of an amount too long for a floating-point number", () => {
    /*- 2^53 + 1 is the first whole number a double cannot hold. */
    assert.equal(
      valueOf(readAmount("9007199254740993", WHOLE, null)),
      9_007_199_254_740_993n,
    );
    assert.equal(
      valueOf(readAmount("9007199.254740993", NINE, null)),
      9_007_199_254_740_993n,
    );
    assert.equal(
      valueOf(readAmount("1234567890123.456789", GOFURS, null)),
      1_234_567_890_123_456_789n,
    );
  });

  test("asks for an amount when nothing was typed", () => {
    for (const nothing of ["", "   ", "\t"]) {
      assert.equal(
        problemOf(readAmount(nothing, GOFURS, 5n)),
        "Enter the amount to stake.",
      );
    }
  });

  test("refuses a comma, and does not guess what it means", () => {
    for (const typed of ["1,500.25", "1,5", "1500,25", ","]) {
      assert.equal(problemOf(readAmount(typed, GOFURS, null)), DIGITS_PLEASE);
    }
  });

  test("refuses a sign", () => {
    for (const typed of ["-5", "+5", "−5", "5-"]) {
      assert.equal(problemOf(readAmount(typed, GOFURS, null)), DIGITS_PLEASE);
    }
  });

  test("refuses an exponent and every other way to write a number", () => {
    for (const typed of ["1e3", "1E3", "1e-3", "0x10", "1_000", "Infinity"]) {
      assert.equal(problemOf(readAmount(typed, GOFURS, null)), DIGITS_PLEASE);
    }
  });

  test("refuses anything else that is not digits and one point", () => {
    const others = ["1.2.3", ".", "five", "1 000", "5 GOFURS", "$5", "٥", "５"];
    for (const typed of others) {
      assert.equal(problemOf(readAmount(typed, GOFURS, null)), DIGITS_PLEASE);
    }
  });

  test("refuses more decimal places than the token has, and says how many it has", () => {
    assert.equal(
      problemOf(readAmount("1.1234567", GOFURS, null)),
      "GOFURS has at most 6 decimal places.",
    );
    assert.equal(
      problemOf(readAmount("0.0000001", GOFURS, null)),
      "GOFURS has at most 6 decimal places.",
    );
    assert.equal(
      problemOf(readAmount("5.5", WHOLE, null)),
      "WHOLE has at most 0 decimal places.",
    );
    assert.equal(valueOf(readAmount("1.123456", GOFURS, null)), 1_123_456n);
    assert.equal(valueOf(readAmount("5", WHOLE, null)), 5n);
  });

  test("refuses zero, however it is written", () => {
    for (const typed of ["0", "0.0", "0.000000", ".0", "0.", "000"]) {
      assert.equal(
        problemOf(readAmount(typed, GOFURS, null)),
        "The amount must be more than zero.",
      );
    }
  });

  test("says zero is too little even to a wallet that holds nothing", () => {
    assert.equal(
      problemOf(readAmount("0", GOFURS, 0n)),
      "The amount must be more than zero.",
    );
  });

  test("takes the largest amount the network holds, and refuses one more", () => {
    assert.equal(
      valueOf(readAmount("18446744073709551615", WHOLE, null)),
      LARGEST,
    );
    assert.equal(
      valueOf(readAmount("18446744073709.551615", GOFURS, null)),
      LARGEST,
    );
    for (const typed of ["18446744073709.551616", "99999999999999999999"]) {
      assert.equal(
        problemOf(readAmount(typed, GOFURS, null)),
        "That is more than the network holds in one amount.",
      );
    }
    assert.equal(
      problemOf(readAmount("18446744073709551616", WHOLE, null)),
      "That is more than the network holds in one amount.",
    );
  });

  test("takes all the wallet holds, and refuses the smallest unit more", () => {
    const balance = 1_500_250_000n;
    assert.equal(valueOf(readAmount("1500.25", GOFURS, balance)), balance);
    assert.equal(valueOf(readAmount("1500", GOFURS, balance)), 1_500_000_000n);
    assert.equal(
      problemOf(readAmount("1500.250001", GOFURS, balance)),
      "This wallet holds 1,500.25 GOFURS, which is less than that.",
    );
  });

  test("tells a wallet that holds nothing that it holds 0", () => {
    assert.equal(
      problemOf(readAmount("0.000001", GOFURS, 0n)),
      "This wallet holds 0 GOFURS, which is less than that.",
    );
  });

  test("writes what the wallet holds with every digit, none rounded away", () => {
    assert.equal(
      problemOf(readAmount("2", GOFURS, 1_999_999n)),
      "This wallet holds 1.999999 GOFURS, which is less than that.",
    );
  });

  test("checks no balance while no wallet is connected", () => {
    assert.equal(
      valueOf(readAmount("1000000000", GOFURS, null)),
      1_000_000_000_000_000n,
    );
  });
});

describe("readDays", () => {
  test("reads a whole number of days inside the pool's range", () => {
    assert.equal(valueOf(readDays("90", RANGE)), 90);
    assert.equal(valueOf(readDays(" 365 ", RANGE)), 365);
    assert.equal(valueOf(readDays("0090", RANGE)), 90);
  });

  test("takes the pool's shortest and longest lock-ups themselves", () => {
    assert.equal(valueOf(readDays("30", RANGE)), 30);
    assert.equal(valueOf(readDays("1095", RANGE)), 1_095);
  });

  test("asks for a lock-up when nothing was typed", () => {
    for (const nothing of ["", "  "]) {
      assert.equal(
        problemOf(readDays(nothing, RANGE)),
        "Enter the lock-up in days.",
      );
    }
  });

  test("refuses a day below the range, and names the shortest lock-up", () => {
    for (const typed of ["29", "1", "0"]) {
      assert.equal(
        problemOf(readDays(typed, RANGE)),
        "The shortest lock-up this pool takes is 30 days.",
      );
    }
  });

  test("refuses a day above the range, and names the longest lock-up", () => {
    for (const typed of ["1096", "2000", "999999"]) {
      assert.equal(
        problemOf(readDays(typed, RANGE)),
        "The longest lock-up this pool takes is 1,095 days.",
      );
    }
  });

  test("names the longest lock-up to a person who types a number of any length", () => {
    for (const typed of ["1000000", "36500000000"]) {
      assert.equal(
        problemOf(readDays(typed, RANGE)),
        "The longest lock-up this pool takes is 1,095 days.",
      );
    }
  });

  test("refuses part of a day, a sign, an exponent and words", () => {
    const others = ["90.5", "90.0", "90.", "-90", "+90", "9e1", "ninety"];
    for (const typed of [...others, "1,000", "90 days", "9 0", "٩٠"]) {
      assert.equal(problemOf(readDays(typed, RANGE)), WHOLE_DAYS_PLEASE);
    }
  });

  test("takes the one lock-up of a pool whose shortest is its longest", () => {
    const only: DaysRange = { min: 180, max: 180 };
    assert.equal(valueOf(readDays("180", only)), 180);
    assert.equal(
      problemOf(readDays("179", only)),
      "The shortest lock-up this pool takes is 180 days.",
    );
    assert.equal(
      problemOf(readDays("181", only)),
      "The longest lock-up this pool takes is 180 days.",
    );
  });
});

describe("previewAsked", () => {
  const POOL = { token: GOFURS, range: RANGE };

  test("asks about the stake the two fields make up", () => {
    assert.deepEqual(
      previewAsked({ amount: "12.5", days: "365" }, POOL, null),
      { amount: "12500000", lockupSeconds: 365 * DAY },
    );
  });

  test("names the wallet, when one is connected", () => {
    assert.deepEqual(
      previewAsked({ amount: "1", days: "30" }, POOL, "a wallet"),
      { wallet: "a wallet", amount: "1000000", lockupSeconds: 30 * DAY },
    );
  });

  test("asks about more than a wallet holds, since the person only weighs it up", () => {
    const typed = { amount: "4000", days: "30" };
    assert.equal(readAmount(typed.amount, GOFURS, 0n).ok, false);
    assert.deepEqual(previewAsked(typed, POOL, "a wallet"), {
      wallet: "a wallet",
      amount: "4000000000",
      lockupSeconds: 30 * DAY,
    });
  });

  test("asks nothing while either field cannot be read", () => {
    for (const typed of [
      { amount: "", days: "30" },
      { amount: "0", days: "30" },
      { amount: "1,5", days: "30" },
      { amount: "1", days: "" },
      { amount: "1", days: "29" },
      { amount: "1", days: "1096" },
    ]) {
      assert.equal(
        previewAsked(typed, POOL, null),
        null,
        JSON.stringify(typed),
      );
    }
  });
});

describe("daysRange", () => {
  test("gives the pool's range in days when it is whole days", () => {
    assert.deepEqual(daysRange(30 * DAY, 1_095 * DAY), RANGE);
    assert.deepEqual(daysRange(DAY, DAY), { min: 1, max: 1 });
  });

  test("keeps only whole days the pool takes: up from the shortest, down from the longest", () => {
    assert.deepEqual(daysRange(30 * DAY + 1, 1_096 * DAY - 1), {
      min: 31,
      max: 1_095,
    });
    assert.deepEqual(daysRange(1, 2 * DAY + DAY / 2), { min: 1, max: 2 });
  });

  test("takes a pool with no shortest lock-up from zero days", () => {
    assert.deepEqual(daysRange(0, 365 * DAY), { min: 0, max: 365 });
  });

  test("never gives a longest lock-up below the shortest", () => {
    const range = daysRange(30 * DAY + 1, 31 * DAY - 1);
    assert.ok(range.max >= range.min);
  });
});

describe("presetLabel", () => {
  test("writes a lock-up as the title of its button", () => {
    assert.deepEqual([1, 90, 1_095].map(presetLabel), [
      "1 Day",
      "90 Days",
      "1,095 Days",
    ]);
  });
});

describe("presetDays", () => {
  test("offers the pool's shortest, the listed lock-ups and its longest, in rising order", () => {
    assert.deepEqual(
      presetDays([90, 180, 365], RANGE),
      [30, 90, 180, 365, 1_095],
    );
    assert.deepEqual(
      presetDays([365, 90, 180], RANGE),
      [30, 90, 180, 365, 1_095],
    );
  });

  test("leaves out a listed lock-up the pool does not take", () => {
    assert.deepEqual(
      presetDays([7, 29, 90, 1_096, 2_000], RANGE),
      [30, 90, 1_095],
    );
  });

  test("offers each lock-up once, the pool's ends included", () => {
    assert.deepEqual(presetDays([30, 90, 90, 1_095], RANGE), [30, 90, 1_095]);
    assert.deepEqual(presetDays([90, 180], { min: 180, max: 180 }), [180]);
  });

  test("offers the pool's ends alone when the settings list nothing", () => {
    assert.deepEqual(presetDays([], RANGE), [30, 1_095]);
  });

  test("puts ten before nine hundred: the order is by number, not by digits", () => {
    assert.deepEqual(
      presetDays([900, 10, 100], { min: 5, max: 1_000 }),
      [5, 10, 100, 900, 1_000],
    );
  });
});

describe("amountAsTyped", () => {
  test("writes an amount as the form reads it: no grouping, no trailing zeros", () => {
    assert.equal(amountAsTyped(1_500_250_000n, 6), "1500.25");
    assert.equal(amountAsTyped(1_500_000_000n, 6), "1500");
    assert.equal(amountAsTyped(1n, 6), "0.000001");
    assert.equal(amountAsTyped(0n, 6), "0");
    assert.equal(amountAsTyped(5n, 0), "5");
    assert.equal(amountAsTyped(100n, 2), "1");
  });

  test("writes every digit of the largest amount the network holds", () => {
    assert.equal(amountAsTyped(LARGEST, 0), "18446744073709551615");
    assert.equal(amountAsTyped(LARGEST, 6), "18446744073709.551615");
    assert.equal(amountAsTyped(LARGEST, 9), "18446744073.709551615");
  });

  test("writes what the form reads back as the same amount, so a wallet's whole balance can be staked", () => {
    const balances = [1n, 999_999n, 1_000_000n, 1_500_250_000n, LARGEST];
    for (const balance of balances) {
      for (const token of [GOFURS, WHOLE, NINE]) {
        const typed = amountAsTyped(balance, token.decimals);
        assert.equal(valueOf(readAmount(typed, token, balance)), balance);
      }
    }
  });
});
