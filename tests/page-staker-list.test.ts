/**
 * Tests of the markup of the list of the largest stakers
 * (`app/staking/ui/index.html`): the staked token is named once, in the
 * heading of its column, and a row's cells carry the names of their
 * columns, which a card writes in place of the headings.
 *
 * The page is read as text and never changed. Filling the list needs a
 * browser, and is not tested here.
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

/** The column of the tokens a staker has staked. */
const STAKED = "Staked";

/**
 * Lists what a template of the page holds.
 *
 * @param id - The template's id.
 * @returns The elements in it, in order.
 */
function inTemplate(id: string): Array<MarkupElement> {
  return descendantsOf(theElement(PAGE, id));
}

/** The headings of the list's columns, in order. */
const HEADINGS = inTemplate("gofurs-staker-list-template").filter(
  (one) => one.attributes.get("scope") === "col",
);

/** What stands in a row of the list. */
const ROW = inTemplate("gofurs-staker-row-template");

describe("the list of the largest stakers", () => {
  test("has a place for the token's logo, and for its text, in the heading of the staked tokens alone", () => {
    const naming = HEADINGS.filter((heading) =>
      descendantsOf(heading).some((one) =>
        classesOf(one).includes("gofurs-coin"),
      ),
    );
    assert.deepEqual(naming.map(textOf), [STAKED]);
    const [heading] = naming;
    assert.ok(heading);
    assert.deepEqual(
      descendantsOf(heading)
        .map((one) => one.attributes.get("data-part"))
        .filter((name) => name !== undefined),
      ["logo", "mark"],
    );
  });

  test("has no logo in a row", () => {
    assert.ok(ROW.length > 0, "no row was read");
    assert.deepEqual(
      ROW.filter((one) => classesOf(one).includes("gofurs-coin")),
      [],
    );
  });

  test("has cells that name their columns as the headings do, but for the rank and the wallet, which need no name", () => {
    const named = ROW.map((one) => one.attributes.get("data-label")).filter(
      (label) => label !== undefined,
    );
    assert.ok(named.includes(STAKED));
    assert.deepEqual(["Rank", "Wallet", ...named], HEADINGS.map(textOf));
  });
});
