/**
 * Tests of the line in a dialog's foot that says what came of a press
 * (`app/staking/ui/said-line.ts`).
 *
 * The line takes its element, so a stand-in with a text and a list of
 * classes takes the element's place here. The timers are a test's own.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { createSaidLine, type SaidLine } from "../app/staking/ui/said-line.ts";
import { fakeClock } from "./helpers/fake-clock.ts";
import { whileWindow } from "./helpers/ui-navigator.ts";

/** The line, on no page, and what a test reads and does. */
interface Bench {
  /** The line under test. */
  readonly line: SaidLine;
  /** What it says now; what went wrong is marked with `WRONG`. */
  readonly now: () => string;
  /** Lets time pass. */
  readonly pass: (ms: number) => Promise<void>;
}

/**
 * Runs a test's work on a line.
 *
 * @param work - The work.
 */
async function withLine(work: (bench: Bench) => Promise<void>): Promise<void> {
  const { clock, advance } = fakeClock();
  const classes = new Set<string>();
  const element = {
    textContent: "",
    classList: {
      toggle: (name: string, isOn: boolean): void => {
        if (isOn) {
          classes.add(name);
        } else {
          classes.delete(name);
        }
      },
    },
  };
  await whileWindow(
    { setTimeout: clock.setTimer, clearTimeout: clock.clearTimer },
    () =>
      work({
        line: createSaidLine(element as unknown as HTMLElement),
        now: () =>
          (classes.has("gofurs-field-error") ? "WRONG " : "") +
          element.textContent,
        pass: advance,
      }),
  );
}

describe("the line in a dialog's foot", () => {
  test("says something at once, in place of what it said before", () =>
    withLine(async ({ line, now }) => {
      line.say("One.");
      assert.equal(now(), "One.");
      line.say("Two.");
      assert.equal(now(), "Two.");
      line.say("");
      assert.equal(now(), "");
    }));

  test("marks what went wrong, and takes the mark away with the next word", () =>
    withLine(async ({ line, now }) => {
      line.say("That did not work.", true);
      assert.equal(now(), "WRONG That did not work.");
      line.say("That did.");
      assert.equal(now(), "That did.");
    }));

  test("says what came of a move a moment later, and is empty until then", () =>
    withLine(async ({ line, now, pass }) => {
      line.say("Before.");
      line.sayAfterMove("Moved.");
      assert.equal(now(), "");
      await pass(499);
      assert.equal(now(), "");
      await pass(1);
      assert.equal(now(), "Moved.");
    }));

  test("says the last move alone when one follows another, and nothing of a move once something else was said", () =>
    withLine(async ({ line, now, pass }) => {
      line.sayAfterMove("One.");
      await pass(300);
      line.sayAfterMove("Two.");
      await pass(300);
      assert.equal(now(), "");
      await pass(200);
      assert.equal(now(), "Two.");
      line.sayAfterMove("Three.");
      line.say("Something else.");
      await pass(60_000);
      assert.equal(now(), "Something else.");
    }));
});
