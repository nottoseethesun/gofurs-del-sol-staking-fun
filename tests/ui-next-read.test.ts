/**
 * Tests of the next of the reads that a page makes again and again
 * (`lib/ui/next-read.ts`).
 *
 * The timer takes the browser's window from its caller. So a stand-in
 * takes its place here: its clock is moved by hand, and the test says
 * whether the page is in view.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { nextRead, type NextRead } from "../lib/ui/next-read.ts";
import { fakeClock } from "./helpers/fake-clock.ts";

/** A page on no screen, with the timer under test. */
interface Bench {
  readonly timer: NextRead;
  /** How many reads were made. */
  readonly reads: () => number;
  /** Lets time pass. */
  readonly pass: (ms: number) => Promise<void>;
  /** Puts the page in view, or out of it, as another tab does. */
  readonly see: (isSeen: boolean) => void;
}

/**
 * Sets up a page that is in view, and its timer.
 *
 * @returns The page.
 */
function bench(): Bench {
  const { clock, advance } = fakeClock();
  const events = new EventTarget();
  let visibilityState: DocumentVisibilityState = "visible";
  let reads = 0;
  const timer = nextRead(
    () => {
      reads += 1;
    },
    {
      setTimeout: (run, ms) => Number(clock.setTimer(run, ms)),
      clearTimeout: clock.clearTimer,
      document: {
        get visibilityState() {
          return visibilityState;
        },
        addEventListener: (type, heard) => {
          events.addEventListener(type, heard);
        },
      },
    },
  );
  return {
    timer,
    reads: () => reads,
    pass: advance,
    see: (isSeen) => {
      visibilityState = isSeen ? "visible" : "hidden";
      events.dispatchEvent(new Event("visibilitychange"));
    },
  };
}

describe("the next read", () => {
  test("is made once, after the wait, and only when it was armed", async () => {
    const { timer, reads, pass } = bench();
    await pass(60_000);
    assert.equal(reads(), 0);
    timer.arm(30_000);
    await pass(29_999);
    assert.equal(reads(), 0);
    await pass(1);
    assert.equal(reads(), 1);
    await pass(300_000);
    assert.equal(reads(), 1);
  });

  test("takes the place of the one armed before it", async () => {
    const { timer, reads, pass } = bench();
    timer.arm(10_000);
    await pass(9_000);
    timer.arm(10_000);
    await pass(9_999);
    assert.equal(reads(), 0);
    await pass(1);
    assert.equal(reads(), 1);
  });

  test("is not made once it was dropped", async () => {
    const { timer, reads, pass } = bench();
    timer.arm(10_000);
    timer.disarm();
    await pass(60_000);
    assert.equal(reads(), 0);
  });

  test("waits while the page is out of view, and is made once, as soon as it is seen", async () => {
    const { timer, reads, pass, see } = bench();
    timer.arm(10_000);
    see(false);
    await pass(60_000);
    assert.equal(reads(), 0);
    see(true);
    assert.equal(reads(), 1);
    see(false);
    see(true);
    assert.equal(reads(), 1);
  });

  test("is made at its time when the page was out of view only meanwhile", async () => {
    const { timer, reads, pass, see } = bench();
    timer.arm(10_000);
    see(false);
    await pass(5_000);
    see(true);
    assert.equal(reads(), 0);
    await pass(5_000);
    assert.equal(reads(), 1);
  });

  test("is not made when the page is seen, once another read has come before it", async () => {
    const { timer, reads, pass, see } = bench();
    timer.arm(10_000);
    see(false);
    await pass(10_000);
    timer.disarm();
    see(true);
    assert.equal(reads(), 0);
  });
});
