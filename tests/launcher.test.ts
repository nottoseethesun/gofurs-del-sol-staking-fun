/**
 * Tests of the installed command's decisions
 * (`lib/launcher/launch.ts`): what Node is started with, which signals
 * are passed on to the server, and the exit code the command ends
 * with. The server's process is a fake, so nothing is started.
 *
 * @module
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  NOT_STARTED,
  exitCodeOf,
  launch,
  nodeArguments,
  passesOn,
  type LaunchHost,
  type LaunchPlan,
  type Started,
} from "../lib/launcher/launch.ts";

/** A plan with options of the person's own. */
const PLAN: LaunchPlan = {
  loader: "file:///opt/app/node_modules/tsx/dist/loader.mjs",
  entry: "/opt/app/app/staking/server/index.ts",
  given: ["--port", "5050"],
};

/** What a test hears from the launcher, and how it plays the server. */
interface World {
  readonly host: LaunchHost;
  /** Each start's arguments. */
  readonly started: Array<ReadonlyArray<string>>;
  /** Each signal sent to the server. */
  readonly killed: Array<NodeJS.Signals>;
  /** Each exit code the launcher set. */
  readonly codes: Array<number>;
  /** Each line the launcher wrote. */
  readonly lines: Array<string>;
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
 * @param interactive - Whether a person's terminal is attached.
 * @returns The surroundings.
 */
function world(interactive: boolean): World {
  const started: Array<ReadonlyArray<string>> = [];
  const killed: Array<NodeJS.Signals> = [];
  const codes: Array<number> = [];
  const lines: Array<string> = [];
  const signals = new Map<NodeJS.Signals, () => void>();
  const exits: Array<Parameters<Started["onExit"]>[0]> = [];
  const errors: Array<Parameters<Started["onError"]>[0]> = [];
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
      start: (args) => {
        started.push(args);
        return server;
      },
      on: (signal, listener) => {
        signals.set(signal, listener);
      },
      interactive,
      setExitCode: (code) => {
        codes.push(code);
      },
      log: (line) => {
        lines.push(line);
      },
    },
    started,
    killed,
    codes,
    lines,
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

test("Node is started with tsx first, the server, then the options", () => {
  const expected = [
    "--import",
    "file:///opt/app/node_modules/tsx/dist/loader.mjs",
    "/opt/app/app/staking/server/index.ts",
    "--port",
    "5050",
  ];
  assert.deepEqual(nodeArguments(PLAN), expected);

  const { host, started } = world(true);
  launch(PLAN, host);
  assert.deepEqual(started, [expected]);
});

test("a command given no options starts the server with none", () => {
  assert.deepEqual(nodeArguments({ ...PLAN, given: [] }), [
    "--import",
    PLAN.loader,
    PLAN.entry,
  ]);
});

test("Ctrl+C at a terminal is not passed on: the server has its own", () => {
  assert.equal(passesOn("SIGINT", true), false);

  const { host, killed, signal } = world(true);
  launch(PLAN, host);
  signal("SIGINT");
  assert.deepEqual(killed, []);
});

test("a SIGINT with no terminal reaches the launcher alone, so it is passed on", () => {
  assert.equal(passesOn("SIGINT", false), true);

  const { host, killed, signal } = world(false);
  launch(PLAN, host);
  signal("SIGINT");
  assert.deepEqual(killed, ["SIGINT"]);
});

test("a SIGTERM is passed on, with a terminal or without", () => {
  assert.equal(passesOn("SIGTERM", true), true);
  assert.equal(passesOn("SIGTERM", false), true);

  for (const interactive of [true, false]) {
    const { host, killed, signal } = world(interactive);
    launch(PLAN, host);
    signal("SIGTERM");
    assert.deepEqual(killed, ["SIGTERM"]);
  }
});

test("the command ends with the server's own exit code", () => {
  assert.equal(exitCodeOf(0, null), 0);
  assert.equal(exitCodeOf(3, null), 3);

  const { host, codes, end } = world(true);
  launch(PLAN, host);
  assert.deepEqual(codes, [], "no exit code while the server runs");
  end(3, null);
  assert.deepEqual(codes, [3]);
});

test("a server a signal ended gives 128 plus the signal's number", () => {
  assert.equal(exitCodeOf(null, "SIGINT"), 130);
  assert.equal(exitCodeOf(null, "SIGTERM"), 143);

  const { host, codes, end } = world(false);
  launch(PLAN, host);
  end(null, "SIGTERM");
  assert.deepEqual(codes, [143]);
});

test("an end with neither a code nor a signal counts as a failure", () => {
  assert.equal(NOT_STARTED, 1);
  assert.equal(exitCodeOf(null, null), NOT_STARTED);
});

test("a server that cannot be started is said in plain words", () => {
  const { host, codes, lines, fail } = world(true);
  launch(PLAN, host);
  fail(new Error("spawn node ENOENT"));
  assert.deepEqual(lines, [
    "[launcher] the app could not be started: spawn node ENOENT",
  ]);
  assert.deepEqual(codes, [NOT_STARTED]);
});
