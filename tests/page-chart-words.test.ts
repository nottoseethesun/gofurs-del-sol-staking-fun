/**
 * Tests of the words and the look the charts of the Stats section
 * share, as far as they need no browser
 * (`app/staking/ui/chart-words.ts` and `app/staking/ui/chart-theme.ts`):
 * an amount of the staked token, a holder's name and place on the
 * block explorer, a count of stakes, a name cut to fit an axis, the
 * numbers along an axis, and what a tooltip and an axis take from the
 * page's colors.
 *
 * The theme of the tests names each color by what it is for, so a
 * test reads which color a part took. Reading the colors from the
 * stylesheet, and asking the system about motion, need a browser.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  axisNumber,
  numberTick,
  tickLook,
  tooltipLook,
  type ChartTheme,
} from "../app/staking/ui/chart-theme.ts";
import {
  holderName,
  shorten,
  stakesText,
  wordsFor,
  type Words,
} from "../app/staking/ui/chart-words.ts";
import { tokenMarks } from "../app/staking/ui/marks.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import { pageInfo, pageToken } from "./helpers/page-views.ts";

/** The space between a number and its token, which never breaks. */
const TIED = "\u00a0";

/** A holder's wallet. */
const OWNER = dummyAddress(40);

/** A theme whose every color is named for what it is for. */
const THEME: ChartTheme = {
  bar: "bar",
  barLit: "bar-lit",
  line: "line",
  grid: "grid",
  text: "text",
  ink: "ink",
  dark: "dark",
  surface: "surface",
  usd: "usd",
  heatNone: "heat-none",
  heatHoldings: "heat-holdings",
  heatHoldingsLow: "heat-holdings-low",
  heatPool: "heat-pool",
  heatPoolLow: "heat-pool-low",
  highlight: "highlight",
  timeline: {
    staked: { rest: "s", lit: "s-lit", planned: "s-plan", plannedLit: "s-pl" },
    earned: { rest: "e", lit: "e-lit", planned: "e-plan", plannedLit: "e-pl" },
    other: "other",
    today: ["today"],
  },
  font: "Test Sans",
};

/**
 * Builds the charts' words for the staked token of the tests.
 *
 * @returns The words, with the token's mark as text.
 */
function words(): Words {
  const token = pageToken("GOFURS", 6, 1);
  const marks = tokenMarks("$gofurs", "$gofurs");
  marks.setToken(token);
  return wordsFor(pageInfo(), marks, token);
}

describe("wordsFor", () => {
  test("writes an amount with the token's mark, to two decimal places, none rounded up", () => {
    assert.equal(words().amount("1234567890"), `$gofurs${TIED}1,234.56`);
    assert.equal(words().amount("1999999"), `$gofurs${TIED}1.99`);
    assert.equal(words().amount("1500000"), `$gofurs${TIED}1.5`);
    assert.equal(words().amount("0"), `$gofurs${TIED}0`);
  });

  test("turns an amount into whole tokens, for the length of a bar", () => {
    assert.equal(words().size("1500250000"), 1_500.25);
    assert.equal(words().size("500000"), 0.5);
    assert.equal(words().size("0"), 0);
  });

  test("finds a wallet's page on the block explorer", () => {
    assert.equal(words().page(OWNER), `https://explorer.test/account/${OWNER}`);
  });

  test("links a table's cell to the wallet: the shortened address, and the whole one to point at", () => {
    assert.deepEqual(words().link(OWNER, null), {
      lead: "",
      text: "1111…111h",
      href: `https://explorer.test/account/${OWNER}`,
      title: OWNER,
    });
  });

  test("puts a well-known account's name before its link", () => {
    assert.deepEqual(words().link(OWNER, "Treasury"), {
      lead: "Treasury",
      text: "1111…111h",
      href: `https://explorer.test/account/${OWNER}`,
      title: OWNER,
    });
  });
});

describe("holderName", () => {
  test("names a well-known account by its name", () => {
    assert.equal(holderName(OWNER, "Treasury"), "Treasury");
  });

  test("names any other holder by the shortened address", () => {
    assert.equal(holderName(OWNER, null), "1111…111h");
  });
});

describe("stakesText", () => {
  test("writes a count of stakes, one in the singular", () => {
    assert.equal(stakesText(1), "1 stake");
    assert.equal(stakesText(2), "2 stakes");
    assert.equal(stakesText(0), "0 stakes");
  });

  test("groups a large count's digits in threes", () => {
    assert.equal(stakesText(1_204), "1,204 stakes");
  });
});

describe("shorten", () => {
  test("leaves a name that fits as it is", () => {
    assert.equal(shorten("Treasury", 8), "Treasury");
    assert.equal(shorten("Treasury", 20), "Treasury");
    assert.equal(shorten("", 5), "");
  });

  test("cuts a longer name to the most characters, the last of them an ellipsis", () => {
    assert.equal(shorten("Treasury", 7), "Treasu…");
    assert.equal(shorten("Team and advisors", 5), "Team…");
  });

  test("counts a character outside the basic plane as one, and never cuts it in half", () => {
    assert.equal(shorten("🦈🦈🦈🦈", 4), "🦈🦈🦈🦈");
    assert.equal(shorten("🦈🦈🦈🦈", 3), "🦈🦈…");
  });

  test("keeps one character at the least", () => {
    assert.equal(shorten("Treasury", 1), "T…");
    assert.equal(shorten("Treasury", 0), "T…");
  });
});

describe("numberTick", () => {
  test("writes each tick as the largest of its axis has it written, whichever comes first", () => {
    const small = [{ value: 0 }, { value: 2_500 }, { value: 5_000 }];
    const large = [{ value: 20_000 }, { value: 0 }, { value: 2_500 }];
    assert.equal(numberTick(2_500, 1, small), "2,500");
    assert.equal(numberTick(2_500, 2, large), "2.5K");
    assert.equal(numberTick("2500", 2, large), "2.5K");
  });
});

describe("axisNumber", () => {
  test("writes a number in full, grouped in threes, on an axis that stays under 10,000", () => {
    assert.equal(axisNumber(2_500, 9_999), "2,500");
    assert.equal(axisNumber(0, 400), "0");
    assert.equal(axisNumber(0.5, 1), "0.5");
    assert.equal(axisNumber(1_234.567, 5_000), "1,234.57");
  });

  test("writes a number short on an axis that reaches 10,000", () => {
    assert.equal(axisNumber(2_500, 10_000), "2.5K");
    assert.equal(axisNumber(20_000, 20_000), "20K");
    assert.equal(axisNumber(12_340, 20_000), "12.3K");
    assert.equal(axisNumber(120_000_000, 500_000_000), "120M");
    assert.equal(axisNumber(1_500_000_000, 2_000_000_000), "1.5B");
  });

  test("writes all the numbers of one axis one way, the small ones too", () => {
    assert.equal(axisNumber(500, 50_000), "500");
    assert.equal(axisNumber(0, 50_000), "0");
    assert.equal(axisNumber(5_000, 50_000), "5K");
  });
});

describe("tickLook", () => {
  test("takes the axis labels' color and font from the theme", () => {
    const look = tickLook(THEME);
    assert.equal(look.color, "text");
    assert.equal(look.font.family, "Test Sans");
    assert.ok(look.font.size > 0);
    assert.ok(look.padding >= 0);
  });
});

describe("tooltipLook", () => {
  test("draws a tooltip on the page's ground, edged like the grid, with no color swatch", () => {
    const look = tooltipLook(THEME);
    assert.equal(look.backgroundColor, "dark");
    assert.equal(look.borderColor, "grid");
    assert.ok(look.borderWidth > 0);
    assert.equal(look.displayColors, false);
  });

  test("lets the value lead: it alone is bold, in the strongest ink, and no smaller than the rest", () => {
    const look = tooltipLook(THEME);
    assert.equal(look.bodyColor, "ink");
    assert.equal(look.bodyFont.weight, "bold");
    assert.equal(look.titleColor, "text");
    assert.equal(look.footerColor, "text");
    assert.equal(look.titleFont.weight, "normal");
    assert.equal(look.footerFont.weight, "normal");
    assert.ok(look.bodyFont.size >= look.titleFont.size);
    assert.ok(look.bodyFont.size >= look.footerFont.size);
  });

  test("writes every part of a tooltip in the theme's font", () => {
    const look = tooltipLook({ ...THEME, font: "Other Sans" });
    const families = [look.titleFont, look.bodyFont, look.footerFont].map(
      (font) => font.family,
    );
    assert.deepEqual(families, ["Other Sans", "Other Sans", "Other Sans"]);
  });
});
