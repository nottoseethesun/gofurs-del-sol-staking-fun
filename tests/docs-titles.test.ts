/**
 * Tests that every title of the app is written as a title, and so are the
 * words on its buttons and its labels: in the markup of its page, of the
 * User Manual and of the Disclosure, and in the code that writes them.
 *
 * What a title is, and which words of it are small, is in
 * `tests/helpers/docs-titles.ts`. Where the titles and the labels stand
 * is in `tests/helpers/docs-labels.ts`.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  columnsOfDocuments,
  headings,
  labelsInCode,
  labelsInMarkup,
  type Placed,
  titlesInCode,
  titlesPutTogether,
} from "./helpers/docs-labels.ts";
import { wordsAtFault } from "./helpers/docs-titles.ts";

/**
 * Lists the titles that are not written as titles.
 *
 * @param titles - The titles.
 * @returns Each such title, with the words at fault.
 */
function faults(titles: ReadonlyArray<Placed>): Array<string> {
  return titles.flatMap(({ at, title }) => {
    const words = wordsAtFault(title);
    return words.length === 0 ? [] : [`${at} "${title}": ${words.join(", ")}`];
  });
}

/**
 * Asserts that a read found what it should, and that all of it is
 * written as titles.
 *
 * @param found - What was read.
 * @param samples - Titles that must be among it.
 */
function assertTitles(
  found: ReadonlyArray<Placed>,
  samples: ReadonlyArray<string>,
): void {
  const titles = new Set(found.map(({ title }) => title));
  assert.deepEqual(
    samples.filter((sample) => !titles.has(sample)),
    [],
    "these were not found",
  );
  assert.deepEqual(faults(found), []);
}

describe("a title", () => {
  test("has a capital on every word but the small ones inside it", () => {
    assert.deepEqual(wordsAtFault("Your Transaction"), []);
    assert.deepEqual(wordsAtFault("Your transaction"), ["transaction"]);
    assert.deepEqual(wordsAtFault("Stake Gofurs del Sol"), []);
    assert.deepEqual(wordsAtFault("The Cost of a Stake"), []);
  });

  test("has one on its first word, its last, and the first after a colon, however small", () => {
    assert.deepEqual(wordsAtFault("the Pool"), ["the"]);
    assert.deepEqual(wordsAtFault("What It Is Made of"), ["of"]);
    assert.deepEqual(wordsAtFault("Rewards: a Summary"), ["a"]);
  });

  test("counts a number as a word", () => {
    assert.deepEqual(wordsAtFault("38 or More"), []);
    assert.deepEqual(wordsAtFault("What Is New in 1.2.0"), []);
    assert.deepEqual(wordsAtFault("Last 12 months"), ["months"]);
  });

  test("has one on each part of a word with a hyphen, but for a small word after it", () => {
    assert.deepEqual(wordsAtFault("The Right-Hand Scale"), []);
    assert.deepEqual(wordsAtFault("The Right-hand Scale"), ["Right-hand"]);
    assert.deepEqual(wordsAtFault("The Lock-up Ends"), []);
    assert.deepEqual(wordsAtFault("Staking and Lock-ups"), []);
    assert.deepEqual(wordsAtFault("The Lock-Up Ends"), ["Lock-Up"]);
  });

  test("leaves a name, a unit, the ending of a file's name and an address as they are written", () => {
    assert.deepEqual(wordsAtFault("Your sGOFURS (Unwrapped)"), []);
    assert.deepEqual(wordsAtFault("To Claim Now, in $usd"), []);
    assert.deepEqual(wordsAtFault("Tokens ($gofurs)"), []);
    assert.deepEqual(wordsAtFault("$gofurs earned"), ["earned"]);
    assert.deepEqual(wordsAtFault("iCalendar (.ics)"), []);
    assert.deepEqual(wordsAtFault("https://"), []);
  });

  test("is no question: that is written as a sentence", () => {
    assert.deepEqual(wordsAtFault("What does it cost?"), []);
  });
});

describe("the app's titles", () => {
  test("are written as titles on every page", () => {
    const found = headings();
    assert.ok(found.length > 100, `only ${found.length} headings were read`);
    assertTitles(found, ["Stake Gofurs del Sol", "Lock-ups"]);
  });

  test("are written as titles in the page's code", () => {
    assertTitles(titlesInCode(), ["When Stakes Unlock", "Weight by Lock-up"]);
  });

  test("are written as titles where the page's code puts them together", () => {
    assertTitles(titlesPutTogether(), [
      "1 Days",
      "1 Minutes",
      "Holders Number 1 to 1, by All Their Tokens",
      "Stake 1, Staked 1",
    ]);
  });
});

describe("the app's buttons and labels", () => {
  test("are written as titles in the page's markup", () => {
    const found = labelsInMarkup();
    assert.ok(found.length > 150, `only ${found.length} labels were read`);
    assertTitles(found, [
      "Connect Wallet",
      "About Connecting a Wallet",
      "Pool Shares",
      "Sea Creature Size",
      "Staked, of the Circulating Supply",
      "Your Wallet",
      "https://",
    ]);
  });

  test("are written as titles in the code", () => {
    assertTitles(labelsInCode(), [
      "1 of Stake 1",
      "Amount to Stake",
      "Connect a Wallet to Stake",
      "Get a Key From 1",
      "Last 12 Months",
      "Lock-up, in Days",
      "No Stake",
      "Pool Authority",
      "Sign in Your Wallet",
      "Unlocked",
      "Unlocks On",
      "View on 1",
    ]);
  });

  test("are written as titles over the columns of the manual's tables", () => {
    assertTitles(columnsOfDocuments(), ["What It Sets"]);
  });
});
