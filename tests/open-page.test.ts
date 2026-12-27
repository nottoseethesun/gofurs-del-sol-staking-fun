/**
 * Tests of the opening of the app's page in the default browser
 * (`lib/launcher/open-page.ts`): that the log says which address opens,
 * and, when it does not open, why, and what to do. No browser is
 * started.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { openPage, type BrowserStart } from "../lib/launcher/open-page.ts";
import { levelsInto, type KeptLine } from "./helpers/base-log.ts";

/** The page's address. */
const ADDRESS = "http://127.0.0.1:4747";

/** What the log says as the page opens. */
const OPENING: KeptLine = {
  level: "info",
  line:
    `[app] opening ${ADDRESS} in your default browser. If your wallet is in ` +
    "another browser, open that address there.",
};

/**
 * Writes what the log says when the browser did not open.
 *
 * @param why - Why it did not.
 * @returns The line.
 */
function notOpened(why: string): KeptLine {
  return {
    level: "warn",
    line:
      `[app] the browser did not open by itself (${why}). Open ${ADDRESS} ` +
      "in it yourself.",
  };
}

/** What opens the browser, and how a test ends it. */
interface Opener {
  readonly start: BrowserStart;
  readonly end: (code: number | null, signal: NodeJS.Signals | null) => void;
}

/**
 * Makes what opens the browser, still running.
 *
 * @returns The program that was started, and the test's way to end it.
 */
function opener(): Opener {
  let hear: Opener["end"] = () => undefined;
  return {
    start: {
      exitCode: null,
      signalCode: null,
      once: (_event, listener) => {
        hear = listener;
      },
    },
    end: (code, signal) => {
      hear(code, signal);
    },
  };
}

/** Lets what was awaited go on. */
async function turns(): Promise<void> {
  for (let turn = 0; turn < 5; turn += 1) {
    await Promise.resolve();
  }
}

describe("the app's page in the default browser", () => {
  test("opens at its address, which the log names first", async () => {
    const lines: Array<KeptLine> = [];
    const opened: Array<string> = [];
    const browser = opener();
    const opening = openPage(
      ADDRESS,
      async (address) => {
        assert.deepEqual(lines, [OPENING]);
        opened.push(address);
        return browser.start;
      },
      levelsInto(lines),
      "app",
    );
    await turns();
    browser.end(0, null);
    assert.equal(await opening, true);
    assert.deepEqual(opened, [ADDRESS]);
    assert.deepEqual(lines, [OPENING]);
  });

  test("did not open when what opens it fails or is ended: the log says why, and what to do", async () => {
    for (const [code, signal, why] of [
      [3, null, "what opens it gave exit code 3"],
      [null, "SIGKILL", "what opens it was ended by SIGKILL"],
      [null, null, "what opens it was ended by the system"],
    ] as const) {
      const lines: Array<KeptLine> = [];
      const browser = opener();
      const opening = openPage(
        ADDRESS,
        async () => browser.start,
        levelsInto(lines),
        "app",
      );
      await turns();
      browser.end(code, signal);
      assert.equal(await opening, false, why);
      assert.deepEqual(lines, [OPENING, notOpened(why)]);
    }
  });

  test("is judged at once by what ended before it could be heard, as on Windows", async () => {
    for (const [exitCode, signalCode, opened] of [
      [0, null, true],
      [1, null, false],
      [null, "SIGTERM", false],
    ] as const) {
      const lines: Array<KeptLine> = [];
      const start: BrowserStart = {
        exitCode,
        signalCode,
        once: () => assert.fail("it has ended already"),
      };
      assert.equal(
        await openPage(ADDRESS, async () => start, levelsInto(lines), "app"),
        opened,
      );
      assert.equal(lines.length, opened ? 1 : 2);
    }
  });

  test("did not open when there is nothing to open it with", async () => {
    const lines: Array<KeptLine> = [];
    const opened = await openPage(
      ADDRESS,
      async () => {
        throw new Error("spawn xdg-open ENOENT");
      },
      levelsInto(lines),
      "app",
    );
    assert.equal(opened, false);
    assert.deepEqual(lines, [OPENING, notOpened("spawn xdg-open ENOENT")]);
  });
});
