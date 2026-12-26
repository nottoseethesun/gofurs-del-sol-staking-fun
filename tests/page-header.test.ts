/**
 * Tests of how the app's page (`app/staking/ui/index.html`) is laid out:
 * the header's link and its two icons, the line above the cards, the
 * line of the Stats section, and the order of the cards.
 *
 * The page is read as text and never changed. No browser is used.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { docsText } from "./helpers/docs-files.ts";
import {
  classesOf,
  descendantsOf,
  readMarkup,
  textOf,
  withId,
  type MarkupElement,
} from "./helpers/page-markup.ts";

/** The app's page. */
const PAGE = readMarkup(docsText("app/staking/ui/index.html"));

/** The header's buttons that show an icon and no words: id and name. */
const ICONS: ReadonlyArray<readonly [id: string, name: string]> = [
  ["gofurs-help-button", "Help"],
  ["gofurs-settings-button", "Settings"],
];

/**
 * Finds the one element of an id.
 *
 * @param id - The id.
 * @returns The element.
 */
function the(id: string): MarkupElement {
  const [element] = withId(PAGE, id);
  assert.ok(element, `the page has no id "${id}"`);
  return element;
}

/**
 * Finds the elements that carry a class.
 *
 * @param name - The class.
 * @returns The elements, in the page's order.
 */
function withClass(name: string): Array<MarkupElement> {
  return PAGE.elements.filter((element) => classesOf(element).includes(name));
}

/**
 * Lists the ids inside an element that are among those asked for.
 *
 * @param element - The element.
 * @param ids - The ids asked for.
 * @returns Those it holds, in the page's order.
 */
function idsIn(
  element: MarkupElement | undefined,
  ids: ReadonlyArray<string>,
): Array<string> {
  assert.ok(element, "the page lacks the element that is to hold them");
  return descendantsOf(element)
    .map((inner) => inner.attributes.get("id") ?? "")
    .filter((id) => ids.includes(id));
}

describe("the header", () => {
  test("has the color wheel and the app's name as one link to the app's own address", () => {
    const link = the("gofurs-home");
    assert.equal(link.name, "a");
    assert.equal(link.attributes.get("href"), "/");
    assert.equal(link.attributes.has("target"), false);
    const classes = descendantsOf(link).flatMap(classesOf);
    assert.ok(classes.includes("gofurs-brand-mark"), "the color wheel");
    assert.ok(classes.includes("gofurs-brand-name"), "the app's name");
    assert.equal(
      textOf(link),
      "Gofurs del Sol Staking Fun (to the top of this page)",
    );
  });

  test("names each icon for a screen reader and for a pointer, and the icon itself is read by neither", () => {
    for (const [id, name] of ICONS) {
      const button = the(id);
      assert.equal(button.name, "button", id);
      assert.equal(button.attributes.get("aria-label"), name, id);
      assert.equal(button.attributes.get("title"), name, id);
      assert.ok(classesOf(button).includes("gofurs-button-icon"), id);
      const drawings = descendantsOf(button).filter(
        (inner) => inner.name === "svg",
      );
      assert.deepEqual(
        drawings.map((svg) => svg.attributes.get("aria-hidden")),
        ["true"],
        id,
      );
      assert.equal(textOf(button), "", `${id} shows words beside its icon`);
    }
  });
});

describe("the line that says when figures were read", () => {
  test("stands above the cards, to the left of the Buy button, with its own button between them", () => {
    const parts = ["gofurs-read-status", "gofurs-refresh", "gofurs-buy"];
    const [row, ...others] = withClass("gofurs-top-row");
    assert.deepEqual(idsIn(row, parts), parts);
    assert.equal(others.length, 0, "the page has more than one such row");
  });

  test("stands in Stats on the title's row, to the right of the title and its circled i", () => {
    const parts = [
      "gofurs-stats-title",
      "gofurs-stats-status",
      "gofurs-stats-refresh",
    ];
    const [head] = withClass("gofurs-card-head-reading");
    assert.deepEqual(idsIn(head, parts), parts);
    const inner = descendantsOf(head ?? the("gofurs-stats-title"));
    const at = (found: (element: MarkupElement) => boolean): number =>
      inner.findIndex(found);
    const circle = at((one) => one.attributes.get("data-help") === "stats");
    assert.ok(circle > at((one) => one.attributes.get("id") === parts[0]));
    assert.ok(circle < at((one) => one.attributes.get("id") === parts[1]));
  });
});

describe("the page's cards", () => {
  test("stand one below the other, from the wallet's stakes to the figures of the pool", () => {
    const titles = withClass("gofurs-card")
      .filter((card) => card.name === "section")
      .map((card) => textOf(the(card.attributes.get("aria-labelledby") ?? "")));
    assert.deepEqual(titles, [
      "Your Stakes",
      "Stake Gofurs del Sol",
      "Your Transaction",
      "The Staking Pool",
      "Stats",
    ]);
  });
});
