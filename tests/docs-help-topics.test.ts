/**
 * Tests that every explanation the app's page can ask for is written
 * in the User Manual.
 *
 * A circled "i" of the page names a help topic by a key, in its
 * `data-help`. Parts of the page's code name one too. The page's
 * `help.ts` then looks for the topic among the sections marked
 * `data-help` that the build copies from the manual into the page's
 * `<template id="gofurs-help-topics">`. It takes the section's `h3` as
 * the dialog's title, and links to `#help-` and the key in the manual.
 * A key with no topic would open a dialog that explains nothing.
 *
 * The page is put together here as the build does it, with the
 * build's own `withIncludes`. Every file is read as text, the page's
 * code too: its entry point is never loaded.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { BAR_CHARTS } from "../app/staking/ui/chart-bars.ts";
import { includesOf } from "../scripts/build-page/assemble.ts";
import { docsFilesIn } from "./helpers/docs-files.ts";
import {
  PAGE_FOLDER,
  pageBuiltText,
  pageSourceText,
} from "./helpers/page-built.ts";
import {
  descendantsOf,
  readMarkup,
  textOf,
  withId,
  type Markup,
  type MarkupElement,
} from "./helpers/page-markup.ts";
import { repositoryText } from "./helpers/scripts-repository.ts";

/** The id of the template the build copies the topics into. */
const TOPICS_TEMPLATE = "gofurs-help-topics";

/** A comment of the page's code, which names no key. */
const COMMENT = /\/\*[\s\S]*?\*\//g;

/** Each way the page's code writes a help topic's key. */
const KEYS_IN_CODE: ReadonlyArray<RegExp> = [
  /\bhelp(?:\.open|\.textOf)?\(\s*"([^"]+)"/g,
  /\bHELP_KEY\s*=\s*"([^"]+)"/g,
  /\bhelp:\s*"([^"]+)"/g,
  /"data-help",\s*"([^"]+)"/g,
  /\bdataset\.help\s*=\s*"([^"]+)"/g,
];

/**
 * Reads the page as it is written, before the build.
 *
 * @returns Its elements.
 */
function writtenPage(): Markup {
  return readMarkup(pageSourceText());
}

/**
 * Puts the page together as the build does.
 *
 * @returns The elements of the page the browser gets.
 */
function builtPage(): Markup {
  return readMarkup(pageBuiltText());
}

/**
 * Collects the keys the page's markup names.
 *
 * @returns Each key a `data-help` of the page carries.
 */
function keysInMarkup(): Set<string> {
  return new Set(
    writtenPage().elements.flatMap(
      (element) => element.attributes.get("data-help") ?? [],
    ),
  );
}

/**
 * Collects the keys the page's code names.
 *
 * @returns Each key written in a module of the page, and the key of
 *   each bar chart, which the code passes on from the chart's entry.
 */
function keysInCode(): Set<string> {
  const keys = new Set(BAR_CHARTS.map((chart) => chart.key));
  for (const file of docsFilesIn(PAGE_FOLDER, ".ts")) {
    const code = repositoryText(file).replace(COMMENT, "");
    for (const pattern of KEYS_IN_CODE) {
      for (const match of code.matchAll(pattern)) {
        keys.add(String(match[1]));
      }
    }
  }
  return keys;
}

/**
 * Lists the topics a page holds for a key, as `help.ts` looks for
 * them.
 *
 * @param page - The page the browser gets.
 * @param key - The key.
 * @returns Each section marked with the key in the topics' template.
 */
function topicsFor(page: Markup, key: string): Array<MarkupElement> {
  const [template] = withId(page, TOPICS_TEMPLATE);
  assert.ok(template, `the page has no template "${TOPICS_TEMPLATE}"`);
  assert.equal(template.name, "template");
  return descendantsOf(template).filter(
    (element) =>
      element.name === "section" && element.attributes.get("data-help") === key,
  );
}

describe("the help topics the page asks for", () => {
  test("are named in the page's markup and in the page's code", () => {
    assert.ok(keysInMarkup().size > 0, "no data-help in the page's markup");
    assert.ok(
      keysInCode().size > BAR_CHARTS.length,
      "no key was found in the page's code",
    );
  });

  test("are each asked for by a button, the only thing a press opens help from", () => {
    const others = writtenPage()
      .elements.filter((element) => element.attributes.has("data-help"))
      .filter((element) => element.name !== "button")
      .map((element) => `<${element.name}> on line ${element.line}`);
    assert.deepEqual(others, []);
  });

  test("come into the page from the manual's region of help topics", () => {
    const included = includesOf(pageSourceText()).map(
      ({ file, region }) => `${file}#${region}`,
    );
    assert.ok(
      included.includes("user-manual.html#help-topics"),
      `the page includes only ${included.join(", ")}`,
    );
  });

  test("each have exactly one topic in the page's copy of the manual", () => {
    const page = builtPage();
    const keys = [...new Set([...keysInMarkup(), ...keysInCode()])].sort();
    const faults = keys
      .map((key) => ({ key, topics: topicsFor(page, key).length }))
      .filter(({ topics }) => topics !== 1)
      .map(({ key, topics }) => `"${key}" has ${topics} topics`);
    assert.deepEqual(faults, []);
  });

  test("each have a heading for the dialog's title, and a text under it", () => {
    const page = builtPage();
    for (const key of new Set([...keysInMarkup(), ...keysInCode()])) {
      for (const topic of topicsFor(page, key)) {
        const title = descendantsOf(topic).find(
          (element) => element.name === "h3",
        );
        assert.ok(title, `the topic "${key}" has no h3`);
        assert.notEqual(textOf(title), "", `the topic "${key}" has no title`);
        assert.notEqual(
          textOf(topic),
          textOf(title),
          `the topic "${key}" has a title and no text`,
        );
      }
    }
  });

  test("each have the id the dialog's link to the manual names", () => {
    const manual = readMarkup(
      repositoryText(`${PAGE_FOLDER}/user-manual.html`),
    );
    const faults: Array<string> = [];
    for (const key of new Set([...keysInMarkup(), ...keysInCode()])) {
      const id = `help-${encodeURIComponent(key)}`;
      const found = withId(manual, id);
      if (found.length !== 1 || found[0]?.attributes.get("data-help") !== key) {
        faults.push(`#${id} is not the topic "${key}" in the manual`);
      }
    }
    assert.deepEqual(faults, []);
  });
});

describe("the help topics of the two charts of stakes over time", () => {
  /*- The keys as `stake-timeline.ts` and `pool-timeline.ts` write
      them. */
  for (const key of ["timeline", "chart-pool-timeline"]) {
    test(`"${key}" says that values are in US dollars, at today's prices on every day`, () => {
      assert.ok(keysInCode().has(key), `no chart asks for the topic "${key}"`);
      const [topic] = topicsFor(builtPage(), key);
      assert.ok(topic, `the page has no topic "${key}"`);
      const part = descendantsOf(topic).find(
        (element) =>
          element.name === "p" &&
          textOf(element).startsWith("Values are in US dollars (USD)"),
      );
      assert.ok(part, `the topic "${key}" does not say what its values are in`);
      const said = textOf(part);
      assert.match(said, /at today's prices/);
      assert.match(said, /past (?:stakes|days)/);
      assert.match(said, /present ones|for today/);
      assert.match(said, /days still to come/);
    });
  }
});
