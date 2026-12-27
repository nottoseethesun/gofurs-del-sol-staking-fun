/**
 * Tests that the app is called by its whole name, "Gofurs del Sol
 * Staking Fun", in every file of the repository. Without its last word
 * the name reads like that of an official app of Gofurs, which this is
 * not.
 *
 * The name can be split over two lines, by the mark a comment's lines
 * start with, or by a tag, as in the page's header. So a file is read
 * with whatever stands between two words taken for one space. Every
 * file is read as text, and nothing is written.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { GALLERY } from "./helpers/docs-files.ts";
import {
  classesOf,
  descendantsOf,
  readMarkup,
  textOf,
  type MarkupElement,
} from "./helpers/page-markup.ts";
import {
  repositoryList,
  repositoryText,
} from "./helpers/scripts-repository.ts";

/** The app's name. */
const NAME = "Gofurs del Sol Staking Fun";

/** The pages, each with the title a browser's tab shows for it. */
const PAGES: ReadonlyArray<readonly [string, string]> = [
  ["app/staking/ui/index.html", NAME],
  ["app/staking/ui/user-manual.html", `User Manual: ${NAME}`],
  ["app/staking/ui/disclosure.html", `Disclosure: ${NAME}`],
  [GALLERY, `Gallery: ${NAME}`],
];

/**
 * Finds each place of a text that calls the app by less than its name.
 *
 * @param text - The text of a file.
 * @returns For each such place, the words from there on.
 */
function cutShort(text: string): Array<string> {
  const words = text
    /*- A blank line parts two paragraphs, so no name goes over it. */
    .replace(/\n[^\S\n]*\n/g, " ¶ ")
    .replace(/<\/?(?:a|code|em|span|strong)\b[^<>]*>/g, " ")
    .replace(/[\s*#>/|"+]+/g, " ");
  /*- Written so that this pattern is not itself the name cut short. */
  return [...words.matchAll(/Gofurs del Sol (?!Staking Fun\b)Staking/g)].map(
    (match) => words.slice(match.index, match.index + 60),
  );
}

describe("the app's name", () => {
  test("is whole in every file of the repository", () => {
    const found = repositoryList().flatMap((file) =>
      cutShort(repositoryText(file)).map((words) => `${file}: ${words}`),
    );
    assert.deepEqual(found, []);
  });

  test("is seen cut short on one line, over two, in a comment and around a tag", () => {
    const short = NAME.replace(/ Fun$/, "");
    const [first, last] = [short.replace(/ Staking$/, ""), "Staking"];
    for (const text of [
      `${short} is an app`,
      `the settings of ${first}\n${last}, in a checkout`,
      ` * The code of ${first}\n * ${last}: its parts`,
      `>${first}\n  <span class="gofurs-brand-app">${last}</span></strong`,
    ]) {
      assert.equal(cutShort(text).length, 1, text);
      assert.deepEqual(cutShort(text.replace(last, `${last} Fun`)), [], text);
    }
    assert.deepEqual(cutShort(`the pool of ${first}\n\n## ${last}\n`), []);
    assert.deepEqual(cutShort(`${first} staking is the activity`), []);
  });

  for (const [page, title] of PAGES) {
    test(`is in the title and the header of ${page}`, () => {
      const { elements } = readMarkup(repositoryText(page));
      const titles = elements.filter((element) => element.name === "title");
      const isBrand = (element: MarkupElement): boolean =>
        classesOf(element).includes("gofurs-brand-name");
      const [header] = elements.filter((element) => element.name === "header");
      assert.ok(header, "the page has no header");
      assert.deepEqual(titles.map(textOf), [title]);
      assert.deepEqual(descendantsOf(header).filter(isBrand).map(textOf), [
        NAME,
      ]);
      /*- A dialog may show the name once more, as About does. */
      for (const brand of elements.filter(isBrand)) {
        assert.equal(textOf(brand), NAME, `line ${brand.line}`);
      }
    });
  }

  test("is the README's title, and opens the package's description", () => {
    assert.equal(repositoryText("README.md").split("\n", 1)[0], `# ${NAME}`);
    const manifest = JSON.parse(repositoryText("package.json")) as {
      readonly description?: unknown;
    };
    assert.ok(String(manifest.description).startsWith(`${NAME}: `));
  });
});
