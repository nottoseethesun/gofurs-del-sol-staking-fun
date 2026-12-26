/**
 * Test helper: what the page logs, for the tests of page code.
 *
 * Page code logs to its browser's console, through
 * `lib/ui/page-log.ts`. In a test that console is Node's own, and its
 * lines would be printed among the results. So a stand-in takes the
 * place of its methods, and keeps each line. A test can then read what
 * was logged, such as a failure the page says nothing else of.
 *
 * @module
 */
import assert from "node:assert/strict";
import { mock } from "node:test";
import { APP_PACKAGE } from "../../lib/app-name.ts";

/** The console's levels, as the page uses them. */
const LEVELS = ["debug", "error", "log", "warn"] as const;

/** One line of the page's log, as the console was given it. */
export interface PageLine {
  /** The console's level. */
  readonly level: (typeof LEVELS)[number];
  /**
   * The line after the app's name and the time, from its tag on, with
   * the stack below it, if any.
   */
  readonly line: string;
  /** What the console was called with: a format, then its values. */
  readonly parts: ReadonlyArray<unknown>;
}

/** What each line begins with: the app's name. */
const NAME = `[${APP_PACKAGE}] `;

/** What follows it, before the line's tag: the time. */
const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z /;

/**
 * Reads a line as the console would show it.
 *
 * @param parts - What the console was called with.
 * @returns The line, from its tag on.
 */
function lineIn(parts: ReadonlyArray<unknown>): string {
  const text = String(parts.at(-1));
  assert.ok(text.startsWith(NAME), text);
  const line = text.slice(NAME.length);
  assert.match(line, TIME);
  return line.replace(TIME, "");
}

/**
 * Keeps what the page logs, and prints none of it.
 *
 * A test file that uses it restores the console after each test
 * (`mock.restoreAll()` of `node:test`).
 *
 * @returns The lines, in order. More join them as the page logs.
 */
export function pageLogged(): ReadonlyArray<PageLine> {
  const lines: Array<PageLine> = [];
  for (const level of LEVELS) {
    /*-
     *  TEST-ONLY global swap: the page's log writes to the browser's
     *  console itself, and takes none from its caller, so there is no
     *  seam for it. Restored pristine by the `afterEach` of the test
     *  file.
     */
    mock.method(console, level, (...parts: ReadonlyArray<unknown>) => {
      lines.push({ level, line: lineIn(parts), parts });
    });
  }
  return lines;
}

/**
 * Lists what the page logged of trouble.
 *
 * @param lines - What the page logged.
 * @returns Each warning's and each error's line, without a stack.
 */
export function troubleIn(
  lines: ReadonlyArray<PageLine>,
): ReadonlyArray<string> {
  return lines
    .filter(({ level }) => level === "warn" || level === "error")
    .map(({ line }) => line.split("\n", 1).join(""));
}
