/**
 * Test helper: the titles, the buttons and the labels of the app, as its
 * markup and its code write them.
 *
 * A label names a figure, a field, a column or a control: also one that
 * only a screen reader says, or that shows when a pointer rests on an
 * icon. The words of a circle-i, a lone "i", belong to no label. Files
 * are read as text, and a number stands for each value in a text.
 *
 * @module
 */
import { docsFilesIn } from "./docs-files.ts";
import {
  classesOf,
  type MarkupElement,
  type MarkupNode,
  readMarkup,
} from "./page-markup.ts";
import { repositoryText } from "./scripts-repository.ts";

/** The folder the pages and their code are written in. */
const UI = "app/staking/ui";

/** The page the app runs in. */
const APP_PAGE = `${UI}/index.html`;

/** The module that names the pool's accounts. */
const NAMED_ACCOUNTS = "lib/staking/named-accounts.ts";

/** A heading of any level. */
const HEADING = /^h[1-6]$/;

/** The elements whose words are a button's or a label's. */
const LABELS: ReadonlySet<string> = new Set([
  "button",
  "dt",
  "label",
  "summary",
  "th",
]);

/** The classes of what looks like a button, or stands as a label does. */
const LABEL_CLASSES: ReadonlySet<string> = new Set([
  "gofurs-address-label",
  "gofurs-button",
  "gofurs-calendar-title",
  "gofurs-menu-item",
  "gofurs-skip",
  "gofurs-tag",
  "gofurs-wallet-label",
]);

/** The attributes that name a control, or a figure of a table. */
const NAMING = ["aria-label", "data-label", "placeholder", "title"] as const;

/** A title in the code: a text in quotes, of its own line. */
const TITLES_IN_CODE = /(?:\btitle: |\bTITLE =\s+)"([^"]+)"/g;

/** A function whose every text is a title or a label, or a part of one. */
const TITLING =
  /^(?:export )?function (?:choiceLabel|namesOf|presetLabel|titleOf)\(.*?^\}/gms;

/** A label in the code: what a key that names one holds. */
const LABELS_IN_CODE =
  /\b(?:axis|button|heading|label|text|verb): (?:"([^"\n]{2,})"|`([^`\n]+)`)|\babout: "(About [^"\n]+)"|\bnone: "(No [^"\n]+)"/g;

/** What the code writes on a button or into a label, or adds to one. */
const WRITTEN =
  /(?:\b(?:button|explorer|label|news|page|sign)|-(?:label|what)"\))\.textContent =\s([^;]+);/g;

/** Where one text goes on in the next. */
const JOINED = /["`]\s*\+\s*["`]/g;

/** A text in quotes, or with values in it. One that a value is compared to is
 * passed over: none of the pattern's groups holds it. */
const TEXT = /=== "[^"\n]*"|"([^"\n]{2,})"|`([^`\n]+)`/g;

/** A title or a label, and where it stands. */
export interface Placed {
  /** The file, with the line where the text is markup. */
  readonly at: string;
  /** The words. */
  readonly title: string;
}

/**
 * Reads the words of an element, without those of the circle-i's in it.
 *
 * @param node - The element, or a text.
 * @returns Its words, on one line.
 */
function wordsOf(node: MarkupNode): string {
  const read = (part: MarkupNode): string =>
    typeof part === "string"
      ? part
      : classesOf(part).includes("gofurs-info")
        ? ""
        : part.children.map(read).join("");
  return read(node).replaceAll(/\s+/g, " ").trim();
}

/**
 * Reads the texts that a pattern finds in the code.
 *
 * @param code - The code.
 * @param pattern - The pattern: one of its groups holds each text.
 * @returns The texts, a number for each value in one, and for the words
 *   that one goes on after.
 */
function textsIn(code: string, pattern: RegExp): Array<string> {
  return [...code.matchAll(pattern)]
    .flatMap(([, ...groups]) => groups.filter((group) => group !== undefined))
    .map((text) => text.replaceAll(/\$\{[^}]*\}/g, "1").replace(/^ /, "1 "));
}

/**
 * Lists the headings of every page.
 *
 * @returns Each heading, with its page and line.
 */
export function headings(): Array<Placed> {
  return docsFilesIn(UI, ".html").flatMap((file) =>
    readMarkup(repositoryText(file))
      .elements.filter(({ name }) => HEADING.test(name))
      .map((heading) => ({
        at: `${file}:${heading.line}`,
        title: wordsOf(heading),
      })),
  );
}

/**
 * Lists the buttons and the labels in the app's markup.
 *
 * @returns Each one's words, with its line; and each name that a control
 *   has for a screen reader, or for a pointer that rests on it.
 */
export function labelsInMarkup(): Array<Placed> {
  const isLabel = (element: MarkupElement): boolean =>
    (LABELS.has(element.name) && !classesOf(element).includes("gofurs-info")) ||
    classesOf(element).some((name) => LABEL_CLASSES.has(name));
  return readMarkup(repositoryText(APP_PAGE)).elements.flatMap((element) =>
    [
      isLabel(element) ? wordsOf(element) : "",
      ...NAMING.map((name) => element.attributes.get(name) ?? ""),
    ]
      .filter((title) => /\p{L}/u.test(title))
      .map((title) => ({ at: `${APP_PAGE}:${element.line}`, title })),
  );
}

/**
 * Lists the headings of the columns in the other pages' tables.
 *
 * @returns Each heading, with its page and line.
 */
export function columnsOfDocuments(): Array<Placed> {
  return docsFilesIn(UI, ".html")
    .filter((file) => file !== APP_PAGE)
    .flatMap((file) =>
      readMarkup(repositoryText(file))
        .elements.filter(({ attributes }) => attributes.get("scope") === "col")
        .map((column) => ({
          at: `${file}:${column.line}`,
          title: wordsOf(column),
        })),
    );
}

/**
 * Lists the titles the page's code writes.
 *
 * @returns Each title, with its module.
 */
export function titlesInCode(): Array<Placed> {
  return docsFilesIn(UI, ".ts").flatMap((at) =>
    textsIn(repositoryText(at), TITLES_IN_CODE).map((title) => ({ at, title })),
  );
}

/**
 * Lists the titles and the labels that a function of the page's code
 * puts together.
 *
 * @returns Each one, with its module.
 */
export function titlesPutTogether(): Array<Placed> {
  return docsFilesIn(UI, ".ts").flatMap((at) =>
    [...repositoryText(at).matchAll(TITLING)]
      .flatMap(([titling]) => textsIn(titling.replaceAll(JOINED, ""), TEXT))
      .filter((title) => title.includes(" "))
      .map((title) => ({ at, title })),
  );
}

/**
 * Lists the buttons' words and the labels that the code writes: the
 * page's, and the server's names of the pool's accounts.
 *
 * @returns Each one, with its module.
 */
export function labelsInCode(): Array<Placed> {
  return [...docsFilesIn(UI, ".ts"), NAMED_ACCOUNTS].flatMap((at) => {
    const code = repositoryText(at);
    return [
      ...textsIn(code, LABELS_IN_CODE),
      ...[...code.matchAll(WRITTEN)].flatMap(([, written]) =>
        textsIn(String(written), TEXT),
      ),
    ].map((title) => ({ at, title }));
  });
}
