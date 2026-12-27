/**
 * Tests that every title of the app is written as a title: the headings
 * of its page, of the User Manual and of the Disclosure, and the titles
 * that the page's code gives its charts and its dialogs.
 *
 * What a title is, and which words of it are small, is in
 * `tests/helpers/docs-titles.ts`. Everything is read as text.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { docsFilesIn } from "./helpers/docs-files.ts";
import { wordsWithoutCapital } from "./helpers/docs-titles.ts";
import { readMarkup, textOf } from "./helpers/page-markup.ts";
import { repositoryText } from "./helpers/scripts-repository.ts";

/** The folder the pages and their code are written in. */
const UI = "app/staking/ui";

/** A heading of any level. */
const HEADING = /^h[1-6]$/;

/** A title in the page's code: a text in quotes, of its own line. */
const IN_CODE = /(?:\btitle: |\bTITLE =\s+)"([^"]+)"/g;

/** A function whose every text is a title, or a part of one. */
const TITLING = /^function titleOf\(.*?^\}/gms;

/** Where one text goes on in the next. */
const JOINED = /["`]\s*\+\s*["`]/g;

/** A text of two words or more, in quotes or with values in it. */
const TEXT = /"([^"\n]+ [^"\n]+)"|`([^`]+ [^`]+)`/g;

/** A title, and where it stands. */
interface Placed {
  readonly at: string;
  readonly title: string;
}

/**
 * Lists the headings of every page.
 *
 * @returns Each heading, with its page and line.
 */
function headings(): Array<Placed> {
  return docsFilesIn(UI, ".html").flatMap((file) =>
    readMarkup(repositoryText(file))
      .elements.filter(({ name }) => HEADING.test(name))
      .map((heading) => ({
        at: `${file}:${heading.line}`,
        title: textOf(heading),
      })),
  );
}

/**
 * Lists the titles the page's code writes.
 *
 * @returns Each title, with its module.
 */
function titlesInCode(): Array<Placed> {
  return docsFilesIn(UI, ".ts").flatMap((file) =>
    [...repositoryText(file).matchAll(IN_CODE)].map((match) => ({
      at: file,
      title: String(match[1]),
    })),
  );
}

/**
 * Lists the titles that a function of the page's code puts together. A
 * number stands for each value in one.
 *
 * @returns Each title, with its module.
 */
function titlesPutTogether(): Array<Placed> {
  return docsFilesIn(UI, ".ts").flatMap((file) =>
    [...repositoryText(file).matchAll(TITLING)]
      .flatMap(([titling]) => [
        ...titling.replaceAll(JOINED, "").matchAll(TEXT),
      ])
      .map(([, plain, filled]) => ({
        at: file,
        title: (plain ?? String(filled)).replaceAll(/\$\{[^}]*\}/g, "1"),
      })),
  );
}

/**
 * Lists the titles that lack a capital.
 *
 * @param titles - The titles.
 * @returns Each such title, with the words at fault.
 */
function faults(titles: ReadonlyArray<Placed>): Array<string> {
  return titles.flatMap(({ at, title }) => {
    const words = wordsWithoutCapital(title);
    return words.length === 0 ? [] : [`${at} "${title}": ${words.join(", ")}`];
  });
}

describe("a title", () => {
  test("has a capital on every word but the small ones inside it", () => {
    assert.deepEqual(wordsWithoutCapital("Your Transaction"), []);
    assert.deepEqual(wordsWithoutCapital("Your transaction"), ["transaction"]);
    assert.deepEqual(wordsWithoutCapital("Stake Gofurs del Sol"), []);
    assert.deepEqual(wordsWithoutCapital("The Cost of a Stake"), []);
  });

  test("has one on its first word, its last, and the first after a colon, however small", () => {
    assert.deepEqual(wordsWithoutCapital("the Pool"), ["the"]);
    assert.deepEqual(wordsWithoutCapital("What It Is Made of"), ["of"]);
    assert.deepEqual(wordsWithoutCapital("Rewards: a Summary"), ["a"]);
  });

  test("has one on both halves of a word with a hyphen, and leaves a name as it is written", () => {
    assert.deepEqual(wordsWithoutCapital("The Lock-up Ends"), ["Lock-up"]);
    assert.deepEqual(wordsWithoutCapital("The Lock-Up Ends"), []);
    assert.deepEqual(wordsWithoutCapital("Your sGOFURS (Unwrapped)"), []);
  });

  test("is no question: that is written as a sentence", () => {
    assert.deepEqual(wordsWithoutCapital("What does it cost?"), []);
  });
});

describe("the app's titles", () => {
  test("are written as titles on every page", () => {
    const found = headings();
    assert.ok(found.length > 100, `only ${found.length} headings were read`);
    assert.deepEqual(faults(found), []);
  });

  test("are written as titles in the page's code", () => {
    const found = titlesInCode();
    assert.ok(found.length > 5, `only ${found.length} titles were read`);
    assert.deepEqual(faults(found), []);
  });

  test("are written as titles where the page's code puts them together", () => {
    const found = titlesPutTogether();
    assert.ok(
      found.some(({ title }) => title.startsWith("Holders Number 1 to 1, ")),
      found.map(({ title }) => title).join("; "),
    );
    assert.deepEqual(faults(found), []);
  });
});
