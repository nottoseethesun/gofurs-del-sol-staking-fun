/**
 * Tests for graceful shutdown (`lib/shutdown.ts`). The first Ctrl+C, or
 * SIGTERM, starts a program's orderly shutdown, and so does its window
 * when it is closed. A second Ctrl+C or SIGTERM quits at once, and a
 * closed window never counts as either. Work that must not be cut short
 * finishes first. An app's shutdown runs its steps in order, and
 * answers the exit code. Signals that come together are one request.
 *
 * Signals go to a stand-in host, never to the test runner itself, and
 * an exit is recorded, never carried out. One test uses the process as
 * the host: it counts the process's listeners, and sends no signal. A
 * program whose lines are lost is also tried for real, in
 * `shutdown-lost-lines.test.ts`.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  SAME_REQUEST_MS,
  STOP_SIGNALS,
  exitCodeFor,
  finishFirst,
  shutDownInOrder,
  watchForShutdown,
  type ShutdownStep,
} from "../lib/shutdown.ts";
import { logInto, noLog } from "./helpers/base-log.ts";
import { fakeSignalHost } from "./helpers/base-signal-host.ts";
import { settle } from "./helpers/fake-clock.ts";

/** The exit code a shell reports for a program Ctrl+C stopped: 128 + 2. */
const CTRL_C_EXIT = 130;

/** The exit code a shell reports for a program SIGTERM stopped: 128 + 15. */
const SIGTERM_EXIT = 143;

/** The exit code of a program whose window was closed: 128 + 1. */
const CLOSED_EXIT = 129;

/**
 * Counts the process's own listeners for each stop signal, and for a
 * line that cannot be written.
 *
 * @returns The counts for SIGINT, SIGTERM and SIGHUP, then those of the
 *   standard output and the standard error.
 */
function processListeners(): ReadonlyArray<number> {
  return [
    process.listenerCount("SIGINT"),
    process.listenerCount("SIGTERM"),
    process.listenerCount("SIGHUP"),
    process.stdout.listenerCount("error"),
    process.stderr.listenerCount("error"),
  ];
}

describe("exitCodeFor", () => {
  test("a signal's exit code is 128 plus its number, as a shell reports it", () => {
    assert.equal(exitCodeFor("SIGINT"), CTRL_C_EXIT);
    assert.equal(exitCodeFor("SIGTERM"), SIGTERM_EXIT);
    assert.equal(exitCodeFor("SIGHUP"), CLOSED_EXIT);
  });

  test("the signals that ask a program to stop are Ctrl+C's, SIGTERM and a closed window's", () => {
    assert.deepEqual(STOP_SIGNALS, ["SIGINT", "SIGTERM", "SIGHUP"]);
  });
});

describe("watchForShutdown", () => {
  test("the first Ctrl+C starts the shutdown, once, and says how to quit at once", () => {
    const { host, send, exits } = fakeSignalHost();
    const begun: Array<NodeJS.Signals> = [];
    const lines: Array<string> = [];
    const watch = watchForShutdown(
      (signal) => begun.push(signal),
      logInto(lines),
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
      logInto(lines),
      "staking",
      host,
    );
    send("SIGTERM");
    assert.equal(watch.asked(), true);
    assert.deepEqual(begun, ["SIGTERM"]);
    assert.deepEqual(exits, []);
    assert.deepEqual(lines, ["[staking] SIGTERM: shutting down."]);
  });

  test("signals that come together are one request, whichever they are and in whichever order", () => {
    for (const first of STOP_SIGNALS) {
      for (const second of STOP_SIGNALS) {
        const { host, send, pass, exits } = fakeSignalHost();
        const begun: Array<NodeJS.Signals> = [];
        const lines: Array<string> = [];
        watchForShutdown(
          (signal) => begun.push(signal),
          logInto(lines),
          "staking",
          host,
        );
        send(first);
        pass(SAME_REQUEST_MS - 1);
        send(second);
        const which = `${first}, then ${second}`;
        assert.deepEqual(begun, [first], which);
        assert.deepEqual(exits, [], which);
        assert.equal(lines.length, 1, which);
      }
    }
  });

  test("a second signal quits at once, with that signal's exit code", () => {
    const { host, send, pass, exits } = fakeSignalHost();
    const begun: Array<NodeJS.Signals> = [];
    const lines: Array<string> = [];
    watchForShutdown(
      (signal) => begun.push(signal),
      logInto(lines),
      "staking",
      host,
    );
    send("SIGTERM");
    pass(SAME_REQUEST_MS);
    send("SIGINT");
    assert.deepEqual(begun, ["SIGTERM"]);
    assert.deepEqual(exits, [CTRL_C_EXIT]);
    assert.deepEqual(lines, [
      "[staking] SIGTERM: shutting down.",
      "[staking] Ctrl+C again: quitting at once",
    ]);
  });

  test("a SIGTERM after a Ctrl+C quits at once as SIGTERM", () => {
    const { host, send, pass, exits } = fakeSignalHost();
    const lines: Array<string> = [];
    let begun = 0;
    watchForShutdown(
      () => {
        begun += 1;
      },
      logInto(lines),
      "spec",
      host,
    );
    send("SIGINT");
    pass(SAME_REQUEST_MS);
    send("SIGTERM");
    assert.equal(begun, 1);
    assert.deepEqual(exits, [SIGTERM_EXIT]);
    assert.equal(lines.at(-1), "[spec] SIGTERM again: quitting at once");
  });

  test("a closed window starts the shutdown, in the words of who closed it", () => {
    const { host, send, exits } = fakeSignalHost();
    const begun: Array<NodeJS.Signals> = [];
    const lines: Array<string> = [];
    watchForShutdown(
      (signal) => begun.push(signal),
      logInto(lines),
      "staking",
      host,
    );
    send("SIGHUP");
    assert.deepEqual(begun, ["SIGHUP"]);
    assert.deepEqual(exits, []);
    assert.deepEqual(lines, [
      "[staking] the window was closed: shutting down.",
    ]);
  });

  test("a window closed once and told several times over never quits at once", () => {
    for (const first of STOP_SIGNALS) {
      const { host, send, pass, exits } = fakeSignalHost();
      const lines: Array<string> = [];
      watchForShutdown(() => undefined, logInto(lines), "staking", host);
      send(first);
      pass(SAME_REQUEST_MS);
      send("SIGHUP");
      pass(SAME_REQUEST_MS);
      send("SIGHUP");
      assert.deepEqual(exits, [], first);
      assert.equal(lines.length, 1, first);
    }
  });

  test("a Ctrl+C or a SIGTERM some time after the window was closed is told that the shutdown runs", () => {
    const { host, send, pass, exits } = fakeSignalHost();
    const begun: Array<NodeJS.Signals> = [];
    const lines: Array<string> = [];
    watchForShutdown(
      (signal) => begun.push(signal),
      logInto(lines),
      "staking",
      host,
    );
    send("SIGHUP");
    pass(SAME_REQUEST_MS);
    send("SIGINT");
    assert.deepEqual(begun, ["SIGHUP"]);
    assert.deepEqual(exits, []);
    assert.deepEqual(lines, [
      "[staking] the window was closed: shutting down.",
      "[staking] Ctrl+C: shutting down already",
    ]);
  });

  test("a second Ctrl+C after the window was closed quits at once", () => {
    const { host, send, pass, exits } = fakeSignalHost();
    const lines: Array<string> = [];
    watchForShutdown(() => undefined, logInto(lines), "staking", host);
    send("SIGHUP");
    pass(SAME_REQUEST_MS);
    send("SIGINT");
    pass(1);
    send("SIGINT");
    assert.deepEqual(exits, [CTRL_C_EXIT]);
    assert.equal(lines.at(-1), "[staking] Ctrl+C again: quitting at once");
  });

  test("a line that a terminal no longer takes counts as the closed window, once", () => {
    const { host, loseLine, exits } = fakeSignalHost();
    const begun: Array<NodeJS.Signals> = [];
    watchForShutdown((signal) => begun.push(signal), noLog(), "staking", host);
    loseLine("EIO");
    loseLine("EPIPE");
    assert.deepEqual(begun, ["SIGHUP"]);
    assert.deepEqual(exits, []);
  });

  test("a line lost for another reason stops nothing, and is warned of once", () => {
    const { host, loseLine, exits } = fakeSignalHost();
    const begun: Array<NodeJS.Signals> = [];
    const lines: Array<string> = [];
    const watch = watchForShutdown(
      (signal) => begun.push(signal),
      logInto(lines),
      "staking",
      host,
    );
    loseLine("ENOSPC");
    loseLine("ENOSPC");
    assert.equal(watch.asked(), false);
    assert.deepEqual(begun, []);
    assert.deepEqual(exits, []);
    assert.deepEqual(lines, [
      "[staking] a line for the window was lost: ENOSPC: write. The program " +
        "goes on.",
    ]);
  });

  test("it listens for the three stop signals and the terminal, and for none once disposed", () => {
    const { host, send, loseLine, exits, listening } = fakeSignalHost();
    let begun = 0;
    const watch = watchForShutdown(
      () => {
        begun += 1;
      },
      noLog(),
      "staking",
      host,
    );
    assert.equal(listening(), 4);
    watch.dispose();
    assert.equal(listening(), 0);
    send("SIGINT");
    send("SIGTERM");
    send("SIGHUP");
    loseLine();
    assert.equal(begun, 0);
    assert.equal(watch.asked(), false);
    assert.deepEqual(exits, []);
  });

  test("with no host given, it listens on the process itself, until disposed", () => {
    const before = processListeners();
    const watch = watchForShutdown(() => undefined, noLog(), "staking");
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
      logInto(lines),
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
      noLog(),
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
      noLog(),
      "build",
      host,
    );
    const alone = await finishFirst(
      () => Promise.resolve(3),
      noLog(),
      "build",
      host,
    );
    assert.equal(interrupted, 2);
    assert.equal(alone, 3);
  });

  test("a second signal quits at once, though the work is not done", async () => {
    const { host, send, pass, exits } = fakeSignalHost();
    const lines: Array<string> = [];
    await finishFirst(
      () => {
        send("SIGINT");
        pass(SAME_REQUEST_MS);
        send("SIGINT");
        return Promise.resolve(0);
      },
      logInto(lines),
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
      logInto(lines),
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
      logInto(lines),
      "build",
      host,
    );
    assert.equal(during, 4);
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
        noLog(),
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
      noLog(),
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
      logInto(lines),
      "staking",
    );
    assert.deepEqual(lines, [
      "[staking] taking no new requests; finishing those in flight",
      "[staking] shut down",
    ]);
  });

  test("answers the signal's exit code when every step succeeds", async () => {
    const quiet = noLog();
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
      logInto(lines),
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
      logInto(lines),
      "staking",
    );
    assert.equal(code, 1);
    assert.equal(
      lines[1],
      "[staking] shutting down, the server failed: it was never started",
    );
  });
});
