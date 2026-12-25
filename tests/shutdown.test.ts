/**
 * Tests for graceful shutdown (`lib/shutdown.ts`). The first Ctrl+C, or
 * SIGTERM, starts a program's orderly shutdown. A second quits at once.
 * Work that must not be cut short finishes first. An app's shutdown
 * runs its steps in order, and answers the exit code.
 *
 * Signals go to a stand-in host, never to the test runner itself, and
 * an exit is recorded, never carried out. One test uses the process as
 * the host: it counts the process's listeners, and sends no signal.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  STOP_SIGNALS,
  exitCodeFor,
  finishFirst,
  shutDownInOrder,
  watchForShutdown,
  type ShutdownStep,
} from "../lib/shutdown.ts";
import { fakeSignalHost } from "./helpers/base-signal-host.ts";
import { settle } from "./helpers/fake-clock.ts";

/** The exit code a shell reports for a program Ctrl+C stopped: 128 + 2. */
const CTRL_C_EXIT = 130;

/** The exit code a shell reports for a program SIGTERM stopped: 128 + 15. */
const SIGTERM_EXIT = 143;

/**
 * Counts the process's own listeners for each stop signal.
 *
 * @returns The count for SIGINT, then the count for SIGTERM.
 */
function processListeners(): ReadonlyArray<number> {
  return [process.listenerCount("SIGINT"), process.listenerCount("SIGTERM")];
}

describe("exitCodeFor", () => {
  test("a signal's exit code is 128 plus its number, as a shell reports it", () => {
    assert.equal(exitCodeFor("SIGINT"), CTRL_C_EXIT);
    assert.equal(exitCodeFor("SIGTERM"), SIGTERM_EXIT);
  });

  test("the signals that ask a program to stop are Ctrl+C's and SIGTERM", () => {
    assert.deepEqual(STOP_SIGNALS, ["SIGINT", "SIGTERM"]);
  });
});

describe("watchForShutdown", () => {
  test("the first Ctrl+C starts the shutdown, once, and says how to quit at once", () => {
    const { host, send, exits } = fakeSignalHost();
    const begun: Array<NodeJS.Signals> = [];
    const lines: Array<string> = [];
    const watch = watchForShutdown(
      (signal) => begun.push(signal),
      (line) => lines.push(line),
      "staking",
      host,
    );
    assert.equal(watch.asked(), false);
    send("SIGINT");
    assert.equal(watch.asked(), true);
    assert.deepEqual(begun, ["SIGINT"]);
    assert.deepEqual(exits, []);
    assert.deepEqual(lines, [
      "[staking] Ctrl+C: shutting down. Press Ctrl+C again to quit at once.",
    ]);
  });

  test("a first SIGTERM starts the shutdown too, with no hint for a person", () => {
    const { host, send, exits } = fakeSignalHost();
    const begun: Array<NodeJS.Signals> = [];
    const lines: Array<string> = [];
    const watch = watchForShutdown(
      (signal) => begun.push(signal),
      (line) => lines.push(line),
      "staking",
      host,
    );
    send("SIGTERM");
    assert.equal(watch.asked(), true);
    assert.deepEqual(begun, ["SIGTERM"]);
    assert.deepEqual(exits, []);
    assert.deepEqual(lines, ["[staking] SIGTERM: shutting down."]);
  });

  test("a second signal quits at once, with that signal's exit code", () => {
    const { host, send, exits } = fakeSignalHost();
    const begun: Array<NodeJS.Signals> = [];
    const lines: Array<string> = [];
    watchForShutdown(
      (signal) => begun.push(signal),
      (line) => lines.push(line),
      "staking",
      host,
    );
    send("SIGTERM");
    send("SIGINT");
    assert.deepEqual(begun, ["SIGTERM"]);
    assert.deepEqual(exits, [CTRL_C_EXIT]);
    assert.deepEqual(lines, [
      "[staking] SIGTERM: shutting down.",
      "[staking] Ctrl+C again: quitting at once",
    ]);
  });

  test("a SIGTERM after a Ctrl+C quits at once as SIGTERM", () => {
    const { host, send, exits } = fakeSignalHost();
    const lines: Array<string> = [];
    let begun = 0;
    watchForShutdown(
      () => {
        begun += 1;
      },
      (line) => lines.push(line),
      "spec",
      host,
    );
    send("SIGINT");
    send("SIGTERM");
    assert.equal(begun, 1);
    assert.deepEqual(exits, [SIGTERM_EXIT]);
    assert.equal(lines.at(-1), "[spec] SIGTERM again: quitting at once");
  });

  test("it listens for the two stop signals, and for none once disposed", () => {
    const { host, send, exits, listening } = fakeSignalHost();
    let begun = 0;
    const watch = watchForShutdown(
      () => {
        begun += 1;
      },
      () => undefined,
      "staking",
      host,
    );
    assert.equal(listening(), 2);
    watch.dispose();
    assert.equal(listening(), 0);
    send("SIGINT");
    send("SIGTERM");
    assert.equal(begun, 0);
    assert.equal(watch.asked(), false);
    assert.deepEqual(exits, []);
  });

  test("with no host given, it listens on the process itself, until disposed", () => {
    const before = processListeners();
    const watch = watchForShutdown(
      () => undefined,
      () => undefined,
      "staking",
    );
    try {
      assert.deepEqual(
        processListeners(),
        before.map((count) => count + 1),
      );
    } finally {
      watch.dispose();
    }
    assert.deepEqual(processListeners(), before);
  });
});

describe("finishFirst", () => {
  test("the first Ctrl+C lets the work finish, then exits as Ctrl+C", async () => {
    const { host, send, exits } = fakeSignalHost();
    const lines: Array<string> = [];
    let finished = false;
    const code = await finishFirst(
      async () => {
        send("SIGINT");
        await settle();
        finished = true;
        return 0;
      },
      (line) => lines.push(line),
      "build",
      host,
    );
    assert.equal(finished, true);
    assert.equal(code, CTRL_C_EXIT);
    assert.deepEqual(exits, []);
    assert.deepEqual(lines, [
      "[build] Ctrl+C: shutting down. Press Ctrl+C again to quit at once.",
      "[build] finishing first, so nothing is left half-done",
    ]);
  });

  test("work that succeeds after a SIGTERM exits as SIGTERM", async () => {
    const { host, send } = fakeSignalHost();
    const code = await finishFirst(
      () => {
        send("SIGTERM");
        return Promise.resolve(0);
      },
      () => undefined,
      "build",
      host,
    );
    assert.equal(code, SIGTERM_EXIT);
  });

  test("failed work keeps its own code, signal or not", async () => {
    const { host, send } = fakeSignalHost();
    const interrupted = await finishFirst(
      () => {
        send("SIGTERM");
        return Promise.resolve(2);
      },
      () => undefined,
      "build",
      host,
    );
    const alone = await finishFirst(
      () => Promise.resolve(3),
      () => undefined,
      "build",
      host,
    );
    assert.equal(interrupted, 2);
    assert.equal(alone, 3);
  });

  test("a second signal quits at once, though the work is not done", async () => {
    const { host, send, exits } = fakeSignalHost();
    const lines: Array<string> = [];
    await finishFirst(
      () => {
        send("SIGINT");
        send("SIGINT");
        return Promise.resolve(0);
      },
      (line) => lines.push(line),
      "build",
      host,
    );
    assert.deepEqual(exits, [CTRL_C_EXIT]);
    assert.equal(lines.at(-1), "[build] Ctrl+C again: quitting at once");
  });

  test("with no signal, it answers the work's code and says nothing", async () => {
    const { host, exits } = fakeSignalHost();
    const lines: Array<string> = [];
    const code = await finishFirst(
      () => Promise.resolve(0),
      (line) => lines.push(line),
      "build",
      host,
    );
    assert.equal(code, 0);
    assert.deepEqual(lines, []);
    assert.deepEqual(exits, []);
  });

  test("it watches while the work runs, and stops once the work is done", async () => {
    const { host, send, exits, listening } = fakeSignalHost();
    const lines: Array<string> = [];
    let during = -1;
    await finishFirst(
      () => {
        during = listening();
        return Promise.resolve(0);
      },
      (line) => lines.push(line),
      "build",
      host,
    );
    assert.equal(during, 2);
    assert.equal(listening(), 0);
    send("SIGINT");
    assert.deepEqual(lines, []);
    assert.deepEqual(exits, []);
  });

  test("work that throws stops the watch too, and its error comes through", async () => {
    const { host, listening } = fakeSignalHost();
    await assert.rejects(
      finishFirst(
        () => Promise.reject(new Error("the disk is full")),
        () => undefined,
        "build",
        host,
      ),
      /^Error: the disk is full$/,
    );
    assert.equal(listening(), 0);
  });
});

describe("shutDownInOrder", () => {
  test("runs the steps in order, each to its end before the next begins", async () => {
    const events: Array<string> = [];
    const step = (name: string): ShutdownStep => [
      name,
      async () => {
        events.push(`${name} begins`);
        await settle();
        events.push(`${name} ends`);
      },
    ];
    await shutDownInOrder(
      "SIGINT",
      [step("the server"), step("the tracker"), step("the decider")],
      () => undefined,
      "staking",
    );
    assert.deepEqual(events, [
      "the server begins",
      "the server ends",
      "the tracker begins",
      "the tracker ends",
      "the decider begins",
      "the decider ends",
    ]);
  });

  test("says that it takes no new requests, then that it is shut down", async () => {
    const lines: Array<string> = [];
    await shutDownInOrder(
      "SIGINT",
      [["the server", () => Promise.resolve()]],
      (line) => lines.push(line),
      "staking",
    );
    assert.deepEqual(lines, [
      "[staking] taking no new requests; finishing those in flight",
      "[staking] shut down",
    ]);
  });

  test("answers the signal's exit code when every step succeeds", async () => {
    const quiet = (): undefined => undefined;
    const steps: ReadonlyArray<ShutdownStep> = [
      ["the server", () => Promise.resolve()],
    ];
    assert.equal(
      await shutDownInOrder("SIGINT", steps, quiet, "staking"),
      CTRL_C_EXIT,
    );
    assert.equal(
      await shutDownInOrder("SIGTERM", steps, quiet, "staking"),
      SIGTERM_EXIT,
    );
    assert.equal(
      await shutDownInOrder("SIGTERM", [], quiet, "staking"),
      SIGTERM_EXIT,
    );
  });

  test("logs a step that fails, runs the rest, and answers 1", async () => {
    const ran: Array<string> = [];
    const lines: Array<string> = [];
    const step = (name: string, fails = false): ShutdownStep => [
      `the ${name}`,
      () => {
        ran.push(name);
        return fails
          ? Promise.reject(new Error(`the ${name} would not close`))
          : Promise.resolve();
      },
    ];
    const code = await shutDownInOrder(
      "SIGTERM",
      [step("server"), step("tracker", true), step("decider")],
      (line) => lines.push(line),
      "staking",
    );
    assert.deepEqual(ran, ["server", "tracker", "decider"]);
    assert.equal(code, 1);
    assert.deepEqual(lines, [
      "[staking] taking no new requests; finishing those in flight",
      "[staking] shutting down, the tracker failed: the tracker would not close",
      "[staking] shut down",
    ]);
  });

  test("a step that throws before it waits is logged like any failure", async () => {
    const lines: Array<string> = [];
    const code = await shutDownInOrder(
      "SIGINT",
      [
        [
          "the server",
          () => {
            throw new Error("it was never started");
          },
        ],
      ],
      (line) => lines.push(line),
      "staking",
    );
    assert.equal(code, 1);
    assert.equal(
      lines[1],
      "[staking] shutting down, the server failed: it was never started",
    );
  });
});
