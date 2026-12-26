/**
 * Tests of what the page does with an error that nothing caught
 * (`lib/ui/uncaught.ts`). An error of the page's own script is logged
 * with its stack, and the person is told. Script that is not the page's
 * runs there too, such as a wallet's: an error of its is logged as a
 * warning, and the person is told nothing. That holds too when the
 * page's script had called the wallet's, and so stands lower in the
 * error's stack.
 *
 * The browser's window is stood in for by an event target, to which each
 * test sends what a browser would send.
 *
 * @module
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, mock, test } from "node:test";
import { watchUncaught, type ErrorHost } from "../lib/ui/uncaught.ts";
import { pageLogged, type PageLine } from "./helpers/page-log.ts";

/** The address of the page's own script. */
const SCRIPT = "http://127.0.0.1:4747/app.js";

/** The address of a script that a wallet's extension puts in a page. */
const WALLET_SCRIPT = "chrome-extension://madeupid/inpage.js";

/** What a browser says of an error that a script threw. */
interface Thrown {
  readonly error?: unknown;
  readonly message: string;
  readonly filename: string;
}

/**
 * Makes an error with a stack from scripts, as Chrome writes one.
 *
 * @param message - What it says.
 * @param scripts - The scripts' addresses: the one that made the error
 *   first, then the one that had called it, and so on.
 * @returns The error.
 */
function errorFrom(message: string, ...scripts: ReadonlyArray<string>): Error {
  const error = new Error(message);
  const calls = scripts.map((script) => `\n    at draw (${script}:12:7)`);
  error.stack = `Error: ${message}${calls.join("")}`;
  return error;
}

describe("an error that nothing on the page caught", () => {
  let lines: ReadonlyArray<PageLine>;
  let host: EventTarget;
  let told: number;
  beforeEach(() => {
    lines = pageLogged();
    host = new EventTarget();
    told = 0;
    watchUncaught({
      host: host as unknown as ErrorHost,
      script: SCRIPT,
      tell: () => {
        told += 1;
      },
    });
  });
  afterEach(() => {
    mock.restoreAll();
  });

  const throws = (thrown: Thrown): void => {
    host.dispatchEvent(Object.assign(new Event("error"), thrown));
  };
  const fails = (reason: unknown): void => {
    host.dispatchEvent(
      Object.assign(new Event("unhandledrejection"), { reason }),
    );
  };

  test("is logged with its stack, and told to the person, when the page's script threw it", () => {
    const error = errorFrom("no such field", SCRIPT);
    throws({ error, message: "Uncaught Error", filename: SCRIPT });
    assert.equal(told, 1);
    assert.equal(lines.length, 1);
    assert.equal(lines[0]?.level, "error");
    assert.match(
      lines[0]?.line ?? "",
      /^\[page\] ERROR an error no one caught: no such field\n {4}Error: no such field\n/,
    );
  });

  test("is the page's own by its place, when what was thrown has no stack", () => {
    throws({ error: "stop", message: "Uncaught stop", filename: SCRIPT });
    assert.equal(told, 1);
    assert.equal(lines[0]?.level, "error");
  });

  test("is told of too when a promise of the page's failed and no one heard", () => {
    fails(errorFrom("the pool could not be drawn", SCRIPT));
    assert.equal(told, 1);
    assert.match(
      lines[0]?.line ?? "",
      /^\[page\] ERROR a failure no one heard: the pool could not be drawn\n/,
    );
  });

  test("is the page's own when it is behind an error of another script", () => {
    const cause = errorFrom("no such field", SCRIPT);
    fails(new Error("wrapped", { cause }));
    assert.equal(told, 1);
  });

  test("is the script's at the top of the stack, whichever called it", () => {
    fails(errorFrom("the wallet is locked", WALLET_SCRIPT, SCRIPT));
    throws({
      error: errorFrom("the wallet is locked", WALLET_SCRIPT, SCRIPT),
      message: "Uncaught Error",
      filename: WALLET_SCRIPT,
    });
    assert.deepEqual(
      [told, lines.map(({ level }) => level)],
      [0, ["warn", "warn"]],
    );
    fails(errorFrom("no such field", SCRIPT, WALLET_SCRIPT));
    assert.deepEqual([told, lines.at(-1)?.level], [1, "error"]);
  });

  test("is told by the first line of the stack that has an address", () => {
    const error = errorFrom("not a number", SCRIPT, WALLET_SCRIPT);
    error.stack = (error.stack ?? "").replace(
      "\n",
      "\n    at BigInt (<anonymous>)\n",
    );
    fails(error);
    assert.equal(told, 1);
  });

  test("is not the page's for an address in the error's words alone", () => {
    fails(errorFrom(`could not load ${SCRIPT}`, WALLET_SCRIPT));
    fails(new Error(`could not load ${SCRIPT}`));
    assert.equal(told, 0);
  });

  test("is told so from the stacks of Firefox and Safari too", () => {
    const stackOf = (...calls: ReadonlyArray<string>): Error => {
      const error = new Error("the wallet is locked");
      error.stack = `${calls.join("\n")}\n`;
      return error;
    };
    fails(stackOf(`sign@${WALLET_SCRIPT}:3:9`, `ask@${SCRIPT}:12:7`));
    assert.equal(told, 0);
    fails(stackOf("BigInt@[native code]", `draw@${SCRIPT}:12:7`));
    assert.equal(told, 1);
  });

  test("is a warning, and no more, when another script threw it", () => {
    const error = errorFrom("not connected", WALLET_SCRIPT);
    throws({ error, message: "Uncaught Error", filename: WALLET_SCRIPT });
    fails(error);
    assert.equal(told, 0);
    assert.deepEqual(
      lines.map(({ level, line }) => [level, line]),
      [
        [
          "warn",
          "[page] WARN outside the app's own script, an error no one " +
            "caught: not connected",
        ],
        [
          "warn",
          "[page] WARN outside the app's own script, a failure no one " +
            "heard: not connected",
        ],
      ],
    );
  });

  test("is a warning with the browser's words when it has no value, as the browser's own have none", () => {
    const message =
      "ResizeObserver loop completed with undelivered notifications.";
    throws({ error: null, message, filename: "http://127.0.0.1:4747/" });
    assert.equal(told, 0);
    assert.equal(
      lines[0]?.line,
      "[page] WARN outside the app's own script, an error no one caught: " +
        message,
    );
  });
});
