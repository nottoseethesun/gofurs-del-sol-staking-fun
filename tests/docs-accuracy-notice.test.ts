/**
 * Tests of the notice on how far to rely on what the app says of
 * staking, and on the figures it shows: a best effort, not audited,
 * with no promise that it is right.
 *
 * The User Manual (`app/staking/ui/user-manual.html`) writes the
 * notice once, under the id `accuracy`, and marks it as a region. The
 * build copies that region into the app's page, in a template of its
 * own, so that the circled "i" of the Stats section can show the
 * notice itself. Every other place that explains the mechanics or the
 * dynamics of staking refers to the notice with a link, and never
 * repeats it: the manual's own sections, the help topics behind the
 * page's circled "i", the Disclosure and the README.
 *
 * The files are read as text and never changed. The page is put
 * together as the build does it, with the build's own `withIncludes`.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { includesOf, regionOf } from "../scripts/build-page/assemble.ts";
import { docsSiteAddress, docsText } from "./helpers/docs-files.ts";
import {
  docsHeadings,
  docsLinks,
  docsSection,
} from "./helpers/docs-markdown.ts";
import {
  PAGE_FOLDER,
  pageBuiltText,
  pageSourceText,
} from "./helpers/page-built.ts";
import {
  classesOf,
  descendantsOf,
  partUnder,
  readMarkup,
  textOf,
  withId,
  type Markup,
  type MarkupElement,
} from "./helpers/page-markup.ts";

/** The manual's file, as the pages link to it. */
const MANUAL = "user-manual.html";

/** The id the notice stands under. */
const NOTICE = "accuracy";

/** The name of the region the manual marks the notice as. */
const REGION = "accuracy-notice";

/** The id of the page's template that holds a copy of the notice. */
const TEMPLATE = "gofurs-accuracy-notice";

/** The mark of a place in a help topic where the notice is shown. */
const PLACE = "data-notice";

/** The key of the help topic of the page's Stats section. */
const STATS_TOPIC = "stats";

/** What the heading of the page's Stats section says. */
const STATS_TITLE = "Stats";

/** The marks the build reads, none of which a built page holds. */
const BUILD_MARKS: ReadonlyArray<string> = [
  "gofurs:region",
  "gofurs:end",
  "gofurs:include",
];

/** Where a link of the manual leads when it leads to the notice. */
const WITHIN = /^(?:user-manual\.html)?#accuracy$/;

/** Where a link of another page leads when it leads to the notice. */
const FROM_OUTSIDE = /^\/?user-manual\.html#accuracy$/;

/**
 * The parts of the manual that explain the mechanics or the dynamics
 * of staking, or the figures the page works out, by the id of each
 * one's heading.
 */
const ACCOUNTS: ReadonlyArray<string> = [
  "staking-dynamics",
  "fees",
  "faq",
  "explained",
  "using-stats",
];

/** The help topics that explain them, by their keys. */
const TOPICS: ReadonlyArray<string> = [
  "chart-weight-curve",
  "claim",
  "earned",
  "fees",
  "lockup",
  "pool",
  "preview",
  "projected",
  "rewards",
  "shares",
  "stake",
  "staking-token",
  "stats",
  "weight",
];

/**
 * Reads one of the pages.
 *
 * @param file - The page's file, in the folder of the pages.
 * @returns Its elements.
 */
function page(file: string): Markup {
  return readMarkup(docsText(`${PAGE_FOLDER}/${file}`));
}

/**
 * Lists the links to the notice among some elements.
 *
 * @param elements - The elements to look through.
 * @param leads - How a link to the notice is written in their page.
 * @returns Each link to the notice, in order.
 */
function references(
  elements: ReadonlyArray<MarkupElement>,
  leads: RegExp = WITHIN,
): Array<MarkupElement> {
  return elements.filter(
    (element) =>
      element.name === "a" && leads.test(element.attributes.get("href") ?? ""),
  );
}

/**
 * Finds the notice in the manual.
 *
 * @param manual - The manual.
 * @returns Its heading, and the sentence it writes in bold.
 */
function noticeOf(manual: Markup): {
  heading: MarkupElement;
  sentence: string;
} {
  const [heading, ...more] = withId(manual, NOTICE);
  assert.ok(heading, `the manual has no id "${NOTICE}"`);
  assert.equal(more.length, 0, `the manual has the id "${NOTICE}" twice`);
  const bold = partUnder(manual, heading).find(
    (element) => element.name === "strong",
  );
  assert.ok(bold, "the notice writes no sentence in bold");
  return { heading, sentence: textOf(bold) };
}

/**
 * Lists the manual's help topics.
 *
 * @param manual - The manual.
 * @returns Each section that carries a topic's key.
 */
function topicsOf(manual: Markup): Array<MarkupElement> {
  return manual.elements.filter(
    (element) =>
      element.name === "section" && element.attributes.has("data-help"),
  );
}

/**
 * Lists the places a part of a page marks for the notice.
 *
 * @param elements - The elements to look through.
 * @returns Each element that carries the mark.
 */
function placesIn(
  elements: ReadonlyArray<MarkupElement>,
): Array<MarkupElement> {
  return elements.filter((element) => element.attributes.has(PLACE));
}

/**
 * Counts how often a page says a sentence.
 *
 * @param markup - The page.
 * @param sentence - The sentence.
 * @returns How many times the page's text holds it.
 */
function timesSaid(markup: Markup, sentence: string): number {
  return markup.roots.map(textOf).join(" ").split(sentence).length - 1;
}

describe("the notice on how far to rely on the account of staking", () => {
  test("is a heading of the manual, with a sentence in bold that says it is not audited", () => {
    const { heading, sentence } = noticeOf(page(MANUAL));
    assert.match(heading.name, /^h[1-6]$/);
    assert.match(sentence, /\bnot been audited\b/);
    assert.match(sentence, /\baccuracy cannot be guaranteed\b/);
  });

  test("covers the figures the app shows, and not its account of staking alone", () => {
    const { sentence } = noticeOf(page(MANUAL));
    assert.match(sentence, /\bhow staking works\b/);
    assert.match(sentence, /\bfigures\b/);
  });

  test("stands in Staking Mechanics, before the staking dynamics", () => {
    const manual = page(MANUAL);
    const order = manual.elements
      .filter((element) => /^h[1-6]$/.test(element.name))
      .map((element) => element.attributes.get("id"));
    const mechanics = order.indexOf("staking-mechanics");
    const dynamics = order.indexOf("staking-dynamics");
    assert.notEqual(mechanics, -1, 'the manual has no id "staking-mechanics"');
    assert.notEqual(dynamics, -1, 'the manual has no id "staking-dynamics"');
    assert.ok(mechanics < order.indexOf(NOTICE));
    assert.ok(order.indexOf(NOTICE) < dynamics);
  });

  test("is written once: its sentence is in no other place of any page", () => {
    const { sentence } = noticeOf(page(MANUAL));
    const times = [MANUAL, "disclosure.html", "index.html"].map((file) =>
      timesSaid(page(file), sentence),
    );
    assert.deepEqual(times, [1, 0, 0]);
  });

  test("is marked as a region of the manual, once: one callout paragraph, with no link in it", () => {
    const text = docsText(`${PAGE_FOLDER}/${MANUAL}`);
    /*- `regionOf` throws unless the region is marked exactly once. */
    const region = regionOf(text, REGION, MANUAL);
    const [paragraph, ...more] = readMarkup(region).roots;
    assert.ok(paragraph, "the region holds no element");
    assert.deepEqual(more, [], "the region holds more than one element");
    assert.equal(paragraph.name, "p");
    assert.ok(region.startsWith("<p"), "the region begins outside it");
    assert.ok(region.endsWith("</p>"), "the region ends outside it");
    assert.deepEqual(classesOf(paragraph), ["gofurs-callout"]);
    const links = descendantsOf(paragraph).filter(
      (element) => element.name === "a",
    );
    assert.deepEqual(links, [], "a link would lead nowhere from the page");
  });

  test("has its region right under its heading, with the sentence in bold", () => {
    const manual = page(MANUAL);
    const { heading, sentence } = noticeOf(manual);
    const region = regionOf(
      docsText(`${PAGE_FOLDER}/${MANUAL}`),
      REGION,
      MANUAL,
    );
    const [paragraph] = readMarkup(region).roots;
    const [first] = partUnder(manual, heading);
    assert.ok(paragraph !== undefined && first !== undefined);
    assert.equal(first.name, "p");
    assert.equal(textOf(first), textOf(paragraph));
    assert.ok(textOf(paragraph).startsWith(sentence));
  });
});

describe("the copy of the notice in the app's page", () => {
  test("is named once in the page's source, and is all its template holds", () => {
    const named = includesOf(pageSourceText()).filter(
      ({ file, region }) => file === MANUAL && region === REGION,
    );
    assert.equal(named.length, 1);
    const [written] = withId(readMarkup(pageSourceText()), TEMPLATE);
    assert.ok(written, `the page has no id "${TEMPLATE}"`);
    assert.equal(written.name, "template");
    assert.deepEqual(descendantsOf(written), [], "the template holds more");
    assert.equal(textOf(written), "", "the template holds a text");
  });

  test("puts the notice's sentence into that template when the page is built", () => {
    const { sentence } = noticeOf(page(MANUAL));
    const [template, ...more] = withId(readMarkup(pageBuiltText()), TEMPLATE);
    assert.ok(template, `the built page has no id "${TEMPLATE}"`);
    assert.deepEqual(more, []);
    const bold = descendantsOf(template)
      .filter((element) => element.name === "strong")
      .map(textOf);
    assert.deepEqual(bold, [sentence]);
  });

  test("is the one place of the built page that says the notice", () => {
    const { sentence } = noticeOf(page(MANUAL));
    assert.equal(timesSaid(readMarkup(pageBuiltText()), sentence), 1);
  });

  test("leaves none of the build's marks in the built page", () => {
    const built = pageBuiltText();
    const left = BUILD_MARKS.filter((mark) => built.includes(mark));
    assert.deepEqual(left, []);
    assert.ok(BUILD_MARKS.some((mark) => pageSourceText().includes(mark)));
  });

  test("is opened by a circled i in the head of the Stats section", () => {
    const heads = readMarkup(pageSourceText()).elements.filter((element) =>
      element.children.some(
        (child) =>
          typeof child !== "string" &&
          /^h[1-6]$/.test(child.name) &&
          textOf(child) === STATS_TITLE,
      ),
    );
    assert.equal(
      heads.length,
      1,
      `one heading of the page says "${STATS_TITLE}"`,
    );
    const buttons = heads
      .flatMap(descendantsOf)
      .filter(
        (element) =>
          element.name === "button" &&
          element.attributes.get("data-help") === STATS_TOPIC,
      );
    assert.equal(buttons.length, 1);
  });

  test("is given its place by the Stats section's help topic", () => {
    const stats = topicsOf(page(MANUAL)).filter(
      (topic) => topic.attributes.get("data-help") === STATS_TOPIC,
    );
    assert.equal(stats.length, 1);
    assert.equal(placesIn(stats.flatMap(descendantsOf)).length, 1);
  });

  test("is given a place only inside a help topic, by an element that links to the rest of the notice", () => {
    const manual = page(MANUAL);
    const inTopics = new Set(topicsOf(manual).flatMap(descendantsOf));
    const places = placesIn(manual.elements);
    assert.ok(places.length > 0, "nothing marks a place for the notice");
    for (const place of places) {
      assert.ok(inTopics.has(place), `line ${place.line}: outside a topic`);
      const hrefs = references(descendantsOf(place)).map((link) =>
        link.attributes.get("href"),
      );
      assert.deepEqual(hrefs, [`${MANUAL}#${NOTICE}`], `line ${place.line}`);
    }
  });
});

describe("a reference to the notice", () => {
  for (const id of ACCOUNTS) {
    test(`stands at the opening of the manual's part "${id}"`, () => {
      const manual = page(MANUAL);
      const [heading] = withId(manual, id);
      assert.ok(heading, `the manual has no id "${id}"`);
      assert.ok(
        references(partUnder(manual, heading)).length > 0,
        `no link to the notice between "${id}" and the next heading`,
      );
    });
  }

  test("is worded as the notice's own heading, in the manual and in the Disclosure", () => {
    const manual = page(MANUAL);
    const title = textOf(noticeOf(manual).heading);
    const found = [
      ...references(manual.elements),
      ...references(page("disclosure.html").elements, FROM_OUTSIDE),
    ];
    assert.ok(found.length > 0, "nothing refers to the notice");
    for (const link of found) {
      assert.equal(textOf(link), title, `the link on line ${link.line}`);
    }
  });

  test("is in each help topic on the mechanics of staking or on its figures, and in no other topic", () => {
    const referring = topicsOf(page(MANUAL))
      .filter((topic) => references(descendantsOf(topic)).length > 0)
      .map((topic) => topic.attributes.get("data-help") ?? "");
    assert.deepEqual(referring.sort(), TOPICS);
  });

  test("is in the Disclosure", () => {
    const found = references(page("disclosure.html").elements, FROM_OUTSIDE);
    assert.ok(found.length > 0, "the Disclosure has no link to the notice");
  });

  test("is in the README's account of the User Manual, to the published manual", () => {
    const readme = docsText("README.md");
    const section = docsHeadings(readme).find(
      (heading) => heading.level === 2 && heading.text === "User Manual",
    );
    assert.ok(section, 'the README has no "## User Manual" section');
    const targets = docsLinks(docsSection(readme, section)).map(
      (link) => link.target,
    );
    assert.ok(
      targets.includes(`${docsSiteAddress()}${MANUAL}#${NOTICE}`),
      `no link to the notice among ${targets.join(", ")}`,
    );
  });
});
