/**
 * Tests of where a settings file stops being JSON
 * (`lib/config/json-mistake.ts`). A person who wrote the file by hand
 * is told the line and the column of the mistake, whatever the mistake
 * is, and never a word of what the file holds, which can be a key.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { jsonMistake } from "../lib/config/json-mistake.ts";

/**
 * Asserts where a text has its mistake.
 *
 * @param text - The text.
 * @param line - The line, from 1.
 * @param column - The column, from 1.
 */
function assertMistakeAt(text: string, line: number, column: number): void {
  assert.equal(
    jsonMistake(text),
    `look at line ${line}, column ${column}, or just before it`,
    text,
  );
}

describe("jsonMistake", () => {
  test("finds a comma too many, a missing one, and a name without its quotes", () => {
    assertMistakeAt('{"x":1,}', 1, 8);
    assertMistakeAt("[1, 2,, 3]", 1, 7);
    assertMistakeAt('{\n  "a": 1\n  "b": 2\n}', 3, 3);
    assertMistakeAt('{\n  "a": 1,\n  b: 2\n}', 3, 3);
  });

  test("finds a value that is no JSON value, at the first character that shows it", () => {
    assertMistakeAt('{"x": undefined}', 1, 7);
    /*- `n` could still begin a `null`. */
    assertMistakeAt('{"x": nope}', 1, 8);
    assertMistakeAt('{\n  "a": 1,\n  "b": tru,\n  "c": 3\n}', 3, 11);
    assertMistakeAt("// a comment\n{}", 1, 1);
  });

  test("finds a text that is not closed: at its end, or where its line ends", () => {
    assertMistakeAt('{"x": "one', 1, 11);
    assertMistakeAt('{\n  "a": "one\n}', 2, 12);
  });

  test("finds the end of a file that stops too early, and of one that is empty", () => {
    assertMistakeAt("{", 1, 2);
    assertMistakeAt('{"x":2', 1, 7);
    assertMistakeAt('{\n  "a": [1,\n', 3, 1);
    assertMistakeAt("", 1, 1);
  });

  test("finds what follows after the end", () => {
    assertMistakeAt('{"x": 1} more', 1, 10);
  });

  test("counts the lines of a file written on Windows alike", () => {
    assertMistakeAt('{\r\n  "a": 1,\r\n  b: 2\r\n}', 3, 3);
  });

  test("says nothing of what the text holds", () => {
    for (const text of [
      '{"key": "a-made-up-key',
      '{"key": a-made-up-key}',
      '{"key": "a-made-up-key"} a-made-up-key',
    ]) {
      assert.match(
        jsonMistake(text),
        /^look at line 1, column \d+, or just before it$/,
      );
    }
  });
});
