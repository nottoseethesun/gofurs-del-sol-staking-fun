/**
 * Tests of how the app's page (`app/staking/ui/index.html`) is laid out:
 * the header's link, the place of the coin's logo and the two icons, the
 * line above the cards, the line of the Stats section, and the order of
 * the cards.
 *
 * The page is read as text and never changed. No browser is used.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  classesOf,
  descendantsOf,
  readMarkup,
  textOf,
  theElement,
  type MarkupElement,
} from "./helpers/page-markup.ts";
import { repositoryText } from "./helpers/scripts-repository.ts";

/** The app's page. */
const PAGE = readMarkup(repositoryText("app/staking/ui/index.html"));

/** The header's buttons that show an icon and no words: id and name. */
const ICONS: ReadonlyArray<readonly [id: string, name: string]> = [
  ["gofurs-help-button", "Help"],
  ["gofurs-settings-button", "Settings"],
];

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
    const link = theElement(PAGE, "gofurs-home");
    assert.equal(link.name, "a");
    assert.equal(link.attributes.get("href"), "/");
    assert.equal(link.attributes.has("target"), false);
    const classes = descendantsOf(link).flatMap(classesOf);
    assert.ok(classes.includes("gofurs-brand-mark"), "the color wheel");
    assert.ok(classes.includes("gofurs-brand-name"), "the app's name");
    assert.equal(
      textOf(link),
      "Gofurs del Sol Staking Fun (to the top of the app)",
    );
  });

  test("has the coin's logo between the link and the buttons: no image that could be missing, and nothing that is read aloud", () => {
    const [header] = withClass("gofurs-header");
    assert.ok(header);
    const [logo, ...others] = withClass("gofurs-header-coin");
    assert.ok(logo);
    assert.equal(others.length, 0);
    assert.equal(logo.name, "span");
    assert.equal(logo.attributes.get("aria-hidden"), "true");
    assert.equal(textOf(logo), "");
    const inner = descendantsOf(header);
    const link = inner.indexOf(theElement(PAGE, "gofurs-home"));
    const buttons = inner.findIndex((one) =>
      classesOf(one).includes("gofurs-header-tools"),
    );
    const at = inner.indexOf(logo);
    assert.ok(link < at && at < buttons, "it stands elsewhere");
    assert.deepEqual(
      inner.filter((one) => one.name === "img"),
      [],
    );
  });

  test("names each icon for a screen reader and for a pointer, and the icon itself is read by neither", () => {
    for (const [id, name] of ICONS) {
      const button = theElement(PAGE, id);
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
    const inner = descendantsOf(head ?? theElement(PAGE, "gofurs-stats-title"));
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
      .map((card) =>
        textOf(theElement(PAGE, card.attributes.get("aria-labelledby") ?? "")),
      );
    assert.deepEqual(titles, [
      "Your Stakes",
      "Stake Gofurs del Sol",
      "Your Transaction",
      "The Staking Pool",
      "Stats",
    ]);
  });
});
