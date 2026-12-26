/**
 * Tests that the page's code and the page's markup name the same
 * elements.
 *
 * The page's code looks every element up by its id, and makes each
 * repeating piece from a `<template>` of the page (`lib/ui/dom.ts`,
 * `lib/ui/template.ts`). It finds the parts of a piece by the name
 * the markup gives each in `data-part`. Each look-up names the class
 * of element the code expects. An id or a part the markup does not
 * have, or has on another kind of element, stops the page as it
 * starts or as it draws. No test here can start the page, for there
 * is no browser. So these tests read the code's look-ups and the
 * page's markup as text, and hold the one against the other.
 *
 * The page is put together as the build does it. An id or a part's
 * name the code makes up from a name it holds, and not one written
 * out in full, is not read here.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { docsFilesIn, docsText } from "./helpers/docs-files.ts";
import { PAGE_FOLDER, pageBuiltText } from "./helpers/page-built.ts";
import {
  descendantsOf,
  readMarkup,
  textOf,
  withId,
  type Markup,
  type MarkupElement,
} from "./helpers/page-markup.ts";

/** The folders of the code that runs in the page. */
const CODE_FOLDERS: ReadonlyArray<string> = [PAGE_FOLDER, "lib/ui"];

/** A block comment, where a call may be written as an example. */
const COMMENT = /\/\*[\s\S]*?\*\//g;

/** A look-up by an id that is written out in full, and its class. */
const LOOKUP = /\b(byId|cloneTemplate)\(\s*"([^"]+)",\s*(\w+)/g;

/** A look-up of a piece's part by a name that is written out in full. */
const PART = /\bpart\(\s*[\w.]+,\s*"([^"]+)",\s*(\w+)/g;

/** The name of the class of an HTML element, around the tag's name. */
const CLASS_NAME = /^HTML(\w+)Element$/;

/**
 * The tags of the classes that are not named for their one tag: an
 * `HTMLAnchorElement` is an `a`. Any other class is named for its
 * tag, as an `HTMLButtonElement` is a `button`.
 */
const TAGS: ReadonlyMap<string, ReadonlyArray<string>> = new Map([
  ["HTMLAnchorElement", ["a"]],
  ["HTMLDListElement", ["dl"]],
  ["HTMLHeadingElement", ["h1", "h2", "h3", "h4", "h5", "h6"]],
  ["HTMLImageElement", ["img"]],
  ["HTMLModElement", ["del", "ins"]],
  ["HTMLOListElement", ["ol"]],
  ["HTMLParagraphElement", ["p"]],
  ["HTMLQuoteElement", ["blockquote", "q"]],
  ["HTMLTableCaptionElement", ["caption"]],
  ["HTMLTableCellElement", ["td", "th"]],
  ["HTMLTableColElement", ["col", "colgroup"]],
  ["HTMLTableRowElement", ["tr"]],
  ["HTMLTableSectionElement", ["thead", "tbody", "tfoot"]],
  ["HTMLUListElement", ["ul"]],
]);

/** One look-up the page's code makes. */
interface Lookup {
  /** The file the call is written in. */
  readonly file: string;
  /** The function called: `byId` or `cloneTemplate`. */
  readonly call: string;
  /** The id asked for. */
  readonly id: string;
  /** The class of element the code expects. */
  readonly type: string;
}

/** The page as the browser gets it. */
interface Page {
  /** Its elements. */
  readonly markup: Markup;
  /** Every element that stands inside a template. */
  readonly inTemplates: ReadonlySet<MarkupElement>;
}

/**
 * Reads the look-ups the page's code makes.
 *
 * @param call - The function called: `byId` or `cloneTemplate`.
 * @returns Each such call that writes its id out in full.
 * @throws {Error} When none is found: then the code calls it another
 *   way, and these tests would check nothing.
 */
function lookups(call: string): Array<Lookup> {
  const found = CODE_FOLDERS.flatMap((folder) => docsFilesIn(folder, ".ts"))
    .flatMap((file) =>
      [...docsText(file).replace(COMMENT, "").matchAll(LOOKUP)].map(
        ([, called = "", id = "", type = ""]) => ({
          file,
          call: called,
          id,
          type,
        }),
      ),
    )
    .filter((lookup) => lookup.call === call);
  assert.ok(found.length > 0, `no call of ${call} was read from the code`);
  return found;
}

/**
 * Reads the parts the page's code asks its pieces for.
 *
 * @returns Each call of `part` that writes the part's name out in
 *   full, with the class of element it expects.
 * @throws {Error} When none is found: then the code calls it another
 *   way, and the test of the parts would check nothing.
 */
function partsAsked(): Array<{ file: string; name: string; type: string }> {
  const found = CODE_FOLDERS.flatMap((folder) =>
    docsFilesIn(folder, ".ts"),
  ).flatMap((file) =>
    [...docsText(file).replace(COMMENT, "").matchAll(PART)].map(
      ([, name = "", type = ""]) => ({ file, name, type }),
    ),
  );
  assert.ok(found.length > 0, "no call of part was read from the code");
  return found;
}

/**
 * Puts the page together, and notes what its templates hold.
 *
 * @returns The page.
 */
function builtPage(): Page {
  const markup = readMarkup(pageBuiltText());
  const inTemplates = new Set(
    markup.elements
      .filter((element) => element.name === "template")
      .flatMap(descendantsOf),
  );
  return { markup, inTemplates };
}

/**
 * Finds the elements a look-up by id can reach. The browser does not
 * look inside a template for an id.
 *
 * @param page - The page.
 * @param id - The id.
 * @returns Each element of that id that stands in no template.
 */
function reachable(page: Page, id: string): Array<MarkupElement> {
  return withId(page.markup, id).filter(
    (element) => !page.inTemplates.has(element),
  );
}

/**
 * Says whether an element of a tag is of a class, as the browser's
 * `instanceof` would.
 *
 * @param tag - The element's tag.
 * @param type - The class's name, such as `HTMLButtonElement`.
 * @returns Whether the browser makes that tag's element of that class.
 */
function isA(tag: string, type: string): boolean {
  if (type === "Element") {
    return true;
  }
  if (type === "HTMLElement") {
    return tag !== "svg";
  }
  const named = CLASS_NAME.exec(type)?.[1]?.toLowerCase();
  return (TAGS.get(type) ?? [named]).includes(tag);
}

/**
 * Lists the elements an element holds itself.
 *
 * @param element - The element.
 * @returns Its children that are elements, in order.
 */
function elementsIn(element: MarkupElement): Array<MarkupElement> {
  return element.children.filter((child) => typeof child !== "string");
}

describe("an id the page's code looks an element up by", () => {
  test("is the id of one element of the page, which stands in no template", () => {
    const page = builtPage();
    const faults = lookups("byId")
      .map(({ file, id }) => ({ file, id, found: reachable(page, id).length }))
      .filter(({ found }) => found !== 1)
      .map(({ file, id, found }) => `${file}: #${id} is ${found} elements`);
    assert.deepEqual(faults, []);
  });

  test("is on the kind of element the code expects there", () => {
    const page = builtPage();
    const faults = lookups("byId").flatMap(({ file, id, type }) =>
      reachable(page, id)
        .filter((element) => !isA(element.name, type))
        .map(
          (element) =>
            `${file}: #${id} is a <${element.name}> on line ${element.line} of the page, and no ${type}`,
        ),
    );
    assert.deepEqual(faults, []);
  });
});

describe("a template the page's code makes a piece from", () => {
  test("is one template of the page, which stands in no other template", () => {
    const page = builtPage();
    const faults = lookups("cloneTemplate")
      .filter(({ id }) => {
        const [found, ...more] = reachable(page, id);
        return found?.name !== "template" || more.length > 0;
      })
      .map(({ file, id }) => `${file}: #${id}`);
    assert.deepEqual(faults, []);
  });

  test("holds one element and nothing else, of the kind the code expects", () => {
    const page = builtPage();
    const faults = lookups("cloneTemplate").flatMap(({ file, id, type }) =>
      reachable(page, id).flatMap((template) => {
        const pieces = elementsIn(template);
        const [piece, ...more] = pieces;
        const fits =
          piece !== undefined &&
          more.length === 0 &&
          textOf(template) === textOf(piece) &&
          isA(piece.name, type);
        const held = pieces.map(({ name }) => `<${name}>`).join(", ");
        return fits
          ? []
          : [`${file}: #${id} holds ${held}, and not one ${type} alone`];
      }),
    );
    assert.deepEqual(faults, []);
  });
});

describe("a part the page's code asks a piece for", () => {
  test("is marked in the page's markup, on an element of the kind the code expects", () => {
    const tags = new Map<string, Array<string>>();
    for (const element of builtPage().markup.elements) {
      const name = element.attributes.get("data-part");
      if (name !== undefined) {
        tags.set(name, [...(tags.get(name) ?? []), element.name]);
      }
    }
    const faults = partsAsked()
      .filter(
        ({ name, type }) =>
          !(tags.get(name) ?? []).some((tag) => isA(tag, type)),
      )
      .map(
        ({ file, name, type }) =>
          `${file}: no ${type} of the page is marked data-part="${name}"`,
      );
    assert.deepEqual(faults, []);
  });
});

describe("the page as the browser gets it", () => {
  test("writes no id twice outside its templates, so that a look-up finds one element", () => {
    const page = builtPage();
    const lines = new Map<string, Array<number>>();
    for (const element of page.markup.elements) {
      const id = element.attributes.get("id");
      if (id !== undefined && !page.inTemplates.has(element)) {
        lines.set(id, [...(lines.get(id) ?? []), element.line]);
      }
    }
    const twice = [...lines]
      .filter(([, found]) => found.length > 1)
      .map(([id, found]) => `#${id} on lines ${found.join(", ")}`);
    assert.deepEqual(twice, []);
  });
});
