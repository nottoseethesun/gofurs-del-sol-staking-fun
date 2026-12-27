/**
 * Tests of what a start of the app does that finds a copy of it running
 * (`deferTo` in `lib/launcher/one-copy.ts`): it says so in the log, opens
 * that copy's page when the page was asked for, as the desktop icon
 * does, and gives the exit code that the icon's window goes by.
 *
 * No browser is started. How a copy is found is tested in
 * `one-copy.test.ts`.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  NOT_OPENED,
  deferTo,
  type CopiedApp,
  type RunningCopy,
} from "../lib/launcher/one-copy.ts";
import type { BrowserStart } from "../lib/launcher/open-page.ts";
import { levelsInto, noLog, type KeptLine } from "./helpers/base-log.ts";

/** This start of the app. */
const APP: CopiedApp = { name: "The App", tag: "app", pid: 5678 };

/** The copy that runs, as this start found it. */
const COPY: RunningCopy = {
  address: "http://127.0.0.1:5050",
  record: {
    pid: 1234,
    host: "127.0.0.1",
    port: 5050,
    since: "2026-12-26T08:00:00.000Z",
  },
};

/**
 * Makes what opens the browser, once it has ended.
 *
 * @param exitCode - The code it ended with.
 * @returns The program that was started.
 */
function opener(exitCode: number | null): BrowserStart {
  return { exitCode, signalCode: null, once: () => undefined };
}

describe("a start that finds a copy running", () => {
  test("says in the log which copy runs and which start ends, and where the page is", async () => {
    const lines: Array<KeptLine> = [];
    assert.equal(await deferTo(COPY, APP, null, levelsInto(lines)), 0);
    assert.deepEqual(lines, [
      {
        level: "info",
        line:
          "[app] The App runs already, at http://127.0.0.1:5050, as process " +
          "1234 since 2026-12-26T08:00:00.000Z. One copy runs at a time, so " +
          "this start, process 5678, ends here.",
      },
      {
        level: "info",
        line: "[app] open http://127.0.0.1:5050 in your browser to see the app",
      },
    ]);
  });

  test("says what it knows of a copy that has no record", async () => {
    const lines: Array<KeptLine> = [];
    await deferTo({ ...COPY, record: null }, APP, null, levelsInto(lines));
    assert.equal(
      lines[0]?.line,
      "[app] The App runs already, at http://127.0.0.1:5050. One copy runs " +
        "at a time, so this start, process 5678, ends here.",
    );
  });

  test("opens that copy's page when the page was asked for, as by the icon", async () => {
    const lines: Array<KeptLine> = [];
    const opened: Array<string> = [];
    const open = async (address: string): Promise<BrowserStart> => {
      opened.push(address);
      return opener(0);
    };
    assert.equal(await deferTo(COPY, APP, open, levelsInto(lines)), 0);
    assert.deepEqual(opened, ["http://127.0.0.1:5050"]);
    assert.equal(lines.length, 2);
    assert.match(lines[0]?.line ?? "", / runs already, at .* ends here\.$/);
    assert.match(
      lines[1]?.line ?? "",
      /^\[app\] opening http:\/\/127\.0\.0\.1:5050 in your default browser\./,
    );
  });

  test("fails when the page did not open, so that the icon's window stays and says why", async () => {
    const lines: Array<KeptLine> = [];
    const log = levelsInto(lines);
    assert.equal(await deferTo(COPY, APP, async () => opener(3), log), 1);
    assert.equal(NOT_OPENED, 1);
    assert.equal(lines.at(-1)?.level, "warn");
    assert.match(
      lines.at(-1)?.line ?? "",
      /Open http:\/\/127\.0\.0\.1:5050 in it yourself\.$/,
    );
  });

  test("does not wait for a browser that stays open", async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const deferring = deferTo(COPY, APP, async () => opener(null), noLog());
    for (let turn = 0; turn < 10; turn += 1) {
      await Promise.resolve();
    }
    t.mock.timers.tick(5_000);
    assert.equal(await deferring, 0);
  });
});
