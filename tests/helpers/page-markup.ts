/**
 * Test helper: an HTML file's elements, read without a browser.
 *
 * The tests of the page's markup and of the User Manual ask plain
 * questions of a file: which ids it holds, where its links lead, what
 * stands in a menu. This module reads the file's text into a tree of
 * elements for them.
 *
 * It reads the HTML the project's pages are written in, which
 * html-validate keeps well formed: every element that can hold
 * something is closed by its own end tag. Markup that is not nested so
 * stops the read, with the line. A `<template>`'s content is read as
 * the template's children, so a test sees the rows the page clones
 * too. What a `<script>` or a `<style>` holds is kept as text.
 *
 * @module
 */
import assert from "node:assert/strict";

/** A node of a document: an element, or a run of text. */
export type MarkupNode = MarkupElement | string;

/** One element of a document. */
export interface MarkupElement {
  /** The tag's name, in lower case. */
  readonly name: string;
  /** Its attributes by name, in lower case; a bare one is empty. */
  readonly attributes: ReadonlyMap<string, string>;
  /** The line its start tag begins on, counted from 1. */
  readonly line: number;
  /** What it holds, in order: elements, and text with entities read. */
  readonly children: ReadonlyArray<MarkupNode>;
}

/** A document, as read. */
export interface Markup {
  /** The elements at the top, in order. */
  readonly roots: ReadonlyArray<MarkupElement>;
  /** Every element, in the document's order. */
  readonly elements: ReadonlyArray<MarkupElement>;
}

/** An element while its children are still being read. */
interface OpenElement extends MarkupElement {
  readonly children: Array<MarkupNode>;
}

/** Where a read of a text stands. */
interface Cursor {
  readonly text: string;
  at: number;
}

/** The elements that hold nothing, and have no end tag. */
const VOID: ReadonlySet<string> = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "source",
  "track",
  "wbr",
]);

/** The elements whose content is text, whatever it looks like. */
const RAW: ReadonlySet<string> = new Set(["script", "style"]);

/** The named characters the project's pages write. */
const ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
  hellip: "…",
  times: "×",
};

/** A character written by its name or its number. */
const ENTITY = /&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi;

/** Where markup begins: a comment, a declaration, or a tag. */
const MARKUP_START = /<(?:!|\/|[a-z])/gi;

/** A run of white space, which may be empty. */
const SPACE = /\s*/y;

/** The name of a tag or of an attribute. */
const NAME = /[^\s"'<>/=]+/y;

/** An attribute's value: in either kind of quotes, or bare. */
const VALUE = /"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)/y;

/**
 * Reads the characters a text writes by name or by number.
 *
 * @param text - The text, as the file holds it.
 * @returns The text, with each such character in its place. A name
 *   this module does not know stays as written.
 */
function decoded(text: string): string {
  return text.replace(ENTITY, (whole: string, name: string) => {
    if (name.startsWith("#x") || name.startsWith("#X")) {
      return String.fromCodePoint(Number.parseInt(name.slice(2), 16));
    }
    if (name.startsWith("#")) {
      return String.fromCodePoint(Number.parseInt(name.slice(1), 10));
    }
    return ENTITIES[name.toLowerCase()] ?? whole;
  });
}

/**
 * Takes what a pattern matches where the read stands, and moves on.
 *
 * @param cursor - Where the read stands.
 * @param pattern - A sticky pattern.
 * @returns The match; `null`, with the read left in place, for none.
 */
function take(cursor: Cursor, pattern: RegExp): RegExpExecArray | null {
  pattern.lastIndex = cursor.at;
  const match = pattern.exec(cursor.text);
  if (match !== null) {
    cursor.at = pattern.lastIndex;
  }
  return match;
}

/**
 * Builds a counter of lines for one text. It counts on from the last
 * place asked for, so the places must be asked for in rising order.
 *
 * @param text - The text.
 * @returns Given a place in the text, the line it is on, from 1.
 */
function lineCounter(text: string): (offset: number) => number {
  let line = 1;
  let counted = 0;
  return (offset) => {
    for (let at = counted; at < offset; at += 1) {
      if (text[at] === "\n") {
        line += 1;
      }
    }
    counted = Math.max(counted, offset);
    return line;
  };
}

/**
 * Reads a start tag's attributes, up to the tag's end.
 *
 * @param cursor - Where the read stands: after the tag's name.
 * @returns The attributes, by name in lower case.
 */
function readAttributes(cursor: Cursor): Map<string, string> {
  const attributes = new Map<string, string>();
  for (;;) {
    take(cursor, SPACE);
    const name = take(cursor, NAME);
    if (name === null) {
      return attributes;
    }
    take(cursor, SPACE);
    let value = "";
    if (cursor.text[cursor.at] === "=") {
      cursor.at += 1;
      take(cursor, SPACE);
      const read = take(cursor, VALUE);
      value = read?.[1] ?? read?.[2] ?? read?.[3] ?? "";
    }
    attributes.set(name[0].toLowerCase(), decoded(value));
  }
}

/**
 * Moves the read past the `>` that ends a tag.
 *
 * @param cursor - Where the read stands: inside the tag.
 * @param line - The tag's line, for the message.
 * @returns Whether the tag closes itself, as `<br />` does.
 * @throws {Error} When the text ends before the tag does.
 */
function endOfTag(cursor: Cursor, line: number): boolean {
  const end = cursor.text.indexOf(">", cursor.at);
  if (end === -1) {
    throw new Error(`line ${line}: a tag is never ended`);
  }
  const selfClosing = cursor.text[end - 1] === "/";
  cursor.at = end + 1;
  return selfClosing;
}

/**
 * Takes the text a `<script>` or a `<style>` holds, up to its end tag.
 *
 * @param cursor - Where the read stands: after the start tag.
 * @param name - The element's name.
 * @returns The text, as written.
 */
function rawText(cursor: Cursor, name: string): string {
  const close = cursor.text.toLowerCase().indexOf(`</${name}`, cursor.at);
  const end = close === -1 ? cursor.text.length : close;
  const text = cursor.text.slice(cursor.at, end);
  cursor.at = end;
  return text;
}

/**
 * Closes the element an end tag names.
 *
 * @param open - The elements still open, the innermost last.
 * @param name - The name the end tag gives.
 * @param line - The end tag's line.
 * @throws {Error} When the innermost open element has another name.
 */
function close(open: Array<OpenElement>, name: string, line: number): void {
  const top = open.pop();
  if (top === undefined) {
    throw new Error(`line ${line}: </${name}> closes nothing`);
  }
  if (top.name !== name) {
    throw new Error(
      `line ${line}: </${name}> stands where <${top.name}>, ` +
        `opened on line ${top.line}, must be closed first`,
    );
  }
}

/**
 * Reads an HTML document into its elements.
 *
 * @param html - The document's text.
 * @returns The elements, as a tree and in one list.
 * @throws {Error} When an element is closed out of turn, or never.
 */
export function readMarkup(html: string): Markup {
  const cursor: Cursor = { text: html, at: 0 };
  const lineOf = lineCounter(html);
  const roots: Array<MarkupElement> = [];
  const elements: Array<MarkupElement> = [];
  const open: Array<OpenElement> = [];
  const addText = (text: string): void => {
    if (text !== "") {
      open.at(-1)?.children.push(text);
    }
  };
  const startTag = (line: number): void => {
    const name = (take(cursor, NAME)?.[0] ?? "").toLowerCase();
    const attributes = readAttributes(cursor);
    const selfClosing = endOfTag(cursor, line);
    const element: OpenElement = { name, attributes, line, children: [] };
    (open.at(-1)?.children ?? roots).push(element);
    elements.push(element);
    if (RAW.has(name) && !selfClosing) {
      element.children.push(rawText(cursor, name));
    }
    if (!VOID.has(name) && !selfClosing) {
      open.push(element);
    }
  };
  while (cursor.at < html.length) {
    MARKUP_START.lastIndex = cursor.at;
    const start = MARKUP_START.exec(html)?.index ?? html.length;
    addText(decoded(html.slice(cursor.at, start)));
    cursor.at = start;
    const line = lineOf(start);
    if (html.startsWith("<!--", start)) {
      const end = html.indexOf("-->", start + 4);
      cursor.at = end === -1 ? html.length : end + 3;
    } else if (html.startsWith("<!", start)) {
      endOfTag(cursor, line);
    } else if (html.startsWith("</", start)) {
      cursor.at = start + 2;
      const name = (take(cursor, NAME)?.[0] ?? "").toLowerCase();
      endOfTag(cursor, line);
      close(open, name, line);
    } else if (start < html.length) {
      cursor.at = start + 1;
      startTag(line);
    }
  }
  const unclosed = open.at(-1);
  if (unclosed !== undefined) {
    throw new Error(
      `line ${unclosed.line}: <${unclosed.name}> is never closed`,
    );
  }
  return { roots, elements };
}

/**
 * Lists every element inside an element.
 *
 * @param element - The element.
 * @returns The elements it holds, at any depth, in the document's
 *   order.
 */
export function descendantsOf(element: MarkupElement): Array<MarkupElement> {
  return element.children.flatMap((child) =>
    typeof child === "string" ? [] : [child, ...descendantsOf(child)],
  );
}

/**
 * Reads the text an element shows.
 *
 * @param node - The element, or a run of text.
 * @returns Its text and that of every element in it, with each run of
 *   white space as one space, and none at either end.
 */
export function textOf(node: MarkupNode): string {
  const whole = (part: MarkupNode): string =>
    typeof part === "string" ? part : part.children.map(whole).join("");
  return whole(node).replace(/\s+/g, " ").trim();
}

/**
 * Lists an element's classes.
 *
 * @param element - The element.
 * @returns Each class its `class` attribute names; none without one.
 */
export function classesOf(element: MarkupElement): Array<string> {
  return (element.attributes.get("class") ?? "")
    .split(/\s+/)
    .filter((name) => name !== "");
}

/**
 * Lists the elements an element holds itself.
 *
 * @param element - The element.
 * @returns Its children that are elements, in order.
 */
export function elementsIn(element: MarkupElement): Array<MarkupElement> {
  return element.children.filter((child) => typeof child !== "string");
}

/**
 * Finds the elements that carry an id.
 *
 * @param markup - The document.
 * @param id - The id.
 * @returns Every element whose `id` is that one: a well-formed document
 *   has one at most.
 */
export function withId(markup: Markup, id: string): Array<MarkupElement> {
  return markup.elements.filter(
    (element) => element.attributes.get("id") === id,
  );
}

/**
 * Finds the one element with an id.
 *
 * @param markup - The document.
 * @param id - The id.
 * @returns The element. A test fails here when there is none, or more
 *   than one.
 */
export function theElement(markup: Markup, id: string): MarkupElement {
  const [found, ...more] = withId(markup, id);
  assert.ok(found, `no element has the id "${id}"`);
  assert.equal(more.length, 0, `more than one element has the id "${id}"`);
  return found;
}

/**
 * Lists what stands under a heading.
 *
 * @param markup - The document.
 * @param heading - The heading: an `h1` to `h6` of the document.
 * @returns Every element after the heading, in the document's order,
 *   up to the next heading of any level.
 */
export function partUnder(
  markup: Markup,
  heading: MarkupElement,
): Array<MarkupElement> {
  const from = markup.elements.indexOf(heading) + 1;
  const next = markup.elements.findIndex(
    (element, index) => index >= from && /^h[1-6]$/.test(element.name),
  );
  return markup.elements.slice(from, next === -1 ? undefined : next);
}
