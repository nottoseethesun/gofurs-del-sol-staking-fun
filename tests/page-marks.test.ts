/**
 * Tests of how the page writes an amount of a token as text
 * (`app/staking/ui/marks.ts`).
 *
 * An amount of the staked token has the token's mark in front of it,
 * and an amount of any other token has its ticker after it. Where
 * only text can stand, the mark is the text the server gave, such as
 * `$gofurs`, whether or not the build saved the coin's logo. A number
 * is tied to its token by a space that does not break.
 *
 * Only the writing of text is tested here. Putting an amount in the
 * page needs a browser.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { isLogoAddress, tokenMarks } from "../app/staking/ui/marks.ts";

/** The staked token of the tests: six decimal places. */
const GOFURS = { symbol: "GOFURS", decimals: 6 };

/** The staking token: the same decimal places, another ticker. */
const STAKING_TOKEN = { symbol: "sGOFURS", decimals: 6 };

/** SOL: nine decimal places. */
const SOL = { symbol: "SOL", decimals: 9 };

/** The space between a number and its token, which never breaks. */
const TIED = "\u00a0";

describe("isLogoAddress", () => {
  test("takes a mark that begins with a slash as the saved logo's address", () => {
    assert.equal(isLogoAddress("/token-logo.png"), true);
    assert.equal(isLogoAddress("/"), true);
  });

  test("takes anything else as the text that stands in for the logo", () => {
    assert.equal(isLogoAddress("$gofurs"), false);
    assert.equal(isLogoAddress("GOFURS"), false);
    assert.equal(isLogoAddress("GOFURS/USD"), false);
    assert.equal(isLogoAddress("token-logo.png"), false);
    assert.equal(isLogoAddress(""), false);
    assert.equal(isLogoAddress("https://logo.test/coin.png"), false);
    assert.equal(isLogoAddress(" /token-logo.png"), false);
  });
});

describe("tokenMarks, writing text", () => {
  test("puts the mark's text in front of an amount of the staked token", () => {
    const marks = tokenMarks("$gofurs", "$gofurs");
    marks.setToken(GOFURS);
    assert.equal(
      marks.text({ amount: "1500000", token: GOFURS }),
      `$gofurs${TIED}1.5`,
    );
    assert.equal(
      marks.text({ amount: 1_234_500_000n, token: GOFURS }),
      `$gofurs${TIED}1,234.5`,
    );
  });

  test("puts its ticker after an amount of any other token", () => {
    const marks = tokenMarks("$gofurs", "$gofurs");
    marks.setToken(GOFURS);
    assert.equal(
      marks.text({ amount: "500000000", token: SOL }),
      `0.5${TIED}SOL`,
    );
    assert.equal(
      marks.text({ amount: "1500000", token: STAKING_TOKEN }),
      `1.5${TIED}sGOFURS`,
    );
  });

  test("tells the staked token by its ticker and its decimal places together", () => {
    const marks = tokenMarks("$gofurs", "$gofurs");
    marks.setToken(GOFURS);
    const namesake = { symbol: "GOFURS", decimals: 9 };
    assert.equal(
      marks.text({ amount: "1500000000", token: namesake }),
      `1.5${TIED}GOFURS`,
    );
  });

  test("writes the text, and not the logo's address, when the build saved a logo", () => {
    const marks = tokenMarks("/token-logo.png", "$gofurs");
    marks.setToken(GOFURS);
    assert.equal(
      marks.text({ amount: "1500000", token: GOFURS }),
      `$gofurs${TIED}1.5`,
    );
  });

  test("writes every token with its ticker until the staked token is named", () => {
    const marks = tokenMarks("$gofurs", "$gofurs");
    assert.equal(
      marks.text({ amount: "1500000", token: GOFURS }),
      `1.5${TIED}GOFURS`,
    );
  });

  test("follows the staked token when another is named", () => {
    const marks = tokenMarks("$other", "$other");
    marks.setToken(GOFURS);
    marks.setToken(SOL);
    assert.equal(
      marks.text({ amount: "1500000", token: GOFURS }, " and ", {
        amount: "500000000",
        token: SOL,
      }),
      `1.5${TIED}GOFURS and $other${TIED}0.5`,
    );
  });

  test("writes a line's words as they are, between its amounts", () => {
    const marks = tokenMarks("$gofurs", "$gofurs");
    marks.setToken(GOFURS);
    assert.equal(
      marks.text(
        "Stake ",
        { amount: "1000000000", token: GOFURS },
        " and keep ",
        { amount: "27400000", token: SOL },
        ".",
      ),
      `Stake $gofurs${TIED}1,000 and keep 0.0274${TIED}SOL.`,
    );
    assert.equal(marks.text("Nothing yet"), "Nothing yet");
    assert.equal(marks.text(), "");
  });

  test("writes all of an amount's digits unless told how many places to keep", () => {
    const marks = tokenMarks("$gofurs", "$gofurs");
    marks.setToken(GOFURS);
    assert.equal(
      marks.text({ amount: "1234567891", token: GOFURS }),
      `$gofurs${TIED}1,234.567891`,
    );
    assert.equal(
      marks.text({ amount: "1234567891", token: GOFURS, places: 2 }),
      `$gofurs${TIED}1,234.56`,
    );
    assert.equal(
      marks.text({ amount: "18446744073709551615", token: SOL }),
      `18,446,744,073.709551615${TIED}SOL`,
    );
  });
});
