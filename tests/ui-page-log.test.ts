/**
 * Tests of the page's own log (`lib/ui/page-log.ts`): each level at the
 * console's own, a line's shape, which is the server's after the app's
 * name, the colors of each category, which are those of LP Ranger's
 * page, and an error's stack below its line. A web address of someone
 * else's ends with its host, and the page's own is left whole.
 *
 * The browser's console is stood in for (`helpers/page-log.ts`), so
 * nothing is printed. What each part of the page logs is tested with
 * that part.
 *
 * @module
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, mock, test } from "node:test";
import type { LogEntry, LogLevel } from "../lib/log/log.ts";
import { PAGE_COLORS, consoleParts, pageLog } from "../lib/ui/page-log.ts";
import { pageLogged, type PageLine } from "./helpers/page-log.ts";
import { withLocation } from "./helpers/ui-navigator.ts";

/** The time the entries of these tests are from. */
const TIME = new Date("2026-12-26T06:00:00.000Z");

/** What a line of that time begins with. */
const START = "[gofurs-del-sol-staking-fun] 2026-12-26T06:00:00.000Z";

/** What a category with a background has besides its two colors. */
const BOX = "padding:1px 4px;border-radius:2px";

/*- The colors of LP Ranger's page log, written here once more by hand.
    So this file pins them apart from `lib/log/colors.ts`. */
const STYLES: ReadonlyArray<readonly [string, string]> = [
  ["page", `color:#D3D3D3;background:#000000;${BOX}`],
  ["overview", `color:#77DDFF;background:#111122;${BOX}`],
  ["tx", `color:#00FF00;background:#001122;${BOX}`],
  ["wallet", `color:#00FFFF;background:#001133;${BOX}`],
  ["history", "color:#00CCFF"],
  ["stored", "color:#CCFF88"],
  ["stats", `color:#FFAA00;background:#331100;${BOX}`],
  ["rpc", "color:#CC88FF"],
  ["prices", "color:#CC88FF"],
  ["updates", "color:#CC88FF"],
  ["calendar", "color:#CC88FF"],
];

/**
 * Makes an entry of the log.
 *
 * @param line - Its line.
 * @param level - Its level.
 * @returns The entry, written at {@link TIME}, with no stack.
 */
function entryOf(line: string, level: LogLevel = "info"): LogEntry {
  return { level, line, time: TIME, trace: null };
}

describe("a line for the browser's console", () => {
  test("is the app's name, then the line as the app's log file has it", () => {
    assert.deepEqual(consoleParts(entryOf("[api] GET /api/app")), [
      "%s",
      `${START} [api] GET /api/app`,
    ]);
  });

  test("is in its category's colors, as LP Ranger's page has them", () => {
    for (const [category, style] of STYLES) {
      for (const level of ["info", "verbose"] as const) {
        assert.deepEqual(
          consoleParts(entryOf(`[${category}] done`, level)),
          ["%c%s", style, `${START} [${category}] done`],
          `${category}, ${level}`,
        );
      }
    }
    assert.deepEqual(
      Object.keys(PAGE_COLORS).sort(),
      STYLES.map(([category]) => category).sort(),
      "no category is left out here",
    );
  });

  test("has the browser's own colors when it tells of trouble, and the word that marks it", () => {
    for (const [level, word] of [
      ["warn", "WARN"],
      ["error", "ERROR"],
    ] as const) {
      assert.deepEqual(consoleParts(entryOf("[tx] not sent", level)), [
        "%s",
        `${START} [tx] ${word} not sent`,
      ]);
    }
  });

  test("has no colors under a tag that has none, a name every object has, or no tag", () => {
    for (const line of ["[stake] done", "[constructor] done", "done"]) {
      assert.deepEqual(consoleParts(entryOf(line)), ["%s", `${START} ${line}`]);
    }
  });

  test("is handed over as a value, so that a percent sign in it formats nothing", () => {
    const [format, text] = consoleParts(entryOf("[stake] 5%c of 7%s"));
    assert.equal(format, "%s");
    assert.equal(text, `${START} [stake] 5%c of 7%s`);
  });

  test("shows a control character from outside as its code, and no color code", () => {
    assert.deepEqual(consoleParts(entryOf("[api] a\nb\x07 \x1b[31mc")), [
      "%s",
      `${START} [api] a\\x0ab\\x07 c`,
    ]);
  });
});

describe("the page's log", () => {
  let lines: ReadonlyArray<PageLine>;
  beforeEach(() => {
    lines = pageLogged();
  });
  afterEach(() => {
    mock.restoreAll();
  });

  test("writes each level at the console's own, the small steps where a browser hides them", () => {
    pageLog.info("[page] opened");
    pageLog.verbose("[api] one request");
    pageLog.warn("[tx] not sent");
    pageLog.error("[page] a fault");
    assert.deepEqual(
      lines.map(({ level, line }) => [level, line]),
      [
        ["log", "[page] opened"],
        ["debug", "[api] one request"],
        ["warn", "[tx] WARN not sent"],
        ["error", "[page] ERROR a fault"],
      ],
    );
  });

  test("puts the stack of what was thrown, and of its cause, below the line", () => {
    const cause = new TypeError("no such field");
    const thrown = new Error("the pool could not be drawn", { cause });
    pageLog.error("[overview] could not draw", thrown);
    const [first, ...below] = (lines[0]?.line ?? "").split("\n");
    assert.equal(first, "[overview] ERROR could not draw");
    assert.equal(below[0], "    Error: the pool could not be drawn");
    assert.ok(below.includes("    caused by: TypeError: no such field"));
  });

  test("ends a web address with its host, where a person's key can stand", () => {
    pageLog.warn("[rpc] https://rpc.example.invalid/v2/a-key?b=c was slow");
    assert.equal(
      lines[0]?.line,
      "[rpc] WARN https://rpc.example.invalid/… was slow",
    );
  });

  test("leaves the page's own address whole, so that a stack leads to its lines", () => {
    const own = "http://127.0.0.1:4747";
    withLocation({ origin: own }, () => {
      pageLog.info(`[page] at ${own}/app.js:12:7, at https://a.invalid/b.js:3`);
    });
    assert.equal(
      lines[0]?.line,
      `[page] at ${own}/app.js:12:7, at https://a.invalid/…`,
    );
  });
});
