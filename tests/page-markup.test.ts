/**
 * Tests of the markup the project's pages are written in: under
 * `app/staking/ui/` the app's page (`index.html`), the User Manual and
 * the Disclosure, and the Gallery, which the published site alone has.
 *
 * They cover the header's Help and Settings menus, the dialog that
 * shows the Disclosure, the links from one page to a place in
 * another, and the rules every page keeps: no style and no script of
 * its own, the one dark theme from the one stylesheet, every class
 * with the project's prefix, and no new tab that can reach back into
 * the page that opened it. The one block of data, the settings the
 * client starts with, is no script: a browser never runs it. Three
 * templates of the app's page alone are left out of one check of the
 * HTML lint, each by a comment: the page code writes the words of the
 * one button each holds.
 *
 * The pages are read as text and never changed. No browser is used.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { SETTINGS_BLOCK } from "../lib/config/settings-block.ts";
import { includesOf } from "../scripts/build-page/assemble.ts";
import { docsPages, GALLERY } from "./helpers/docs-files.ts";
import {
  classesOf,
  descendantsOf,
  readMarkup,
  textOf,
  theElement,
  withId,
  type Markup,
  type MarkupElement,
} from "./helpers/page-markup.ts";
import { repositoryText } from "./helpers/scripts-repository.ts";

/** The folder the pages are written in. */
const UI = "app/staking/ui";

/** The app's page. */
const APP_PAGE = `${UI}/index.html`;

/** The User Manual. */
const MANUAL = `${UI}/user-manual.html`;

/**
 * The templates of the app's page that the HTML lint's check for a
 * button's words leaves out. Each holds one button, and the page code
 * writes its words.
 */
const WORDS_FROM_PAGE_CODE = [
  "gofurs-preset-template",
  "gofurs-wallet-option-template",
  "gofurs-choice-template",
];

/** The comment that leaves what a template holds out of that check. */
const LEFT_OUT =
  "<!-- [html-validate-disable-block text-content: the page code writes the button's words] -->";

/** How every class of the project begins. */
const CLASS_PREFIX = "gofurs-";

/** The place at a page's very top. Every browser knows it by itself. */
const TOP = "top";

/** A page's file, as a link names it. */
const PAGE_FILE = /^\/?[a-z0-9-]+\.html$/;

/** A place in a page, as a link names it. */
interface Place {
  /** The page's file; empty when the link's own page is meant. */
  readonly file: string;
  /** The id of the place. */
  readonly id: string;
}

/**
 * Tells whether an element is a block of data. A browser reads one, and
 * runs only what has no type or a script's type.
 *
 * @param element - The element.
 * @returns Whether it is.
 */
function isData(element: MarkupElement): boolean {
  return (
    element.name === "script" &&
    element.attributes.get("type") === "application/json" &&
    !element.attributes.has("src")
  );
}

/**
 * Reads a link to a place in a page.
 *
 * @param href - Where the link leads.
 * @returns The place; `null` when the link names no place, or leads
 *   to something that is not one of the pages.
 */
function placeOf(href: string): Place | null {
  const hash = href.indexOf("#");
  const named = hash === -1 ? "" : href.slice(0, hash);
  const id = hash === -1 ? "" : href.slice(hash + 1);
  if (id === "" || (named !== "" && !PAGE_FILE.test(named))) {
    return null;
  }
  return { file: named.startsWith("/") ? named.slice(1) : named, id };
}

/**
 * Reads a page.
 *
 * @param file - The page, from the repository's root.
 * @returns Its elements.
 */
function page(file: string): Markup {
  return readMarkup(repositoryText(file));
}

/**
 * Collects a page's ids.
 *
 * @param file - The page, from the repository's root.
 * @returns Every id the page holds.
 */
function idsOf(file: string): Set<string> {
  return new Set(
    page(file).elements.flatMap(
      (element) => element.attributes.get("id") ?? [],
    ),
  );
}

/**
 * Finds the menu a button of the header opens.
 *
 * @param markup - The app's page.
 * @param label - The button's name.
 * @returns The menu the button names.
 */
function menuOf(markup: Markup, label: string): MarkupElement {
  const button = markup.elements.find(
    (element) =>
      element.name === "button" &&
      element.attributes.has("commandfor") &&
      element.attributes.get("aria-label") === label,
  );
  assert.ok(button, `the page has no button "${label}" that opens a menu`);
  const [menu] = withId(markup, button.attributes.get("commandfor") ?? "");
  assert.ok(menu, `the button "${label}" names a menu the page lacks`);
  return menu;
}

/**
 * Lists the comments of a page that tell the HTML lint something.
 *
 * @param html - The page's text.
 * @returns Each such comment, after the tag that stands before it.
 */
function lintCommentsOf(html: string): Array<string> {
  return [...html.matchAll(/html-validate-/g)].map((found) => {
    const start = html.lastIndexOf("<!--", found.index);
    const end = html.indexOf("-->", found.index) + "-->".length;
    const tag = html.slice(html.lastIndexOf("<", start - 1), start).trim();
    return `${tag} ${html.slice(start, end)}`;
  });
}

/**
 * Lists every fault one rule finds, over all the pages.
 *
 * @param faultOf - Says what is wrong with an element; `null` for
 *   nothing.
 * @returns Each fault, with its page and line.
 */
function faults(
  faultOf: (element: MarkupElement) => string | null,
): Array<string> {
  return docsPages().flatMap((file) =>
    page(file).elements.flatMap((element) => {
      const fault = faultOf(element);
      return fault === null ? [] : [`${file}:${element.line} ${fault}`];
    }),
  );
}

describe("the app's page", () => {
  test("is found with the User Manual, the Disclosure and the Gallery", () => {
    assert.deepEqual(docsPages(), [
      `${UI}/disclosure.html`,
      APP_PAGE,
      MANUAL,
      GALLERY,
    ]);
  });

  test("the Help menu leads to the User Manual, Staking Mechanics, the FAQ and Troubleshooting", () => {
    const links = new Map(
      descendantsOf(menuOf(page(APP_PAGE), "Help"))
        .filter((element) => element.name === "a")
        .map((link) => [textOf(link), link.attributes.get("href") ?? ""]),
    );
    assert.equal(links.get("User Manual"), "/user-manual.html");
    assert.equal(links.get("FAQ"), "/user-manual.html#faq");
    for (const label of ["Staking Mechanics", "Troubleshooting"]) {
      assert.match(
        links.get(label) ?? "",
        /^\/user-manual\.html#./,
        `the Help menu's "${label}"`,
      );
    }
  });

  test("each item of the Help menu that leads into the manual is worded as the part it opens", () => {
    const manual = page(MANUAL);
    const links = descendantsOf(menuOf(page(APP_PAGE), "Help")).filter(
      (element) => element.name === "a",
    );
    for (const label of ["Staking Mechanics", "Troubleshooting"]) {
      const link = links.find((one) => textOf(one) === label);
      const id = placeOf(link?.attributes.get("href") ?? "")?.id ?? "";
      const [heading] = withId(manual, id);
      assert.equal(heading === undefined ? "" : textOf(heading), label);
    }
  });

  test("the Settings menu has Contract Addresses", () => {
    const items = descendantsOf(menuOf(page(APP_PAGE), "Settings"))
      .filter((element) => element.name === "button")
      .map(textOf);
    assert.ok(
      items.includes("Contract Addresses"),
      `the Settings menu has only ${items.join(", ")}`,
    );
  });

  test("the Disclosure is a dialog whose form has a button that accepts it", () => {
    const markup = page(APP_PAGE);
    const [dialog] = withId(markup, "gofurs-disclosure");
    assert.ok(dialog, 'the page has no id "gofurs-disclosure"');
    assert.equal(dialog.name, "dialog");
    const form = descendantsOf(dialog).find(
      (element) =>
        element.name === "form" &&
        element.attributes.get("method") === "dialog",
    );
    assert.ok(form, "the dialog has no form that closes it");
    const accept = descendantsOf(form).filter(
      (element) =>
        element.name === "button" &&
        element.attributes.get("value") === "accept",
    );
    assert.equal(accept.length, 1, "one button gives the answer accept");
    assert.equal(accept[0]?.attributes.get("type"), "submit");
    assert.notEqual(textOf(accept[0] ?? ""), "");
  });

  test("the Disclosure's text comes into the dialog from the Disclosure's own page", () => {
    const included = includesOf(repositoryText(APP_PAGE)).map(
      ({ file, region }) => `${file}#${region}`,
    );
    assert.ok(
      included.includes("disclosure.html#disclosure"),
      `the page includes only ${included.join(", ")}`,
    );
  });
});

describe("a link from one of the pages to a place in a page", () => {
  test("names an id the manual has, when it leads into the User Manual", () => {
    const ids = idsOf(MANUAL);
    let found = 0;
    const dangling = faults((element) => {
      const place = placeOf(element.attributes.get("href") ?? "");
      if (place?.file !== "user-manual.html") {
        return null;
      }
      found += 1;
      return ids.has(place.id)
        ? null
        : `leads to #${place.id}, which the manual lacks`;
    });
    assert.deepEqual(dangling, []);
    assert.ok(found > 0, "no page links to a place in the manual");
  });

  test("names an id of its own page or the page's top, when it names no other page", () => {
    for (const file of docsPages()) {
      const ids = idsOf(file);
      const dangling = page(file)
        .elements.map((element) => element.attributes.get("href") ?? "")
        .filter((href) => {
          const place = placeOf(href);
          return place?.file === "" && place.id !== TOP && !ids.has(place.id);
        });
      assert.deepEqual(dangling, [], `${file}: links to ids it lacks`);
    }
  });

  test("finds the page's top as the browser gives it: no element takes its name", () => {
    for (const file of docsPages()) {
      assert.ok(!idsOf(file).has(TOP), `${file}: an element has the id ${TOP}`);
    }
  });
});

describe("every page", () => {
  test("has no style of its own: no style attribute and no style element", () => {
    const styled = faults((element) => {
      if (element.attributes.has("style")) {
        return `<${element.name}> has a style attribute`;
      }
      return element.name === "style" ? "a <style> element" : null;
    });
    assert.deepEqual(styled, []);
  });

  test("has no script of its own: a script is a file, and no attribute holds code", () => {
    const scripted = faults((element) => {
      const handler = [...element.attributes.keys()].find((name) =>
        name.startsWith("on"),
      );
      if (handler !== undefined) {
        return `<${element.name}> has the attribute ${handler}`;
      }
      if (/^\s*javascript:/i.test(element.attributes.get("href") ?? "")) {
        return `<${element.name}> has code as its link`;
      }
      const inline =
        element.name === "script" &&
        !isData(element) &&
        (!element.attributes.has("src") || textOf(element) !== "");
      return inline ? "a <script> with code of its own" : null;
    });
    assert.deepEqual(scripted, []);
  });

  test("has no data in it but the place for the client's settings, empty until the build fills it and ahead of the client's script", () => {
    const data = docsPages().flatMap((file) =>
      page(file)
        .elements.filter(isData)
        .map((element) => [file, element.attributes, textOf(element)]),
    );
    const attributes = new Map([
      ["type", "application/json"],
      ["id", SETTINGS_BLOCK],
    ]);
    assert.deepEqual(data, [[APP_PAGE, attributes, "{}"]]);
    const scripts = page(APP_PAGE).elements.filter(
      ({ name }) => name === "script",
    );
    assert.deepEqual(
      scripts.map((element) => element.attributes.get("src") ?? "the settings"),
      ["the settings", "/app.js"],
    );
  });

  test("says that its colors are dark, and takes its styles from the one stylesheet", () => {
    for (const file of docsPages()) {
      const markup = page(file);
      const schemes = markup.elements
        .filter((element) => element.attributes.get("name") === "color-scheme")
        .map(
          (element) => `${element.name} ${element.attributes.get("content")}`,
        );
      assert.deepEqual(schemes, ["meta dark"], file);
      const sheets = markup.elements
        .filter((element) =>
          (element.attributes.get("rel") ?? "")
            .split(/\s+/)
            .includes("stylesheet"),
        )
        .map((element) => element.attributes.get("href") ?? "");
      assert.equal(sheets.length, 1, `${file}: ${sheets.join(", ")}`);
      assert.match(sheets[0] ?? "", /^\/?styles\.css$/, file);
    }
  });

  test("gives every class the project's prefix", () => {
    let classes = 0;
    const others = faults((element) => {
      classes += classesOf(element).length;
      const other = classesOf(element).filter(
        (name) => !name.startsWith(CLASS_PREFIX),
      );
      return other.length === 0 ? null : `class ${other.join(" ")}`;
    });
    assert.deepEqual(others, []);
    assert.ok(classes > 0, "no class was found in any page");
  });

  test("keeps every check of the HTML lint, but for three templates of the app's page, each with one button that the page code fills", () => {
    const comments = docsPages().flatMap((file) =>
      lintCommentsOf(repositoryText(file)).map((found) => `${file}: ${found}`),
    );
    assert.deepEqual(
      comments,
      WORDS_FROM_PAGE_CODE.map(
        (id) => `${APP_PAGE}: <template id="${id}"> ${LEFT_OUT}`,
      ),
    );
    const markup = page(APP_PAGE);
    for (const id of WORDS_FROM_PAGE_CODE) {
      const buttons = descendantsOf(theElement(markup, id)).filter(
        ({ name }) => name === "button",
      );
      assert.deepEqual(buttons.map(textOf), [""], id);
    }
  });

  test("gives every link that opens a new tab rel noopener", () => {
    let tabs = 0;
    const open = faults((element) => {
      if (element.attributes.get("target") !== "_blank") {
        return null;
      }
      tabs += 1;
      const rel = (element.attributes.get("rel") ?? "").split(/\s+/);
      return rel.includes("noopener")
        ? null
        : `<${element.name}> opens a new tab without rel="noopener"`;
    });
    assert.deepEqual(open, []);
    assert.ok(tabs > 0, "no link that opens a new tab was found");
  });
});
