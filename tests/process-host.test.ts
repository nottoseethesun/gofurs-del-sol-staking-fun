/**
 * Tests of the process that a launcher runs in
 * (`lib/launcher/process-host.ts`): it starts Node with the arguments it
 * is given, hears how that ended, and passes a signal on to it. What a
 * launcher does with it is tested in `launcher.test.ts`.
 *
 * Each test starts a small program of its own, which writes nothing.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { Started } from "../lib/launcher/launch.ts";
import { processHost } from "../lib/launcher/process-host.ts";

/** How a program ended: its exit code, or the signal that ended it. */
type Ended = readonly [number | null, NodeJS.Signals | null];

/**
 * Waits for the end of a program.
 *
 * @param started - The program.
 * @returns How it ended.
 */
function endOf(started: Started): Promise<Ended> {
  return new Promise((resolve, reject) => {
    started.onExit((code, signal) => {
      resolve([code, signal]);
    });
    started.onError(reject);
  });
}

describe("the process a launcher runs in", () => {
  test("starts Node with the arguments it is given, and hears its exit code", async () => {
    const host = processHost();
    const program = "process.exit(Number(process.argv[1]))";
    const started = host.start(["--eval", program, "7"]);
    assert.deepEqual(await endOf(started), [7, null]);
  });

  test("passes a signal on to the program, and hears that it ended by it", async () => {
    const started = processHost().start(["--eval", "setInterval(() => {}, 9)"]);
    started.kill("SIGTERM");
    assert.deepEqual(await endOf(started), [null, "SIGTERM"]);
  });

  test("hears a signal until it is told not to", () => {
    const host = processHost();
    const before = process.listenerCount("SIGHUP");
    const listener = (): void => undefined;
    host.on("SIGHUP", listener);
    assert.equal(process.listenerCount("SIGHUP"), before + 1);
    host.off("SIGHUP", listener);
    assert.equal(process.listenerCount("SIGHUP"), before);
  });

  test("says which system it is on, and whether a person can type", () => {
    const { windows, interactive } = processHost();
    assert.equal(windows, process.platform === "win32");
    assert.equal(interactive, process.stdin.isTTY === true);
  });
});
