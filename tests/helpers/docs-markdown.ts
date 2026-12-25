/**
 * Test helper: what a Markdown document says of its own shape. It
 * reads the headings, the anchor GitHub gives each, the table of
 * contents, the links, the images, the tables, a section's text and
 * its commands.
 *
 * It reads the Markdown the project's documents are written in:
 * headings begun with `#`, lists begun with `-`, tables with a bar at
 * each end of a row, and code between fences. A line inside a fence is
 * never read as a heading, a link, an image or a table's row.
 *
 * @module
 */

/** One heading of a document. */
export interface DocsHeading {
  /** How many `#` it is written with: 1 to 6. */
  readonly level: number;
  /** Its text, as written, with its marks for code and emphasis. */
  readonly text: string;
  /** The anchor GitHub gives it, without the `#`. */
  readonly anchor: string;
  /** Its line, counted from 1. */
  readonly line: number;
}

/** One entry of a document's table of contents. */
export interface DocsEntry {
  /** How deep it is nested: 0 for an entry at the list's edge. */
  readonly depth: number;
  /** Its link's text; the whole entry when it is not a link. */
  readonly text: string;
  /** The anchor its link names, without the `#`; empty for no link. */
  readonly anchor: string;
  /** Its line, counted from 1. */
  readonly line: number;
}

/** One link or image of a document. */
export interface DocsLink {
  /** Where it leads, as written. */
  readonly target: string;
  /** Whether it is an image. */
  readonly image: boolean;
  /** The line its address begins on, counted from 1. */
  readonly line: number;
}

/** The heading every table of contents stands under. */
export const CONTENTS_HEADING = "Table of Contents";

/** A line that opens or closes a block of code. */
const FENCE = /^\s*(`{3,}|~{3,})/;

/** A heading: its `#`s, then its text. */
const HEADING = /^(#{1,6})\s+(.*?)\s*$/;

/** A list's entry that is one link to an anchor of the same page. */
const LINKED_ENTRY = /^(\s*)[-*+]\s+\[(.*)\]\(#([^()\s]*)\)\s*$/;

/** Any entry of a list. */
const ENTRY = /^(\s*)[-*+]\s+(.*?)\s*$/;

/** Code inside a line, between backticks. */
const CODE_SPAN = /`[^`\n]*`/g;

/**
 * Where a link or an image leads: the address after its text, or an
 * address written alone between angle brackets.
 */
const TARGET = /\]\(\s*([^()\s]+)[^()]*\)|<(https?:[^<>\s]+)>/g;

/** The start of an image whose text runs to the end of what is read. */
const IMAGE_OPEN = /!\[[^\]]*$/;

/** What an anchor drops: all but letters, digits, `_`, `-`, spaces. */
const NOT_KEPT = /[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu;

/**
 * Splits a document into its lines, and marks those inside a fence.
 *
 * @param markdown - The document.
 * @returns Each line, with whether it is code: a fence's own two
 *   lines count as code too.
 */
function lines(markdown: string): Array<{ text: string; code: boolean }> {
  let fence: string | null = null;
  return markdown.split("\n").map((text) => {
    const mark = FENCE.exec(text)?.[1] ?? null;
    if (fence === null) {
      fence = mark;
      return { text, code: mark !== null };
    }
    if (mark !== null && mark.startsWith(fence)) {
      fence = null;
    }
    return { text, code: true };
  });
}

/**
 * Removes a document's code, and keeps everything else where it is.
 *
 * @param markdown - The document.
 * @returns The document, with each line inside a fence left empty,
 *   and each run of code inside a line turned to spaces.
 */
function withoutCode(markdown: string): string {
  return lines(markdown)
    .map((line) =>
      line.code
        ? ""
        : line.text.replace(CODE_SPAN, (code) => " ".repeat(code.length)),
    )
    .join("\n");
}

/**
 * Works out the anchor GitHub gives a heading. It is the heading's
 * text in lower case, without its punctuation, with a hyphen for each
 * space.
 *
 * @param text - The heading's text.
 * @returns The anchor, without the `#`, and before GitHub numbers a
 *   repeated one.
 */
export function docsSlug(text: string): string {
  return text.toLowerCase().replace(NOT_KEPT, "").replaceAll(" ", "-");
}

/**
 * Lists a document's headings.
 *
 * @param markdown - The document.
 * @returns Each heading, in order. A heading whose anchor an earlier
 *   one has takes `-1`, `-2` and so on after it, as GitHub writes it.
 */
export function docsHeadings(markdown: string): Array<DocsHeading> {
  const seen = new Map<string, number>();
  const headings: Array<DocsHeading> = [];
  lines(markdown).forEach((line, index) => {
    const match = line.code ? null : HEADING.exec(line.text);
    if (match === null) {
      return;
    }
    const text = String(match[2]);
    const slug = docsSlug(text);
    const before = seen.get(slug) ?? 0;
    seen.set(slug, before + 1);
    headings.push({
      level: String(match[1]).length,
      text,
      anchor: before === 0 ? slug : `${slug}-${before}`,
      line: index + 1,
    });
  });
  return headings;
}

/**
 * Takes one section of a document.
 *
 * @param markdown - The document.
 * @param heading - The section's heading, as {@link docsHeadings}
 *   lists it.
 * @returns The section's text: from the line after its heading, up to
 *   the next heading that is not deeper than its own.
 */
export function docsSection(markdown: string, heading: DocsHeading): string {
  const next = docsHeadings(markdown).find(
    (other) => other.line > heading.line && other.level <= heading.level,
  );
  return markdown
    .split("\n")
    .slice(heading.line, next === undefined ? undefined : next.line - 1)
    .join("\n");
}

/**
 * Lists the entries of a document's table of contents: the list under
 * its `## Table of Contents` heading.
 *
 * @param markdown - The document.
 * @returns Each entry, in order; `null` when the document has no such
 *   heading.
 */
export function docsContents(markdown: string): Array<DocsEntry> | null {
  const heading = docsHeadings(markdown).find(
    (one) => one.level === 2 && one.text === CONTENTS_HEADING,
  );
  if (heading === undefined) {
    return null;
  }
  const entries: Array<DocsEntry> = [];
  const indents: Array<number> = [];
  const section = lines(docsSection(markdown, heading));
  section.forEach((line, index) => {
    const linked = line.code ? null : LINKED_ENTRY.exec(line.text);
    const entry = line.code ? null : (linked ?? ENTRY.exec(line.text));
    if (entry === null) {
      return;
    }
    const indent = String(entry[1]).length;
    while (indents.length > 0 && (indents.at(-1) ?? 0) >= indent) {
      indents.pop();
    }
    entries.push({
      depth: indents.length,
      text: String(entry[2]),
      anchor: linked === null ? "" : String(linked[3]),
      line: heading.line + 1 + index,
    });
    indents.push(indent);
  });
  return entries;
}

/**
 * Lists where a document's links and images lead.
 *
 * @param markdown - The document.
 * @returns Each link written as `[text](address)`, each image written
 *   as `![text](address)`, and each address written alone as
 *   `<https://…>`, in order. Code is not read.
 */
export function docsLinks(markdown: string): Array<DocsLink> {
  const prose = withoutCode(markdown);
  return [...prose.matchAll(TARGET)].map((match) => {
    const before = prose.slice(0, match.index);
    return {
      target: match[1] ?? match[2] ?? "",
      image: match[1] !== undefined && IMAGE_OPEN.test(before),
      line: before.split("\n").length,
    };
  });
}

/**
 * Lists the rows of a text's tables.
 *
 * @param markdown - The text: a document, or a section of one.
 * @returns Each row's cells, trimmed, in order: a table's heading row
 *   too, but not the row of dashes under it.
 */
export function docsRows(markdown: string): Array<Array<string>> {
  return lines(markdown)
    .filter((line) => !line.code && line.text.trim().startsWith("|"))
    .map((line) =>
      line.text
        .trim()
        .replace(/^\||\|$/g, "")
        .split("|")
        .map((cell) => cell.trim()),
    )
    .filter((cells) => !cells.every((cell) => /^:?-+:?$/.test(cell)));
}

/**
 * Lists the lines of code a text holds between its fences.
 *
 * @param markdown - The text: a document, or a section of one.
 * @returns Each line of each block of code, without the fences'
 *   own lines, trimmed.
 */
export function docsCommands(markdown: string): Array<string> {
  return lines(markdown)
    .filter((line) => line.code && !FENCE.test(line.text))
    .map((line) => line.text.trim());
}

/**
 * Counts a text's words, as `wc -w` counts them.
 *
 * @param markdown - The text.
 * @returns How many runs of characters stand between white space. So
 *   a table's bar counts as a word, and so does an address.
 */
export function docsWordCount(markdown: string): number {
  return markdown.split(/\s+/).filter((run) => run !== "").length;
}
