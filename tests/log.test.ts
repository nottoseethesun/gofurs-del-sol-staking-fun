/**
 * Tests for the look of a log line: the terminal's colors
 * (`lib/log/ansi.ts`), the colors of each category, which are LP
 * Ranger's (`lib/log/colors.ts`), and a line after its time, marked for
 * trouble and cleaned of terminal commands (`lib/log/log-line.ts`).
 *
 * `writeLine` writes straight to standard output. So it runs in a
 * process of its own, and the test reads what that process wrote. No
 * test writes to a log of the person's.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { RESET, styleOf } from "../lib/log/ansi.ts";
import {
  CATEGORY_COLORS,
  categoryOf,
  cleanLine,
  formatEntry,
  formatLine,
  plainEntry,
} from "../lib/log/log-line.ts";
import type { LogEntry } from "../lib/log/log.ts";
import { runScript, withoutTimes } from "./helpers/base-run-script.ts";

/** A fixed time, for timestamped lines. */
const TIME = new Date("2026-10-07T12:00:00.000Z");

/** That time, as a log line begins with it. */
const STAMP = "2026-10-07T12:00:00.000Z";

/*- LP Ranger's colors, each as the escape a terminal reads: the text
    color's red, green and blue after `38;2`, then the background's
    after `48;2`. Each number is two hex digits of the color, worked out
    by hand. So this file pins the colors apart from
    `lib/log/colors.ts`. */
const AZURE_BLUE = "\x1b[38;2;0;191;255m";
const LIGHT_PURPLE = "\x1b[38;2;200;160;255m";
const LIGHT_BROWN = "\x1b[38;2;160;120;80m";
const LAWN_GREEN = "\x1b[38;2;124;252;0m";
const DARK_WHITE = "\x1b[38;2;225;217;209m";
const DIRTY_WHITE = "\x1b[38;2;232;228;201m";
const BLACK_ON_DOLLAR_BILL_GREEN = "\x1b[38;2;0;0;0;48;2;133;187;101m";
const LIGHT_GRAY_ON_FOREST_GREEN = "\x1b[38;2;211;211;211;48;2;15;70;15m";
const MAGENTA_ON_WHITE = "\x1b[35;48;2;255;255;255m";

/** The colors of a warning's mark: black on Road Sign Yellow, bold. */
const ROAD_SIGN = "\x1b[1;38;2;0;0;0;48;2;255;204;0m";

/** The colors of an error's mark: yellow on dull red, bold. */
const ALARM = "\x1b[1;38;2;255;255;0;48;2;139;0;0m";

/** The colors of a transaction that landed: light purple on deep azure. */
const SUCCESS = "\x1b[38;2;200;160;255;48;2;0;60;120m";

/** Each category's tag, with its colors as an escape. */
const CATEGORY_STYLES: ReadonlyArray<readonly [string, string]> = [
  ["staking", AZURE_BLUE],
  ["launcher", AZURE_BLUE],
  ["rpc", LIGHT_PURPLE],
  ["tx", BLACK_ON_DOLLAR_BILL_GREEN],
  ["history", LIGHT_BROWN],
  ["stats", DARK_WHITE],
  ["wallet", LIGHT_GRAY_ON_FOREST_GREEN],
  ["prices", LAWN_GREEN],
  ["http", MAGENTA_ON_WHITE],
  ["updates", DIRTY_WHITE],
];

/** Red text, as the one-byte (C1) escape a terminal also reads. */
const C1_RED = "\x9b31m";

/**
 * Makes an entry of the log.
 *
 * @param entry - Its level and its line, and its stack, if any.
 * @returns The entry, written at {@link TIME}.
 */
function entryOf(
  entry: Pick<LogEntry, "level" | "line"> & Partial<LogEntry>,
): LogEntry {
  return { time: TIME, trace: null, ...entry };
}

describe("ansi", () => {
  test("turns a text color into one 24-bit escape", () => {
    assert.equal(styleOf({ foreground: "#00BFFF" }), AZURE_BLUE);
  });

  test("puts a background, and bold type, into the same escape", () => {
    assert.equal(
      styleOf({ foreground: "#000000", background: "#85BB65" }),
      BLACK_ON_DOLLAR_BILL_GREEN,
    );
    assert.equal(
      styleOf({ foreground: "#000000", background: "#FFCC00", bold: true }),
      ROAD_SIGN,
    );
    assert.equal(
      styleOf({ foreground: "#000000", bold: false }),
      "\x1b[38;2;0;0;0m",
    );
  });

  test("leaves magenta to the terminal's theme", () => {
    assert.equal(styleOf({ foreground: "magenta" }), "\x1b[35m");
  });

  test("reads a color's hex digits in either case", () => {
    assert.equal(styleOf({ foreground: "#00bfff" }), AZURE_BLUE);
  });

  test("refuses anything but #RRGGBB, naming what it was given", () => {
    for (const color of ["#fff", "#12345G", "#1234567", "#"] as const) {
      const refusal = new Error(`not a #RRGGBB color: ${color}`);
      assert.throws(() => styleOf({ foreground: color }), refusal);
      assert.throws(
        () => styleOf({ foreground: "#000000", background: color }),
        refusal,
      );
    }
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
    assert.deepEqual(
      Object.keys(CATEGORY_COLORS).sort(),
      CATEGORY_STYLES.map(([category]) => category).sort(),
      "no category is left out here",
    );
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
      `${BLACK_ON_DOLLAR_BILL_GREEN}${STAMP} [tx] sent ${bold}now${RESET}` +
        `${BLACK_ON_DOLLAR_BILL_GREEN} signature= abc${RESET}`,
    );
  });

  test("puts the rest of a transaction's line in other colors once it has landed", () => {
    assert.equal(
      formatLine("[tx] landed: claim on stake 1", TIME),
      `${BLACK_ON_DOLLAR_BILL_GREEN}${STAMP} [tx] ${SUCCESS}landed: claim ` +
        `on stake 1${RESET}${BLACK_ON_DOLLAR_BILL_GREEN}${RESET}`,
    );
    assert.equal(
      formatLine("[rpc] landed: no transaction of the app's", TIME),
      `${LIGHT_PURPLE}${STAMP} [rpc] landed: no transaction of the app's` +
        RESET,
    );
    assert.equal(
      formatLine("[tx] failed: its landedness is unknown", TIME),
      `${BLACK_ON_DOLLAR_BILL_GREEN}${STAMP} [tx] failed: its landedness is ` +
        `unknown${RESET}`,
      "only the word by itself counts",
    );
  });

  test("puts the news that every endpoint fails on a road sign", () => {
    assert.equal(
      formatLine("[rpc] ALL 3 RPC ENDPOINTS FAILED; holding", TIME),
      `${LIGHT_PURPLE}${STAMP} [rpc] ${ROAD_SIGN}ALL 3 RPC ENDPOINTS FAILED; ` +
        `holding${RESET}${LIGHT_PURPLE}${RESET}`,
    );
  });

  test("cleans the line first: outside text cannot command the terminal", () => {
    const hostile = "evil\x1b[2J\x1b]52;c;aGk=\x07";
    const formatted = formatLine(`[rpc] node said ${hostile}`, TIME);
    assert.equal(
      formatted,
      `${LIGHT_PURPLE}${STAMP} [rpc] node said ` +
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
      `${MAGENTA_ON_WHITE}${STAMP} [http] refused /x` +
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
    const colored = `${LIGHT_PURPLE}[rpc] slot= 1\tok${RESET}`;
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

describe("an entry in the terminal", () => {
  test("that tells of no trouble is its line alone", () => {
    for (const level of ["info", "verbose"] as const) {
      assert.equal(
        formatEntry(entryOf({ level, line: "[rpc] using PublicNode" })),
        `${LIGHT_PURPLE}${STAMP} [rpc] using PublicNode${RESET}`,
      );
    }
  });

  test("that warns has WARN after its tag, in colors of its own", () => {
    assert.equal(
      formatEntry(entryOf({ level: "warn", line: "[rpc] one: unreachable" })),
      `${LIGHT_PURPLE}${STAMP} [rpc] ${ROAD_SIGN}WARN${RESET}` +
        `${LIGHT_PURPLE} one: unreachable${RESET}`,
    );
  });

  test("of an error has ERROR after its tag, and the stack below it, set in", () => {
    assert.equal(
      formatEntry(
        entryOf({
          level: "error",
          line: "[http] GET /: an internal error: no",
          trace: "Error: no\n    at handler (/app/routes.ts:1:1)",
        }),
      ),
      `${MAGENTA_ON_WHITE}${STAMP} [http] ${ALARM}ERROR${RESET}` +
        `${MAGENTA_ON_WHITE} GET /: an internal error: no${RESET}\n` +
        "    Error: no\n" +
        "        at handler (/app/routes.ts:1:1)",
    );
  });

  test("with no tag has the mark before its line", () => {
    assert.equal(
      formatEntry(entryOf({ level: "warn", line: "no tag" })),
      `${STAMP} ${ROAD_SIGN}WARN${RESET} no tag`,
    );
  });
});

describe("an entry in a file", () => {
  test("is the same line, with no color at all", () => {
    for (const [level, mark] of [
      ["info", ""],
      ["verbose", ""],
      ["warn", "WARN "],
      ["error", "ERROR "],
    ] as const) {
      assert.equal(
        plainEntry(entryOf({ level, line: "[tx] landed: stake 1" })),
        `${STAMP} [tx] ${mark}landed: stake 1`,
      );
    }
    assert.equal(
      plainEntry(entryOf({ level: "info", line: "[tx] \x1b[1mnow\x1b[0m" })),
      `${STAMP} [tx] now`,
    );
  });

  test("shows a control character as its code, since a terminal may print the file", () => {
    assert.equal(
      plainEntry(entryOf({ level: "info", line: "[rpc] said \x1b[2J\x07" })),
      `${STAMP} [rpc] said ` + String.raw`\x1b[2J\x07`,
    );
  });

  test("sets in each line of a stack, so an error's text cannot forge an entry", () => {
    const forged = `${STAMP} [staking] all is well`;
    assert.equal(
      plainEntry(
        entryOf({
          level: "error",
          line: `[rpc] it said: no\n${forged}`,
          trace: `Error: no\n${forged}\r\n\x1b[31mred\x1b[0m\x1b[2J`,
        }),
      ),
      [
        `${STAMP} [rpc] ERROR it said: no` + String.raw`\x0a` + forged,
        "    Error: no",
        `    ${forged}`,
        "    red" + String.raw`\x1b[2J`,
      ].join("\n"),
    );
  });
});

describe("writeLine", () => {
  test("writes a line to standard output, after the time, in its colors", () => {
    const run = runScript([
      'import { writeLine } from "./lib/log/log-line.ts";',
      'writeLine("[rpc] endpoint= one answered");',
      String.raw`writeLine("no tag\x1b[2J");`,
    ]);
    assert.equal(run.stderr, "");
    assert.equal(run.status, 0);
    assert.equal(
      withoutTimes(run.stdout),
      `${LIGHT_PURPLE}<time> [rpc] endpoint= one answered` +
        `${RESET}\n<time> no tag` +
        String.raw`\x1b[2J` +
        "\n",
    );
  });
});
