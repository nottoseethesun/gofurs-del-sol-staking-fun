/**
 * Tests that the User Manual calls the parts of the app by the names
 * they have in the app.
 *
 * The manual sets a name in `<em>`: a button, a menu's entry, a figure,
 * a status. A reader looks for that very text on the page. So each such
 * name has to be written on the page, or in the code that writes the
 * page's words, or in the settings. The names of other programs'
 * controls are listed here, each with the program it belongs to.
 *
 * The page is read as it is written, before the build puts parts of the
 * manual into it: a name that only the manual uses is on no page.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { docsFilesIn } from "./helpers/docs-files.ts";
import { PAGE_FOLDER, pageSourceText } from "./helpers/page-built.ts";
import { readMarkup, textOf } from "./helpers/page-markup.ts";
import { repositoryText } from "./helpers/scripts-repository.ts";

/** The folders whose code writes words that the page shows. */
const WORD_FOLDERS: ReadonlyArray<string> = [
  PAGE_FOLDER,
  "app/staking/server",
  "lib/chain",
  "lib/staking",
];

/** The folder of the settings, some of which name things on the page. */
const SETTINGS = "config/defaults";

/** The attributes that name a control, or say what it is. */
const NAMING: ReadonlyArray<string> = ["aria-label", "title", "placeholder"];

/** A comment in code, which no reader of the page sees. */
const COMMENT = /\/\*[\s\S]*?\*\//g;

/** Where a text is broken over two lines of code. */
const JOINED = /["`]\s*\+\s*["`]/g;

/**
 * Names that the page puts together from a value, each an example in the
 * manual: how the text begins in the code, and what the example is.
 */
const PUT_TOGETHER: ReadonlyMap<string, RegExp> = new Map([
  ["`Stake ${", /^Stake \d/],
  ["`View on ${", /^View on \S+$/],
  ["`Get a Key From ${", /^Get a Key From \S+$/],
]);

/** The controls of other programs that the manual names. */
const ELSEWHERE: ReadonlyMap<string, string> = new Map([
  ["Allow Launching", "the desktop of Ubuntu"],
  ["Import & export", "Google Calendar"],
  ["Open & Export", "Outlook"],
  ["Import/Export", "Outlook"],
  ["Add calendar", "Outlook"],
  ["Upload from file", "Outlook"],
  ["Advanced", "Safari"],
  ["Show features for web developers", "Safari"],
  ["Console", "a browser's developer tools"],
  ["Verbose", "a browser's developer tools"],
]);

/**
 * Writes a text with each run of white space as one space.
 *
 * @param text - The text.
 * @returns The text, on one line.
 */
function flat(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/**
 * Collects the words the page can show.
 *
 * @returns The text of every element of the page and of the
 *   Disclosure, the names of its controls, the code that writes words
 *   on it, with no comments, and the settings: each on a line.
 */
function wordsOfPage(): string {
  const elements = [
    pageSourceText(),
    repositoryText(`${PAGE_FOLDER}/disclosure.html`),
  ].flatMap((html) => readMarkup(html).elements);
  return [
    ...elements.map(textOf),
    ...elements.flatMap((element) =>
      NAMING.flatMap((name) => flat(element.attributes.get(name) ?? "")),
    ),
    ...WORD_FOLDERS.flatMap((folder) => docsFilesIn(folder, ".ts")).map(
      (file) =>
        flat(repositoryText(file).replace(COMMENT, " ").replace(JOINED, "")),
    ),
    ...docsFilesIn(SETTINGS, ".json").map((file) => flat(repositoryText(file))),
  ].join("\n");
}

/**
 * Lists the names the manual sets apart from its own words.
 *
 * @returns Each name, with the lines it stands on.
 */
function namesInManual(): Map<string, Array<number>> {
  const names = new Map<string, Array<number>>();
  const manual = readMarkup(repositoryText(`${PAGE_FOLDER}/user-manual.html`));
  for (const element of manual.elements) {
    if (element.name === "em") {
      const name = textOf(element);
      names.set(name, [...(names.get(name) ?? []), element.line]);
    }
  }
  return names;
}

/**
 * Whether the page puts a name together from a value.
 *
 * @param name - The name.
 * @param page - The words the page can show.
 * @returns Whether it does.
 */
function isPutTogether(name: string, page: string): boolean {
  return [...PUT_TOGETHER].some(
    ([lead, example]) => example.test(name) && page.includes(lead),
  );
}

describe("the names in the User Manual", () => {
  test("are those the app shows, but for the names of other programs' controls", () => {
    const page = wordsOfPage();
    const names = [...namesInManual()];
    assert.ok(names.length > 0, "the manual names nothing");
    const unknown = names
      .filter(
        ([name]) =>
          !page.includes(name) &&
          !ELSEWHERE.has(name) &&
          !isPutTogether(name, page),
      )
      .map(([name, lines]) => `"${name}" (line ${lines.join(", ")})`);
    assert.deepEqual(unknown, [], "names that the app does not show");
  });

  test("of other programs' controls are each still in the manual", () => {
    const names = namesInManual();
    const gone = [...ELSEWHERE.keys()].filter((name) => !names.has(name));
    assert.deepEqual(gone, []);
  });
});
