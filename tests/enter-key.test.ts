/**
 * Tests of the wait for a person's Enter in a window whose program has
 * ended (`lib/launcher/enter-key.ts`). The keys come from a stand-in for
 * the terminal, and the clock is the test's own.
 *
 * @module
 */
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { describe, test } from "node:test";
import { EARLIER_MS, waitForEnter } from "../lib/launcher/enter-key.ts";

/** A terminal that a test types in, and its clock. */
interface Typing {
  /** Begins the wait. */
  readonly wait: () => void;
  /** Lets time pass, in ms. */
  readonly pass: (ms: number) => void;
  /** Presses Enter. */
  readonly enter: () => void;
  /** Whether the program still waits. */
  readonly waits: () => boolean;
}

/**
 * Makes a terminal.
 *
 * @returns The terminal.
 */
function typing(): Typing {
  const keys = new EventEmitter();
  let time = 1_000;
  let paused = false;
  return {
    wait: () => {
      waitForEnter(
        {
          on: (event, listener) => keys.on(event, listener),
          off: (event, listener) => keys.off(event, listener),
          pause: () => {
            paused = true;
          },
        },
        () => time,
      );
    },
    pass: (ms) => {
      time += ms;
    },
    enter: () => {
      keys.emit("data");
    },
    waits: () => !paused && keys.listenerCount("data") === 1,
  };
}

describe("the wait for Enter", () => {
  test("ends with the first Enter the person presses", () => {
    const { wait, pass, enter, waits } = typing();
    wait();
    assert.equal(waits(), true);
    pass(EARLIER_MS);
    enter();
    assert.equal(waits(), false);
  });

  test("passes over an Enter that was pressed while the app still ran, and arrives at once", () => {
    const { wait, pass, enter, waits } = typing();
    wait();
    enter();
    pass(EARLIER_MS - 1);
    enter();
    assert.equal(waits(), true, "the reason is still on the screen");
    pass(1);
    enter();
    assert.equal(waits(), false);
  });
});
