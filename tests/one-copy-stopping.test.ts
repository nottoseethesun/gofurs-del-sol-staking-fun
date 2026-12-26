/**
 * Tests of a start of the app while the copy before it is still stopping
 * (`lib/launcher/one-copy.ts`). That copy has given its port up, and
 * works off what it was asked. The start waits for its end, so that two
 * copies never run beside each other. No wait here is real: the clock is
 * the test's own.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  STOPPING_MS,
  oneCopy,
  type OneCopyDeps,
} from "../lib/launcher/one-copy.ts";
import { levelsInto, type KeptLine } from "./helpers/base-log.ts";
import {
  APP,
  NOW,
  RUNS,
  freePort,
  giveBack,
  held,
  parts,
} from "./helpers/launcher-place.ts";

/** A clock that only a wait moves on. */
interface Waiting {
  /** What a start takes in place of the clock and the timer. */
  readonly parts: Pick<OneCopyDeps, "now" | "wait">;
  /** How long the start has waited so far, in ms. */
  readonly waited: () => number;
}

/**
 * Makes a clock.
 *
 * @param meanwhile - Runs after each wait, given how long the waits took
 *   so far, in ms.
 * @returns The clock.
 */
function waiting(
  meanwhile: (waited: number) => void = () => undefined,
): Waiting {
  let waited = 0;
  return {
    parts: {
      now: () => NOW + waited,
      wait: async (ms) => {
        waited += ms;
        meanwhile(waited);
      },
    },
    waited: () => waited,
  };
}

describe("a copy that is stopping", () => {
  test("is waited for until its record is gone, and no longer", async () => {
    const file = held(RUNS);
    const lines: Array<KeptLine> = [];
    const clock = waiting((waited) => {
      if (waited === 1_000) {
        file.text = null;
      }
    });
    const place = oneCopy(
      parts(
        file,
        {},
        {
          ...clock.parts,
          alive: (pid) => pid === RUNS.pid,
          log: levelsInto(lines),
        },
      ),
    );
    assert.equal(await place.find(), null);
    assert.equal(clock.waited(), 1_000);
    assert.deepEqual(lines, [
      {
        level: "info",
        line:
          "[app] the copy of The App that ran until now, process 1234, is " +
          "still stopping. This start waits for its end, 30 seconds at most.",
      },
    ]);
  });

  test("is waited for until its process has ended, when it was killed and leaves its record", async () => {
    let alive = true;
    const clock = waiting((waited) => {
      alive = waited < 500;
    });
    const place = oneCopy(
      parts(held(RUNS), {}, { ...clock.parts, alive: () => alive }),
    );
    assert.equal(await place.find(), null);
    assert.equal(clock.waited(), 500);
  });

  test("is waited for once, and not for good: the process may be another program's by now", async () => {
    const { listen, port } = await freePort();
    try {
      const file = held(RUNS);
      const clock = waiting();
      const place = oneCopy(
        parts(file, {}, { ...clock.parts, alive: () => true }),
      );
      assert.equal(await place.find(), null);
      assert.equal(clock.waited(), STOPPING_MS);
      assert.deepEqual(await place.take(listen, async () => port), { port });
      assert.equal(clock.waited(), STOPPING_MS);
      assert.equal(file.read()?.record?.pid, APP.pid);
    } finally {
      await giveBack(port);
    }
  });

  test("is not waited for once its process has ended", async () => {
    const clock = waiting();
    const place = oneCopy(parts(held(RUNS), {}, clock.parts));
    assert.equal(await place.find(), null);
    assert.equal(clock.waited(), 0);
  });
});
