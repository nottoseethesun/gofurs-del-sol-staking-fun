/**
 * Tests of the installed command's decisions
 * (`lib/launcher/launch.ts`): what Node is started with, which signals
 * are passed on to the server, the exit code the command ends with, and
 * when its window stays open; and the build that `npm run
 * build-and-start` runs to its end first. The process that is started is
 * a fake, so nothing runs. The real one is tested in
 * `process-host.test.ts`, and the wait for Enter in that window in
 * `enter-key.test.ts`.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  NOT_STARTED,
  WINDOW_HELD,
  exitCodeOf,
  holdsWindow,
  launch,
  nodeArguments,
  runToEnd,
  type LaunchHost,
  type LaunchPlace,
  type LaunchPlan,
  type Started,
} from "../lib/launcher/launch.ts";
import { OPEN_OPTION } from "../lib/launcher/open-option.ts";
import { STOP_SIGNALS } from "../lib/shutdown.ts";
import { levelsInto, type KeptLine } from "./helpers/base-log.ts";

/** Where tsx's loader is, in the plan. */
const LOADER = "file:///opt/app/node_modules/tsx/dist/loader.mjs";

/** A plan with options of the person's own. */
const PLAN: LaunchPlan = {
  loader: () => LOADER,
  entry: "/opt/app/app/staking/server/index.ts",
  given: ["--port", "5050"],
};

/** The plan of the desktop icon, whose window is the app's own. */
const ICON: LaunchPlan = { ...PLAN, given: [OPEN_OPTION] };

/** A person's terminal, on Linux or macOS. */
const TERMINAL: LaunchPlace = { interactive: true, windows: false };

/** No terminal, as when another program starts the command. */
const NO_TERMINAL: LaunchPlace = { interactive: false, windows: false };

/** What a test hears from the launcher, and how it plays the server. */
interface World {
  readonly host: LaunchHost;
  /** Each start's arguments. */
  readonly started: Array<ReadonlyArray<string>>;
  /** Each signal sent to the server. */
  readonly killed: Array<NodeJS.Signals>;
  /** Each exit code the launcher set. */
  readonly codes: Array<number>;
  /** Each line the launcher wrote, with its level. */
  readonly lines: Array<KeptLine>;
  /** How often the launcher waited for Enter. */
  readonly waits: () => number;
  /** The signals the launcher hears now. */
  readonly heard: () => ReadonlyArray<NodeJS.Signals>;
  /** Sends the launcher a signal. */
  readonly signal: (signal: NodeJS.Signals) => void;
  /** Ends the server. */
  readonly end: (code: number | null, signal: NodeJS.Signals | null) => void;
  /** Fails the server's start. */
  readonly fail: (error: Error) => void;
}

/**
 * Makes a launcher's surroundings.
 *
 * @param place - Where the launcher runs.
 * @returns The surroundings.
 */
function world(place: LaunchPlace = TERMINAL): World {
  const started: Array<ReadonlyArray<string>> = [];
  const killed: Array<NodeJS.Signals> = [];
  const codes: Array<number> = [];
  const lines: Array<KeptLine> = [];
  const signals = new Map<NodeJS.Signals, () => void>();
  const exits: Array<Parameters<Started["onExit"]>[0]> = [];
  const errors: Array<Parameters<Started["onError"]>[0]> = [];
  let waits = 0;
  const server: Started = {
    kill: (signal) => {
      killed.push(signal);
    },
    onExit: (listener) => {
      exits.push(listener);
    },
    onError: (listener) => {
      errors.push(listener);
    },
  };
  return {
    host: {
      ...place,
      start: (args) => {
        started.push(args);
        return server;
      },
      on: (signal, listener) => {
        signals.set(signal, listener);
      },
      off: (signal, listener) => {
        assert.equal(signals.get(signal), listener, signal);
        signals.delete(signal);
      },
      waitForEnter: () => {
        waits += 1;
      },
      setExitCode: (code) => {
        codes.push(code);
      },
      log: levelsInto(lines),
    },
    started,
    killed,
    codes,
    lines,
    waits: () => waits,
    heard: () => [...signals.keys()],
    signal: (signal) => {
      const listener = signals.get(signal);
      assert.ok(listener, `the launcher listens for ${signal}`);
      listener();
    },
    end: (code, signal) => {
      for (const listener of exits) {
        listener(code, signal);
      }
    },
    fail: (error) => {
      for (const listener of errors) {
        listener(error);
      }
    },
  };
}

describe("what is started", () => {
  test("is Node with tsx first, then the server and the person's own options", () => {
    const expected = [
      "--import",
      LOADER,
      "/opt/app/app/staking/server/index.ts",
      "--port",
      "5050",
    ];
    assert.deepEqual(nodeArguments(PLAN), expected);

    const { host, started } = world();
    launch(PLAN, host);
    assert.deepEqual(started, [expected]);
  });

  test("is the server alone for a command that was given no options", () => {
    assert.deepEqual(nodeArguments({ ...PLAN, given: [] }), [
      "--import",
      LOADER,
      PLAN.entry,
    ]);
  });
});

describe("a signal", () => {
  test("is passed on to the server, with a terminal or without: it may have reached the launcher alone", () => {
    for (const place of [TERMINAL, NO_TERMINAL]) {
      for (const asked of STOP_SIGNALS) {
        const { host, killed, signal } = world(place);
        launch(PLAN, host);
        signal(asked);
        assert.deepEqual(killed, [asked], asked);
      }
    }
  });

  test("is not passed on where Windows tells the server itself", () => {
    for (const asked of STOP_SIGNALS) {
      const { host, killed, signal } = world({
        interactive: true,
        windows: true,
      });
      launch(PLAN, host);
      signal(asked);
      assert.deepEqual(killed, [], asked);
    }
  });

  test("is heard for each way to stop, while the server runs", () => {
    const { host, heard } = world();
    launch(PLAN, host);
    assert.deepEqual(heard(), STOP_SIGNALS);
  });
});

describe("the exit code", () => {
  test("is the server's own", () => {
    assert.equal(exitCodeOf(0, null), 0);
    assert.equal(exitCodeOf(3, null), 3);

    const { host, codes, end, lines } = world();
    launch(PLAN, host);
    assert.deepEqual(codes, [], "no exit code while the server runs");
    end(3, null);
    assert.deepEqual(codes, [3]);
    assert.deepEqual(lines, []);
  });

  test("is 128 plus the signal's number for a server that a signal ended", () => {
    assert.equal(exitCodeOf(null, "SIGINT"), 130);
    assert.equal(exitCodeOf(null, "SIGTERM"), 143);
    assert.equal(exitCodeOf(null, "SIGHUP"), 129);

    const { host, codes, end } = world(NO_TERMINAL);
    launch(PLAN, host);
    end(null, "SIGTERM");
    assert.deepEqual(codes, [143]);
  });

  test("says a failure for an end with neither a code nor a signal", () => {
    assert.equal(NOT_STARTED, 1);
    assert.equal(exitCodeOf(null, null), NOT_STARTED);
  });
});

describe("what goes wrong", () => {
  test("a server that cannot be started is said in plain words, with the error", () => {
    const { host, codes, lines, fail } = world();
    launch(PLAN, host);
    const error = new Error("spawn node ENOENT");
    fail(error);
    assert.deepEqual(lines, [
      {
        level: "error",
        line: "[launcher] the app could not be started: spawn node ENOENT",
        thrown: error,
      },
    ]);
    assert.deepEqual(codes, [NOT_STARTED]);
  });

  test("a damaged install, which lacks tsx, is said the same way, and starts nothing", () => {
    const { host, started, codes, lines, waits } = world();
    const error = new Error("Cannot find package 'tsx'");
    const loader = (): string => {
      throw error;
    };
    launch({ ...ICON, loader }, host);
    assert.deepEqual(started, []);
    assert.deepEqual(codes, [NOT_STARTED]);
    assert.deepEqual(lines[0], {
      level: "error",
      line:
        "[launcher] the app could not be started: Cannot find package " +
        "'tsx'",
      thrown: error,
    });
    assert.equal(waits(), 1, "the icon's window stays open");
  });

  test("a server cut short from outside is told of, since its own log cannot be", () => {
    const { host, codes, lines, end } = world();
    launch(PLAN, host);
    end(null, "SIGKILL");
    assert.deepEqual(codes, [137]);
    assert.deepEqual(lines, [
      {
        level: "error",
        line:
          "[launcher] the app was cut short by SIGKILL, and its log stops " +
          "there",
      },
    ]);
  });

  test("a server that ends by the signal the launcher heard is no trouble", () => {
    for (const asked of STOP_SIGNALS) {
      const { host, lines, signal, end } = world();
      launch(PLAN, host);
      signal(asked);
      end(null, asked);
      assert.deepEqual(lines, [], asked);
    }
  });
});

describe("a program that is run to its end", () => {
  test("is started like the server, and its exit code is waited for", async () => {
    for (const [code, signal, exit] of [
      [0, null, 0],
      [3, null, 3],
      [null, "SIGINT", 130],
    ] as const) {
      const { host, started, codes, heard, end } = world();
      const ended = runToEnd(PLAN, host);
      assert.deepEqual(started, [nodeArguments(PLAN)]);
      assert.deepEqual(heard(), [], "a Ctrl+C ends the launcher itself");
      end(code, signal);
      assert.equal(await ended, exit);
      assert.deepEqual(codes, [], "its exit code is not the launcher's yet");
    }
  });

  test("that cannot be started fails with the reason", async () => {
    const { host, fail } = world();
    const ended = runToEnd(PLAN, host);
    const error = new Error("spawn node ENOENT");
    fail(error);
    await assert.rejects(ended, error);
  });
});

describe("the window of the desktop icon", () => {
  test("stays open when the app ended with a problem, until Enter is pressed", () => {
    const { host, lines, waits, end } = world();
    launch(ICON, host);
    assert.equal(waits(), 0);
    end(1, null);
    assert.equal(waits(), 1);
    assert.deepEqual(lines, [{ level: "info", line: WINDOW_HELD }]);
  });

  test("closes with Ctrl+C while it is held, since the launcher hears none any more", () => {
    const { host, heard, end } = world();
    launch(ICON, host);
    end(1, null);
    assert.deepEqual(heard(), []);
  });

  test("closes by itself when the app was stopped, or had nothing more to do", () => {
    for (const code of [0, 129, 130, 143]) {
      const { host, lines, waits, end } = world();
      launch(ICON, host);
      end(code, null);
      assert.equal(waits(), 0, String(code));
      assert.deepEqual(lines, [], String(code));
    }
  });

  test("is the only one that is held: a person's own terminal keeps its lines by itself", () => {
    assert.equal(holdsWindow([OPEN_OPTION], 1, true), true);
    assert.equal(holdsWindow([], 1, true), false);
    assert.equal(holdsWindow([OPEN_OPTION], 1, false), false);
  });
});
