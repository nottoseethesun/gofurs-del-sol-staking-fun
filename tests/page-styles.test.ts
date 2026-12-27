/**
 * Tests of the pages' stylesheet (`app/staking/ui/styles.css`) against
 * the project's rules for CSS: never `!important`, every class with
 * the project's prefix, and each color code written once, in a custom
 * property named for the color.
 *
 * They also hold the stylesheet to what uses it: a custom property
 * the stylesheet reads with `var()`, or the page's code reads for the
 * charts' colors, is one the stylesheet sets. And they hold it to the
 * project's one theme, a dark one, to the colors of its titles and of its
 * scrollbars, and to the app's one least width.
 *
 * Every stylesheet in the pages' folder is held to the rules, so a new
 * one is too. The files are read as text and never changed. No
 * browser is used.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { docsFilesIn, docsPages } from "./helpers/docs-files.ts";
import { readMarkup } from "./helpers/page-markup.ts";
import {
  classesNamed,
  colorCodes,
  readStyles,
  type StyleDeclaration,
} from "./helpers/page-styles.ts";
import { repositoryText } from "./helpers/scripts-repository.ts";

/** The folder the pages and their stylesheet are written in. */
const UI = "app/staking/ui";

/** The app's page. */
const APP_PAGE = `${UI}/index.html`;

/** How every class of the project begins. */
const CLASS_PREFIX = "gofurs-";

/** A custom property a value reads. */
const READ = /var\(\s*(--[\w-]+)/g;

/** A custom property the page's code names, as a text in quotes. */
const NAMED_IN_CODE = /"(--[a-z][a-z0-9-]*)"/g;

/** A declaration, with the stylesheet it is in. */
interface Placed extends StyleDeclaration {
  /** The stylesheet, from the repository's root. */
  readonly file: string;
}

/**
 * Says where a declaration is, for a message.
 *
 * @param declaration - The declaration.
 * @returns Its stylesheet and line.
 */
function where(declaration: Placed): string {
  return `${declaration.file}:${declaration.line}`;
}

/**
 * Lists every declaration of every stylesheet of the pages.
 *
 * @returns Each declaration, with its stylesheet.
 */
function declarations(): Array<Placed> {
  return docsFilesIn(UI, ".css").flatMap((file) =>
    readStyles(repositoryText(file)).declarations.map((declaration) => ({
      ...declaration,
      file,
    })),
  );
}

/**
 * Lists the custom properties the stylesheets set.
 *
 * @returns Each one's name.
 */
function propertiesSet(): Set<string> {
  return new Set(
    declarations()
      .map((declaration) => declaration.property)
      .filter((property) => property.startsWith("--")),
  );
}

/**
 * Finds what a rule of the stylesheets sets, outside any at-rule.
 *
 * @param rule - The rule's selectors.
 * @param property - The property.
 * @returns Its value; `undefined` when the rule sets none.
 */
function setIn(rule: string, property: string): string | undefined {
  return declarations().find(
    ({ property: set, within }) =>
      set === property && within.length === 1 && within[0] === rule,
  )?.value;
}

/**
 * Lists the color codes the stylesheets write.
 *
 * @returns Each code, with the declaration that writes it.
 */
function colorsWritten(): Array<{ code: string; declaration: Placed }> {
  return declarations().flatMap((declaration) =>
    colorCodes(declaration.value).map((code) => ({ code, declaration })),
  );
}

describe("the pages' stylesheet", () => {
  test("is found, and its declarations are read", () => {
    assert.ok(docsFilesIn(UI, ".css").includes(`${UI}/styles.css`));
    assert.ok(declarations().length > 0, "no declaration was read");
  });

  test("never says !important", () => {
    const forced = declarations()
      .filter((declaration) => /!\s*important/i.test(declaration.value))
      .map((declaration) => `${where(declaration)} ${declaration.property}`);
    assert.deepEqual(forced, []);
  });

  test("names only classes that begin with the project's prefix", () => {
    const named = docsFilesIn(UI, ".css").flatMap((file) =>
      readStyles(repositoryText(file)).preludes.flatMap((prelude) =>
        classesNamed(prelude.text).map((name) => ({
          name,
          at: `${file}:${prelude.line}`,
        })),
      ),
    );
    const others = named
      .filter(({ name }) => !name.startsWith(CLASS_PREFIX))
      .map(({ name, at }) => `${at} .${name}`);
    assert.deepEqual(others, []);
    assert.ok(named.length > 0, "no class selector was read");
  });

  test("writes a color code only in a custom property", () => {
    const written = colorsWritten();
    const elsewhere = written
      .filter(({ declaration }) => !declaration.property.startsWith("--"))
      .map(
        ({ code, declaration }) =>
          `${where(declaration)} ${declaration.property} writes ${code}`,
      );
    assert.deepEqual(elsewhere, []);
    assert.ok(written.length > 0, "no color code was read");
  });

  test("writes each color code once", () => {
    const places = new Map<string, Array<string>>();
    for (const { code, declaration } of colorsWritten()) {
      places.set(code, [...(places.get(code) ?? []), where(declaration)]);
    }
    const repeated = [...places]
      .filter(([, at]) => at.length > 1)
      .map(([code, at]) => `${code} at ${at.join(" and ")}`);
    assert.deepEqual(repeated, []);
  });
});

describe("a menu's place", () => {
  /** What a browser that cannot tie a menu to its button goes by. */
  const WITHOUT_TIES = "@supports not (position-area: block-end)";

  /** The properties that would move a menu away from its button. */
  const MOVES = /^(?:top|right|bottom|left|inset.*)$/;

  /**
   * Lists the declarations that move a menu.
   *
   * @returns Each one.
   */
  const moves = (): Array<Placed> =>
    declarations().filter(
      ({ property, within }) =>
        MOVES.test(property) && within.at(-1) === ".gofurs-menu",
    );

  test("is right below its button: the stylesheet moves it nowhere else", () => {
    const elsewhere = moves()
      .filter(({ within, property, value }) => {
        const isReset = property === "inset" && value === "auto";
        return !isReset && !within.includes(WITHOUT_TIES);
      })
      .map((moved) => `${where(moved)} ${moved.property}: ${moved.value}`);
    assert.deepEqual(elsewhere, []);
  });

  test("is written out for a browser that cannot tie a menu to its button", () => {
    const written = moves()
      .filter(({ within }) => within.includes(WITHOUT_TIES))
      .map(({ property }) => property);
    assert.ok(written.includes("top"), `only ${written.join(", ")}`);
  });
});

describe("a scrollbar", () => {
  /** What a browser goes by that lets no page draw a scrollbar. */
  const NOT_DRAWN = "@supports not selector(::-webkit-scrollbar)";

  /** The part of a scrollbar that a person drags. */
  const THUMB = "::-webkit-scrollbar-thumb";

  test("is the light Solana purple, and the lightest one while it is in use", () => {
    assert.equal(setIn(THUMB, "background"), "var(--gofurs-scrollbar)");
    assert.equal(
      setIn(`${THUMB}:hover, ${THUMB}:active`, "background"),
      "var(--gofurs-scrollbar-active)",
    );
    assert.equal(
      setIn(":root", "--gofurs-scrollbar"),
      "var(--gofurs-light-solana-purple)",
    );
    assert.equal(
      setIn(":root", "--gofurs-scrollbar-active"),
      "var(--gofurs-lightest-solana-purple)",
    );
  });

  test("is given one color only where the page cannot draw it: Chrome would draw it no more", () => {
    const given = declarations().filter(({ property }) =>
      ["scrollbar-color", "scrollbar-width"].includes(property),
    );
    const elsewhere = given
      .filter(({ within }) => within[0] !== NOT_DRAWN)
      .map((one) => `${where(one)} ${one.property}: ${one.value}`);
    assert.deepEqual(elsewhere, []);
    assert.ok(given.length > 0, "Firefox is given no color");
  });
});

describe("a title", () => {
  test("of a card, of a dialog and of a part of one is tawny brown, and so is the app's name", () => {
    const heading = "var(--gofurs-heading)";
    assert.equal(setIn("h1, h2, h3, h4, h5", "color"), heading);
    assert.equal(setIn(".gofurs-brand-name", "color"), heading);
    assert.equal(
      setIn(":root", "--gofurs-heading"),
      "var(--gofurs-tawny-brown)",
    );
  });
});

describe("the app's least width", () => {
  /**
   * Reads what a page tells a phone about its width.
   *
   * @param page - The page's file, from the repository's root.
   * @returns The text of its `viewport`; `undefined` when it has none.
   */
  const viewportOf = (page: string): string | undefined =>
    readMarkup(repositoryText(page))
      .elements.find((one) => one.attributes.get("name") === "viewport")
      ?.attributes.get("content");

  test("is the same in the stylesheet, in the page's markup and in its script", () => {
    const least = declarations()
      .filter(
        ({ property, within }) =>
          property === "min-width" && within[0]?.startsWith("body"),
      )
      .map(({ value }) => value);
    assert.deepEqual(least, ["750px"]);
    assert.equal(viewportOf(APP_PAGE), "width=750");
    assert.match(
      repositoryText(`${UI}/main.ts`),
      /^const LEAST_WIDTH = 750;$/m,
    );
  });

  test("is asked of no other page: their text and their pictures fit any screen", () => {
    for (const page of docsPages().filter((one) => one !== APP_PAGE)) {
      assert.equal(viewportOf(page), "width=device-width, initial-scale=1");
    }
  });
});

describe("the pages' one theme", () => {
  test("is dark, and the stylesheet says so", () => {
    const schemes = declarations()
      .filter((declaration) => declaration.property === "color-scheme")
      .map((declaration) => declaration.value);
    assert.ok(schemes.length > 0, "no stylesheet sets color-scheme");
    assert.deepEqual([...new Set(schemes)], ["dark"]);
  });

  test("has no second theme beside it: nothing is styled by the color scheme a person prefers", () => {
    const byPreference = docsFilesIn(UI, ".css").flatMap((file) =>
      readStyles(repositoryText(file))
        .preludes.filter((prelude) =>
          /prefers-color-scheme/i.test(prelude.text),
        )
        .map((prelude) => `${file}:${prelude.line} ${prelude.text}`),
    );
    const eitherWay = declarations()
      .filter((declaration) => /light-dark\(/i.test(declaration.value))
      .map((declaration) => `${where(declaration)} ${declaration.property}`);
    assert.deepEqual([...byPreference, ...eitherWay], []);
  });
});

describe("a custom property", () => {
  test("that a stylesheet reads is one the stylesheets set", () => {
    const set = propertiesSet();
    const unset = declarations().flatMap((declaration) =>
      [...declaration.value.matchAll(READ)]
        .map((match) => String(match[1]))
        .filter((name) => !set.has(name))
        .map((name) => `${where(declaration)} var(${name})`),
    );
    assert.deepEqual(unset, []);
    assert.ok(set.size > 0, "the stylesheets set no custom property");
  });

  test("that the page's code reads is one the stylesheets set", () => {
    const set = propertiesSet();
    const read = docsFilesIn(UI, ".ts").flatMap((file) =>
      [...repositoryText(file).matchAll(NAMED_IN_CODE)].map((match) => ({
        file,
        name: String(match[1]),
      })),
    );
    const unset = read
      .filter(({ name }) => !set.has(name))
      .map(({ file, name }) => `${file} reads ${name}`);
    assert.deepEqual(unset, []);
    assert.ok(read.length > 0, "the page's code names no custom property");
  });
});
