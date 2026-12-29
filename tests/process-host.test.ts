/**
 * Tests of the process that a launcher runs in
 * (`lib/launcher/process-host.ts`): it starts Node with the arguments it
 * is given, hears how that ended, and passes a signal on to it. Through a
 * channel, it can tell the program that the client was built again
 * (`lib/launcher/client-built.ts`). What a launcher does with it is tested
 * in `launcher.test.ts`.
 *
 * Each test starts a small program of its own, which writes nothing.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  onClientBuilt,
  tellClientBuilt,
} from "../lib/launcher/client-built.ts";
import type { Started } from "../lib/launcher/launch.ts";
import { processHost, startWithChannel } from "../lib/launcher/process-host.ts";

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

describe("a program that is started with a channel", () => {
  /**
   * Writes a program that listens as the app does.
   *
   * @param rest - What else it does.
   * @returns Node's arguments.
   */
  const listening = (rest: string): ReadonlyArray<string> => [
    "--import",
    "tsx",
    "--input-type=module",
    "--eval",
    'import { onClientBuilt } from "./lib/launcher/client-built.ts";' +
      `let heard = 0; ${rest}`,
  ];

  test("is told that the client was built again, each time, also before it listens", async () => {
    const started = startWithChannel(
      listening(
        "onClientBuilt(process, () => { heard += 1; });" +
          "const waits = setInterval(() => {" +
          "  if (heard === 2) { clearInterval(waits); process.exitCode = 42; }" +
          "}, 5);",
      ),
    );
    tellClientBuilt(started);
    tellClientBuilt(started);
    assert.deepEqual(await endOf(started), [42, null]);
  });

  test("ends by itself all the same once it has nothing more to do, and gets a signal like any other", async () => {
    const idle = startWithChannel(
      listening("onClientBuilt(process, () => undefined);"),
    );
    assert.deepEqual(await endOf(idle), [0, null]);
    const busy = startWithChannel(["--eval", "setInterval(() => {}, 9)"]);
    busy.kill("SIGTERM");
    assert.deepEqual(await endOf(busy), [null, "SIGTERM"]);
  });

  test("hears nothing once it has ended, and whoever tells it is not failed by that", async () => {
    const started = startWithChannel(["--eval", "0"]);
    assert.deepEqual(await endOf(started), [0, null]);
    tellClientBuilt(started);
  });

  test("takes no other word for that one, and an app without a channel hears none", () => {
    const listeners: Array<(word: unknown) => void> = [];
    let heard = 0;
    onClientBuilt(
      {
        on: (event, listener) => {
          assert.equal(event, "message");
          listeners.push(listener);
        },
      },
      () => {
        heard += 1;
      },
    );
    const [listener, ...others] = listeners;
    assert.deepEqual(others, []);
    for (const word of ["", "client", { word: "client built" }, null, 1]) {
      listener?.(word);
    }
    assert.equal(heard, 0);
    tellClientBuilt({ send: (word) => listener?.(word) });
    assert.equal(heard, 1);
  });
});
