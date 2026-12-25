/**
 * Tests for the log modules in `lib/log/`: terminal colors
 * (`ansi.ts`), the named colors of each log category (`colors.ts`),
 * and log lines after their time, in their category's colors, cleaned
 * of terminal commands (`log-line.ts`).
 *
 * `writeLine` and `relayLine` write straight to standard output. So
 * they run in a process of their own, and the test reads what that
 * process wrote. Nothing is written to the project's `logs/` folder.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { RESET, backgroundOf, styleOf } from "../lib/log/ansi.ts";
import {
  CATEGORY_COLORS,
  categoryOf,
  cleanLine,
  formatLine,
} from "../lib/log/log-line.ts";
import { runScript, withoutTimes } from "./helpers/base-run-script.ts";

/** A fixed time, for timestamped lines. */
const TIME = new Date("2026-10-07T12:00:00.000Z");

/** That time, as a log line begins with it. */
const STAMP = "2026-10-07T12:00:00.000Z";

/*- The palette's colors, each named. This file pins them apart from
    `lib/log/colors.ts`. */
const NIGHT_PURPLE = "#12061F";
const MINT_GREEN = "#88E5A2";
const CONDUIT_CHARCOAL = "#2B2B2B";
const AZURE = "#74BDF7";
const DEEP_VIOLET = "#2E116A";
const PALE_LILAC = "#D8AFFE";
const DEEP_TEAL = "#01403A";
const BRIGHT_AQUA = "#74FBEA";
const SLATE = "#263238";
const SUN_GOLD = "#FDDC74";

/** Black, which no category uses. */
const BLACK = "#000000";

/** White, in the three-digit form `ansi.ts` refuses. */
const SHORT_WHITE = "#fff";

/*- Each category's colors as the escape a terminal reads: the text
    color's red, green and blue after `38;2`, then the background's
    after `48;2`. Each number is two hex digits of the color above,
    worked out by hand. */
const MINT_GREEN_ON_NIGHT_PURPLE = "\x1b[38;2;136;229;162;48;2;18;6;31m";
const AZURE_ON_CONDUIT_CHARCOAL = "\x1b[38;2;116;189;247;48;2;43;43;43m";
const PALE_LILAC_ON_DEEP_VIOLET = "\x1b[38;2;216;175;254;48;2;46;17;106m";
const BRIGHT_AQUA_ON_DEEP_TEAL = "\x1b[38;2;116;251;234;48;2;1;64;58m";
const SUN_GOLD_ON_SLATE = "\x1b[38;2;253;220;116;48;2;38;50;56m";

/** Each category's tag, with its colors as an escape. */
const CATEGORY_STYLES: ReadonlyArray<readonly [string, string]> = [
  ["staking", MINT_GREEN_ON_NIGHT_PURPLE],
  ["rpc", AZURE_ON_CONDUIT_CHARCOAL],
  ["tx", PALE_LILAC_ON_DEEP_VIOLET],
  ["stats", BRIGHT_AQUA_ON_DEEP_TEAL],
  ["http", SUN_GOLD_ON_SLATE],
];

/** Red text, as the one-byte (C1) escape a terminal also reads. */
const C1_RED = "\x9b31m";

describe("ansi", () => {
  test("turns a text color on a background into one 24-bit escape", () => {
    assert.equal(
      styleOf({ foreground: MINT_GREEN, background: NIGHT_PURPLE }),
      MINT_GREEN_ON_NIGHT_PURPLE,
    );
    assert.equal(
      styleOf({ foreground: BLACK, background: SUN_GOLD }),
      "\x1b[38;2;0;0;0;48;2;253;220;116m",
    );
  });

  test("turns a background color alone into its escape", () => {
    assert.equal(backgroundOf(BLACK), "\x1b[48;2;0;0;0m");
    assert.equal(backgroundOf(AZURE), "\x1b[48;2;116;189;247m");
  });

  test("reads a color's hex digits in either case", () => {
    assert.equal(backgroundOf("#74bdf7"), backgroundOf(AZURE));
  });

  test("refuses anything but #RRGGBB, naming what it was given", () => {
    for (const color of [SHORT_WHITE, "#12345G", "#1234567", "#"] as const) {
      assert.throws(
        () => backgroundOf(color),
        new Error(`not a #RRGGBB color: ${color}`),
      );
    }
    assert.throws(
      () => styleOf({ foreground: MINT_GREEN, background: SHORT_WHITE }),
      /^Error: not a #RRGGBB color: #fff$/,
    );
  });

  test("ends every color with the reset escape", () => {
    assert.equal(RESET, "\x1b[0m");
  });
});

describe("categoryOf", () => {
  test("reads a line's category from its leading tag", () => {
    assert.equal(categoryOf("[rpc] endpoint= one answered"), "rpc");
    assert.equal(categoryOf("[staking] listening"), "staking");
    assert.equal(categoryOf("[folders-kept] nothing changed"), "folders-kept");
  });

  test("reads none from a line without a tag, or with one further in", () => {
    assert.equal(categoryOf("no tag"), null);
    assert.equal(categoryOf("x [rpc] later"), null);
    assert.equal(categoryOf(" [rpc] after a space"), null);
    assert.equal(categoryOf("[] empty"), null);
    assert.equal(categoryOf(""), null);
  });
});

describe("formatLine", () => {
  test("colors each category's whole line, the time included", () => {
    for (const [category, style] of CATEGORY_STYLES) {
      const line = `[${category}] something happened`;
      assert.equal(
        formatLine(line, TIME),
        `${style}${STAMP} ${line}${RESET}`,
        category,
      );
    }
  });

  test("keeps the palette: each category's text color on its background", () => {
    assert.deepEqual(CATEGORY_COLORS, {
      staking: { foreground: MINT_GREEN, background: NIGHT_PURPLE },
      rpc: { foreground: AZURE, background: CONDUIT_CHARCOAL },
      tx: { foreground: PALE_LILAC, background: DEEP_VIOLET },
      stats: { foreground: BRIGHT_AQUA, background: DEEP_TEAL },
      http: { foreground: SUN_GOLD, background: SLATE },
    });
  });

  test("writes the time in UTC, whatever the hour", () => {
    assert.equal(
      formatLine("plain", new Date("2027-01-01T01:30:00.250+02:00")),
      "2026-12-31T23:30:00.250Z plain",
    );
  });

  test("leaves a line with another tag, or none, uncolored", () => {
    assert.equal(
      formatLine("[build] page 12.3 kB", TIME),
      `${STAMP} [build] page 12.3 kB`,
    );
    assert.equal(formatLine("plain", TIME), `${STAMP} plain`);
    assert.equal(formatLine("x [rpc] later", TIME), `${STAMP} x [rpc] later`);
  });

  test("leaves a line uncolored when its tag is a name every object has", () => {
    assert.equal(
      formatLine("[constructor] built", TIME),
      `${STAMP} [constructor] built`,
    );
    assert.equal(
      formatLine("[__proto__] read", TIME),
      `${STAMP} [__proto__] read`,
    );
  });

  test("resumes the line's colors after text inside ends its own", () => {
    const bold = "\x1b[1m";
    assert.equal(
      formatLine(`[tx] sent ${bold}now${RESET} signature= abc`, TIME),
      `${PALE_LILAC_ON_DEEP_VIOLET}${STAMP} [tx] sent ${bold}now${RESET}` +
        `${PALE_LILAC_ON_DEEP_VIOLET} signature= abc${RESET}`,
    );
  });

  test("cleans the line first: outside text cannot command the terminal", () => {
    const hostile = "evil\x1b[2J\x1b]52;c;aGk=\x07";
    const formatted = formatLine(`[rpc] node said ${hostile}`, TIME);
    assert.equal(
      formatted,
      `${AZURE_ON_CONDUIT_CHARCOAL}${STAMP} [rpc] node said ` +
        String.raw`evil\x1b[2J\x1b]52;c;aGk=\x07` +
        RESET,
    );
    for (const command of ["\x1b[2J", "\x1b]", "\x07"]) {
      assert.ok(!formatted.includes(command), JSON.stringify(command));
    }
  });

  test("keeps a colored line one line, so outside text cannot forge the next", () => {
    assert.equal(
      formatLine("[http] refused /x\n[staking] shut down", TIME),
      `${SUN_GOLD_ON_SLATE}${STAMP} [http] refused /x` +
        String.raw`\x0a` +
        `[staking] shut down${RESET}`,
    );
  });
});

describe("cleanLine", () => {
  test("shows every control character a terminal acts on as its code", () => {
    assert.equal(
      cleanLine(`a\x1b[2Jb\x1b[3;1Hc\x1b]0;title\x07d${C1_RED}e\x00f\x7f`),
      String.raw`a\x1b[2Jb\x1b[3;1Hc\x1b]0;title\x07d\x9b31me\x00f\x7f`,
    );
  });

  test("keeps a log line one line, so text cannot forge another", () => {
    assert.equal(
      cleanLine("[http] refused x\n[staking] listening\r"),
      String.raw`[http] refused x\x0a[staking] listening\x0d`,
    );
    assert.equal(cleanLine("a\r\nb"), String.raw`a\x0d\x0ab`);
    assert.equal(cleanLine("a\u0085b"), String.raw`a\x85b`);
  });

  test("shows a backspace, a vertical tab and a form feed as their codes", () => {
    assert.equal(cleanLine("a\bb\vc\fd"), String.raw`a\x08b\x0bc\x0cd`);
  });

  test("keeps color codes and tabs", () => {
    const colored = `${AZURE_ON_CONDUIT_CHARCOAL}[rpc] slot= 1\tok${RESET}`;
    assert.equal(cleanLine(colored), colored);
    assert.equal(cleanLine("\x1b[m\x1b[1;31m"), "\x1b[m\x1b[1;31m");
  });

  test("a color code needs its escape character to pass as one", () => {
    assert.equal(cleanLine("\x07[0m"), String.raw`\x07[0m`);
    assert.equal(cleanLine("\x9b[31m"), String.raw`\x9b[31m`);
  });

  test("a color code needs its closing m to pass as one", () => {
    assert.equal(cleanLine("\x1b[1;31"), String.raw`\x1b[1;31`);
    assert.equal(cleanLine("\x1b[1;31H"), String.raw`\x1b[1;31H`);
  });

  test("leaves every other character as it is", () => {
    const text = "Solana ◎ naïve Привет 日本 \u{1d4b3} \\x1b {a} 100%";
    assert.equal(cleanLine(text), text);
    assert.equal(cleanLine(""), "");
  });
});

describe("writeLine and relayLine", () => {
  test("writeLine writes a line to standard output, after the time, in its colors", () => {
    const run = runScript([
      'import { writeLine } from "./lib/log/log-line.ts";',
      'writeLine("[rpc] endpoint= one answered");',
      String.raw`writeLine("no tag\x1b[2J");`,
    ]);
    assert.equal(run.stderr, "");
    assert.equal(run.status, 0);
    assert.equal(
      withoutTimes(run.stdout),
      `${AZURE_ON_CONDUIT_CHARCOAL}<time> [rpc] endpoint= one answered` +
        `${RESET}\n<time> no tag` +
        String.raw`\x1b[2J` +
        "\n",
    );
  });

  test("relayLine writes a line another process formatted as it is, cleaned again", () => {
    const run = runScript([
      'import { relayLine } from "./lib/log/log-line.ts";',
      String.raw`relayLine("\x1b[0m2026-10-07T12:00:00.000Z [tx] sent\x07");`,
      'relayLine("");',
    ]);
    assert.equal(run.stderr, "");
    assert.equal(run.status, 0);
    assert.equal(
      run.stdout,
      `${RESET}${STAMP} [tx] sent` + String.raw`\x07` + "\n\n",
    );
  });
});
