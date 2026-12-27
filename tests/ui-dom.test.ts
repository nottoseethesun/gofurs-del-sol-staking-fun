/**
 * Tests of two small helpers over the page's markup (`lib/ui/dom.ts`):
 * a button that is off for a moment (`onPress`), and a line that is
 * written only when it changes (`liveLine`).
 *
 * Each takes its element, so a stand-in takes the element's place here:
 * Node's own `EventTarget` with the attributes it was given, and a line
 * that counts how often it was written.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { liveLine, onPress } from "../lib/ui/dom.ts";

/** A button on no page. */
class StandInButton extends EventTarget {
  /** The attributes it was given. */
  readonly attributes = new Map<string, string>();

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }
}

describe("onPress", () => {
  /**
   * Makes a button that counts its presses.
   *
   * @returns The button, what a test does to it, and its count.
   */
  function bench() {
    const button = new StandInButton();
    let presses = 0;
    const made = onPress(button as unknown as HTMLButtonElement, () => {
      presses += 1;
    });
    return {
      ...made,
      press: () => button.dispatchEvent(new Event("click")),
      presses: () => presses,
      says: () => button.attributes.get("aria-disabled"),
      isDisabled: () => button.attributes.has("disabled"),
    };
  }

  test("does the thing at each press", () => {
    const button = bench();
    button.press();
    button.press();
    assert.equal(button.presses(), 2);
  });

  test("does nothing while it is off, says so, and is never `disabled`, which would drop the focus", () => {
    const button = bench();
    button.setOff(true);
    button.press();
    assert.equal(button.presses(), 0);
    assert.equal(button.says(), "true");
    assert.equal(button.isDisabled(), false);
  });

  test("does it again once it is on again", () => {
    const button = bench();
    button.setOff(true);
    button.press();
    button.setOff(false);
    button.press();
    assert.equal(button.presses(), 1);
    assert.equal(button.says(), "false");
  });
});

describe("liveLine", () => {
  /**
   * Makes a line that keeps every text it was given.
   *
   * @returns The writer, and the texts.
   */
  function bench() {
    const written: Array<string> = [];
    const line = {
      set textContent(text: string) {
        written.push(text);
      },
    };
    return { say: liveLine(line as unknown as Element), written };
  }

  test("writes a text once, however often it is said: a screen reader reads a line out each time it is written", () => {
    const line = bench();
    line.say("Reading.");
    line.say("Reading.");
    line.say("Read.");
    line.say("Reading.");
    assert.deepEqual(line.written, ["Reading.", "Read.", "Reading."]);
  });

  test("writes the empty text too, also as the first", () => {
    const line = bench();
    line.say("");
    line.say("");
    line.say("Read.");
    line.say("");
    assert.deepEqual(line.written, ["", "Read.", ""]);
  });
});
