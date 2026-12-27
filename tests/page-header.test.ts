/**
 * Tests of how the app's page (`app/staking/ui/index.html`) is laid out:
 * the header's link, the place of the coin's logo, of the wallet's button
 * and of the two icons, the Buy button above the cards, the two lines that
 * say when figures were read, and the order of the cards.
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
  elementsIn,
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

  test("has the coin's logo between that link and the buttons: a link to another website in a new tab, with no image that could be missing", () => {
    const [header] = withClass("gofurs-header");
    assert.ok(header);
    const [logo, ...others] = withClass("gofurs-header-coin");
    assert.ok(logo);
    assert.equal(others.length, 0);
    assert.equal(logo, theElement(PAGE, "gofurs-liquidity-pool"));
    assert.equal(logo.name, "a");
    assert.equal(logo.attributes.get("target"), "_blank");
    assert.equal(logo.attributes.get("rel"), "noopener noreferrer");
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

  test("has the page's one button that connects a wallet, with the circled i about it to its right", () => {
    const named = PAGE.elements.filter(
      (one) => one.name === "button" && textOf(one) === "Connect Wallet",
    );
    const connect = theElement(PAGE, "gofurs-connect");
    assert.deepEqual(named, [connect]);
    const [tools] = withClass("gofurs-header-tools");
    assert.ok(tools);
    const inner = descendantsOf(tools);
    const at = inner.findIndex(
      (one) => one.attributes.get("data-help") === "wallet",
    );
    assert.ok(inner.indexOf(connect) < at, "it stands before the button");
    assert.ok(
      inner.indexOf(theElement(PAGE, "gofurs-wallet-chip")) < at,
      "it stands before the button of a connected wallet",
    );
    assert.ok(at < inner.indexOf(theElement(PAGE, "gofurs-help-button")));
  });

  test("has the same circled i beside the stake form's button, hidden until that button is one that connects a wallet", () => {
    const submit = theElement(PAGE, "gofurs-stake-submit");
    const circle = theElement(PAGE, "gofurs-stake-connect-info");
    const row = PAGE.elements.find((one) => one.children.includes(submit));
    assert.ok(row);
    assert.deepEqual(elementsIn(row), [submit, circle]);
    assert.equal(circle.attributes.get("data-help"), "wallet");
    assert.ok(classesOf(circle).includes("gofurs-hidden"));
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

/** The heads of the cards that say when their figures were read. */
const READINGS: ReadonlyArray<{
  /** The card's circled i. */
  readonly help: string;
  /** The title, the line and the button that reads again, by their ids. */
  readonly parts: ReadonlyArray<string>;
}> = [
  {
    help: "stakes",
    parts: ["gofurs-stakes-title", "gofurs-read-status", "gofurs-refresh"],
  },
  {
    help: "stats",
    parts: [
      "gofurs-stats-title",
      "gofurs-stats-status",
      "gofurs-stats-refresh",
    ],
  },
];

describe("the line that says when figures were read", () => {
  test("stands in Your Stakes and in Stats alike: on the title's row, to the right of the title and its circled i", () => {
    const heads = withClass("gofurs-card-head").filter((head) =>
      elementsIn(head).some((one) => classesOf(one).includes("gofurs-reading")),
    );
    assert.equal(heads.length, READINGS.length);
    for (const [place, { help, parts }] of READINGS.entries()) {
      const head = heads[place];
      assert.ok(head);
      assert.deepEqual(idsIn(head, parts), parts);
      const inner = descendantsOf(head);
      const at = (found: (element: MarkupElement) => boolean): number =>
        inner.findIndex(found);
      const circle = at((one) => one.attributes.get("data-help") === help);
      assert.ok(circle > at((one) => one.attributes.get("id") === parts[0]));
      assert.ok(circle < at((one) => one.attributes.get("id") === parts[1]));
      /*- The style that puts the line at the row's end. */
      const [reading] = inner.filter((one) =>
        classesOf(one).includes("gofurs-reading"),
      );
      assert.deepEqual(idsIn(reading, parts), parts.slice(1));
    }
  });
});

describe("above the cards", () => {
  test("stands the Buy button, with its circled i", () => {
    const [row, ...others] = withClass("gofurs-buy");
    assert.ok(row);
    assert.equal(others.length, 0);
    const [button, circle, ...rest] = descendantsOf(row);
    assert.equal(button, theElement(PAGE, "gofurs-buy"));
    assert.equal(circle?.attributes.get("data-help"), "buy");
    assert.equal(rest.length, 0);
  });
});

describe("the words to a person with no wallet connected", () => {
  test("name the button that connects one, and say where it is", () => {
    const button = textOf(theElement(PAGE, "gofurs-connect"));
    const start = `Connect a Solana wallet (click the "${button}" button at top-right) to see your stakes, `;
    assert.ok(
      textOf(theElement(PAGE, "gofurs-wallet-empty")).startsWith(start),
    );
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
