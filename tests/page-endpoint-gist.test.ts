/**
 * Tests of what the two dialogs that list endpoints share besides the
 * words of a row: showing how a list stands as a whole, also one that
 * could not be read (`app/staking/ui/endpoint-words.ts`), and naming the
 * endpoints by their rows (`app/staking/ui/endpoint-row.ts`).
 *
 * Both take the elements they work on. So stand-ins take the elements'
 * place here, and one of them counts how often it is written.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { namesOf } from "../app/staking/ui/endpoint-row.ts";
import { createGist, unreadWords } from "../app/staking/ui/endpoint-words.ts";
import { ApiError, NOT_ANSWERING, OTHER_VERSION } from "../lib/ui/api.ts";

/** An element on no page, and what was written into it. */
interface StandIn {
  readonly element: Element;
  /** Each text it was given, oldest first. */
  readonly written: ReadonlyArray<string>;
  readonly className: () => string;
}

/**
 * Makes an element on no page.
 *
 * @returns The element.
 */
function standIn(): StandIn {
  const written: Array<string> = [];
  const made = {
    className: "",
    get textContent(): string {
      return written.at(-1) ?? "";
    },
    set textContent(text: string) {
      written.push(text);
    },
  };
  return {
    element: made as unknown as Element,
    written,
    className: () => made.className,
  };
}

/** How a list stands, twice, and then otherwise. */
const GOOD = { dot: "gofurs-dot-good", says: "Connected through One." };
const BAD = { dot: "gofurs-dot-error", says: "No endpoint answers." };

describe("how a list of endpoints stands as a whole", () => {
  test("is shown in the dialog, and on the menu item by its dot and in words", () => {
    const [line, dot, dotText] = [standIn(), standIn(), standIn()];
    const showGist = createGist({
      line: line.element,
      dot: dot.element,
      dotText: dotText.element,
    });
    showGist(GOOD);
    assert.deepEqual(line.written, ["Connected through One."]);
    assert.equal(dot.className(), "gofurs-dot gofurs-dot-good");
    assert.deepEqual(dotText.written, [" (Connected through One.)"]);
  });

  test("is written into the dialog's line only when it has changed, since a screen reader says it each time", () => {
    const [line, dot, dotText] = [standIn(), standIn(), standIn()];
    const showGist = createGist({
      line: line.element,
      dot: dot.element,
      dotText: dotText.element,
    });
    for (const words of [GOOD, GOOD, GOOD, BAD, BAD]) {
      showGist(words);
    }
    assert.deepEqual(line.written, [
      "Connected through One.",
      "No endpoint answers.",
    ]);
    assert.equal(dot.className(), "gofurs-dot gofurs-dot-error");
  });
});

describe("a list that could not be read", () => {
  test("is said to be unknown, with the reason that the server gave, or that it gave no answer", () => {
    for (const message of [OTHER_VERSION, NOT_ANSWERING]) {
      const status = message === NOT_ANSWERING ? 0 : 404;
      assert.deepEqual(
        unreadWords("The connection is", new ApiError(message, status)),
        {
          dot: "gofurs-dot-warning",
          says: `The connection is not known. ${message}`,
        },
      );
    }
  });

  test("is said to be unknown by a fault of the page's own, whose words are for its log", () => {
    const { says } = unreadWords("The connection is", new TypeError("x of y"));
    assert.equal(
      says,
      "The connection is not known. Something went wrong in this tab. " +
        "Reload it to try again.",
    );
  });
});

describe("the names of rows", () => {
  test("come in the order the rows stand in, and a row of no endpoint has none", () => {
    const [one, two, other] = [standIn(), standIn(), standIn()];
    const rows = new Map([
      ["One", { item: one.element }],
      ["Two", { item: two.element }],
    ]);
    assert.deepEqual(namesOf(rows, [two.element, one.element]), ["Two", "One"]);
    assert.deepEqual(namesOf(rows, [two.element]), ["Two"]);
    assert.deepEqual(namesOf(rows, [other.element, one.element]), ["One"]);
    assert.deepEqual(namesOf(rows, []), []);
  });
});
