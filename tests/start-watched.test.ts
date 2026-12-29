/**
 * Tests of the app's start beside a watch over its page
 * (`scripts/build-and-start/start-watched.ts`): the watch begins first, the
 * app is told of each new build and never started again, and the watch ends
 * when the app does. The watch and the app are fakes, so nothing runs. The
 * real watch is tested in `build-watch.test.ts`, and the real channel to
 * the app in `process-host.test.ts`.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { LaunchPlan, Started } from "../lib/launcher/launch.ts";
import { onClientBuilt } from "../lib/launcher/client-built.ts";
import { startWatched } from "../scripts/build-and-start/start-watched.ts";
import { levelsInto, type KeptLine } from "./helpers/base-log.ts";

/** What is started. */
const PLAN: LaunchPlan = {
  loader: () => "file:///opt/app/tsx.mjs",
  entry: "/opt/app/app/staking/server/index.ts",
  given: ["--port=5050"],
};

/** What a test hears of a start, and how it plays the watch and the app. */
interface World {
  /** What happened, in order. */
  readonly steps: ReadonlyArray<string>;
  /** What the launcher logged. */
  readonly lines: ReadonlyArray<KeptLine>;
  /** Has the watch say that the page was built again. */
  readonly change: () => void;
  /** Ends the app. */
  readonly end: (code: number | null, signal: NodeJS.Signals | null) => void;
  /** Sends the command a signal. */
  readonly signal: (signal: NodeJS.Signals) => void;
}

/** How a test's start goes. */
interface Going {
  /** What the watch does before its first build has ended. */
  readonly early?: (change: () => void) => void;
  /** What starting the app throws. */
  readonly failure?: Error;
}

/**
 * Starts a fake app beside a fake watch.
 *
 * @param going - How it goes.
 * @returns What happened, and what plays on.
 */
async function world({ early, failure }: Going = {}): Promise<World> {
  const steps: Array<string> = [];
  const lines: Array<KeptLine> = [];
  const signals = new Map<NodeJS.Signals, () => void>();
  let change = (): void => undefined;
  let end: Parameters<Started["onExit"]>[0] = () => undefined;
  let hears: (word: unknown) => void = () => undefined;
  onClientBuilt(
    {
      on: (_event, listener) => {
        hears = listener;
      },
    },
    () => {
      steps.push("the app is told");
    },
  );
  await startWatched({
    plan: PLAN,
    host: {
      interactive: false,
      windows: false,
      start: () => assert.fail("the app is started with a channel"),
      on: (signal, listener) => {
        signals.set(signal, listener);
      },
      off: () => undefined,
      waitForEnter: () => assert.fail("nothing waits for a key"),
      setExitCode: (code) => {
        steps.push(`exit code ${code}`);
      },
      log: levelsInto(lines),
    },
    start: (args) => {
      steps.push(`start ${args.join(" ")}`);
      if (failure !== undefined) {
        throw failure;
      }
      return {
        kill: (signal) => {
          steps.push(`${signal} to the app`);
        },
        onExit: (listener) => {
          end = listener;
        },
        onError: () => undefined,
        send: (word) => {
          hears(word);
        },
      };
    },
    watch: async (changed) => {
      steps.push("watch");
      change = changed;
      early?.(changed);
      return {
        first: [],
        stop: async () => {
          steps.push("the watch ends");
        },
      };
    },
  });
  return {
    steps,
    lines,
    change: () => {
      change();
    },
    end: (code, signal) => {
      end(code, signal);
    },
    signal: (signal) => {
      signals.get(signal)?.();
    },
  };
}

/** The app's one start. */
const START =
  "start --import file:///opt/app/tsx.mjs " +
  "/opt/app/app/staking/server/index.ts --port=5050";

describe("the app, started beside a watch over its page", () => {
  test("is started once the page is watched, and told of each new build: it is never started again", async () => {
    const { steps, lines, change, end } = await world();
    assert.deepEqual(steps, ["watch", START]);
    change();
    change();
    assert.deepEqual(steps.slice(2), ["the app is told", "the app is told"]);
    end(0, null);
    assert.deepEqual(steps.slice(4), ["exit code 0", "the watch ends"]);
    assert.deepEqual(lines, []);
  });

  test("starts with the newest page: a build before its start is told to no one", async () => {
    const { steps } = await world({
      early: (change) => {
        change();
      },
    });
    assert.deepEqual(steps, ["watch", START]);
  });

  test("gets each signal that asks for a stop, and the command ends with its exit code, and the watch too", async () => {
    const { steps, end, signal } = await world();
    signal("SIGTERM");
    end(143, null);
    assert.deepEqual(steps.slice(2), [
      "SIGTERM to the app",
      "exit code 143",
      "the watch ends",
    ]);
  });

  test("ends the watch also when it could not be started, or was cut short", async () => {
    const failed = await world({ failure: new Error("no such program") });
    assert.deepEqual(failed.steps, [
      "watch",
      START,
      "exit code 1",
      "the watch ends",
    ]);
    assert.equal(failed.lines[0]?.level, "error");
    const cut = await world();
    cut.end(null, "SIGKILL");
    assert.deepEqual(cut.steps.slice(2), ["exit code 137", "the watch ends"]);
    assert.match(cut.lines[0]?.line ?? "", /cut short by SIGKILL/);
  });
});
