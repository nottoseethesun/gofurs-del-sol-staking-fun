/**
 * Tests of the word limit of the summary of a run of `npm run spec`
 * (`scripts/spec/summary.ts`): what gives way to keep the summary
 * within it, and that what needs doing is never lost. They also cover
 * the count of a text's words, and the wrapping of the report's lines.
 *
 * @module
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  MAX_WORDS,
  RACES,
  summaryOf,
  wordCount,
  wrapped,
  type Outcome,
} from "../scripts/spec/summary.ts";
import {
  FACTS,
  TAIL,
  made,
  summaryText as text,
  wordsOf,
} from "./helpers/spec-summaries.ts";

/**
 * A text of a given number of words.
 *
 * @param words - How many.
 * @returns The text.
 */
function filler(words: number): string {
  return Array.from({ length: words }, () => "so").join(" ");
}

describe("the word limit", () => {
  /** Every property with plain words, each a known failure. */
  const everyRace = Object.keys(RACES).map((property) =>
    made(property, "knownFails"),
  );

  /**
   * The first of them, as many as nearly fill a summary: its other words
   * take less than the fifty that are left.
   */
  const someRaces = everyRace.slice(
    0,
    Object.values(RACES).findIndex(
      (_race, at, races) =>
        wordCount(races.slice(0, at + 1).join(" ")) > MAX_WORDS - 50,
    ),
  );

  /**
   * How many known races a summary explains.
   *
   * @param paragraphs - The summary.
   * @returns The count of paragraphs that are a race's plain words.
   */
  function explained(paragraphs: ReadonlyArray<string>): number {
    const races = new Set(Object.values(RACES));
    return paragraphs.filter((paragraph) => races.has(paragraph)).length;
  }

  test("is 1,000 words, and there are more known races than fit it", () => {
    assert.equal(MAX_WORDS, 1000);
    assert.ok(someRaces.length > 1, `${someRaces.length} races`);
    assert.ok(someRaces.length < everyRace.length);
  });

  test("leaves every known race explained while the summary fits", () => {
    const paragraphs = summaryOf(someRaces, FACTS);
    assert.ok(wordCount(paragraphs.join(" ")) <= MAX_WORDS);
    assert.equal(explained(paragraphs), someRaces.length);
    assert.doesNotMatch(paragraphs.join(" "), /more known races?:/);
  });

  test("is kept by leaving out explanations of known races, the last first, and counting them", () => {
    const failures = [
      "oneOnItsWay",
      "settledWithItsFigures",
      "txNeverOlder",
      "followsNewest",
      "oneDecision",
      "freshReadAfterAsk",
    ].map((property) => made(property, "newFails", { run: "smaller" }));
    const paragraphs = summaryOf([...failures, ...everyRace], FACTS);
    const all = paragraphs.join(" ");
    const shown = explained(paragraphs);
    const cut = everyRace.length - shown;
    assert.ok(wordCount(all) <= MAX_WORDS, `${wordCount(all)} words`);
    assert.ok(cut > 1 && shown > 0, `${shown} races explained`);
    for (const failure of failures) {
      assert.ok(
        (paragraphs[0] ?? "").includes(
          `${failure.property} in cache (smaller) FAILS, and is not a ` +
            `known failure. ${wordsOf(RACES, failure.property)}`,
        ),
        `the new failure of ${failure.property} is cut`,
      );
    }
    assert.deepEqual(paragraphs.slice(1), [
      "The known races still show:",
      ...Object.values(RACES).slice(0, shown),
      `${cut} more known races: spec/README.md explains each.`,
      TAIL,
    ]);
    const next = Object.values(RACES)[shown] ?? "";
    assert.ok(
      wordCount(all) + wordCount(next) > MAX_WORDS,
      "one more race would have fitted",
    );
  });

  test("counts one race left out in the singular", () => {
    /*- The summary passes its limit by ten words, through the account of
        a search that did not settle. With a shorter account every race
        must still be explained: a summary that is cut already shows
        nothing here. */
    const outcomes = (why: string): Array<Outcome> => [
      made("oneOnItsWay", "unsettled", { why, run: "smaller" }),
      ...someRaces,
    ];
    const before = summaryOf(outcomes("so"), FACTS);
    assert.equal(explained(before), someRaces.length, "cut before the filling");
    const unpadded = wordCount(text(outcomes("so")));
    assert.ok(unpadded <= MAX_WORDS, `${unpadded} words before the filling`);
    const padding = MAX_WORDS + 10 - unpadded + 1;
    const paragraphs = summaryOf(outcomes(filler(padding)), FACTS);
    const all = paragraphs.join(" ");
    assert.ok(wordCount(all) <= MAX_WORDS, `${wordCount(all)} words`);
    assert.doesNotMatch(all, /cut short/);
    assert.deepEqual(paragraphs.slice(1), [
      "The known races still show:",
      ...Object.values(RACES).slice(0, someRaces.length - 1),
      "1 more known race: spec/README.md explains it.",
      TAIL,
    ]);
  });

  test("is never passed, though a compiler's long message leaves a model unchecked", () => {
    const why = `not checked: gcc failed: ${filler(250)}`;
    const paragraphs = summaryOf(
      [
        "oneRead",
        "freshReadAfterAsk",
        "forgottenNotServed",
        "failureForgotten",
      ].map((property) => made(property, "unsettled", { why })),
      FACTS,
    );
    const all = paragraphs.join(" ");
    assert.match(all, /Something needs doing\./);
    assert.ok(
      wordCount(all) <= MAX_WORDS,
      `the summary holds ${wordCount(all)} words, over its limit of ${MAX_WORDS}`,
    );
  });
});

describe("counting a text's words", () => {
  test("counts what stands between spaces and line breaks", () => {
    assert.equal(wordCount("one two  three\nfour\t five"), 5);
    assert.equal(wordCount("  padded on both sides \n"), 4);
    assert.equal(wordCount("spec/README.md, 1,000 words."), 3);
  });

  test("counts none in an empty text", () => {
    assert.equal(wordCount(""), 0);
    assert.equal(wordCount(" \n "), 0);
  });
});

describe("wrapping a paragraph", () => {
  test("breaks at spaces, each line as long as fits the width", () => {
    assert.deepEqual(wrapped("one two three four five", 9), [
      "one two",
      "three",
      "four five",
    ]);
  });

  test("keeps every word, in order, on lines within the width", () => {
    const paragraph = wordsOf(RACES, "oneOnItsWay");
    const lines = wrapped(paragraph, 40);
    assert.ok(lines.every((line) => line.length <= 40));
    assert.ok(lines.length > 1);
    assert.equal(lines.join(" "), paragraph);
  });

  test("wraps at 72 columns unless told another width", () => {
    const lines = wrapped(wordsOf(RACES, "oneOnItsWay"));
    assert.ok(lines.every((line) => line.length <= 72));
    assert.ok(lines.slice(0, -1).every((line) => line.length > 72 - 16));
  });

  test("leaves a word longer than the width whole, on a line of its own", () => {
    assert.deepEqual(
      wrapped("see /tmp/gofurs-spec-cache-x/cache.pml.trail now", 10),
      ["see", "/tmp/gofurs-spec-cache-x/cache.pml.trail", "now"],
    );
  });

  test("gives no line for an empty paragraph", () => {
    assert.deepEqual(wrapped(""), []);
  });
});
