/**
 * Tests of how a person supports the project, and writes to it: the
 * Help menu's Donate and Feedback (`app/staking/ui/index.html`), and
 * GitHub's Sponsor button (`.github/FUNDING.yml`), which leads to the
 * README's Donations.
 *
 * The address that Donate shows is a setting,
 * `config/defaults/donation.json`, and the README has it written in. A
 * gift sent to a wrong address cannot be called back. So
 * `tests/fixtures/donation-address.json` holds the project's own once
 * more, and a change of one alone fails here.
 *
 * The page is read as text. No browser is used.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { address, isOffCurveAddress } from "@solana/kit";
import { loadDonationAddress } from "../lib/config/feature-settings.ts";
import { dummyAddress } from "./helpers/addresses.ts";
import { onlyFile, refusalOf } from "./helpers/base-config-refusal.ts";
import { overriding, shipped } from "./helpers/config.ts";
import { docsRepositoryAddress, docsText } from "./helpers/docs-files.ts";
import { docsHeadings, docsSection } from "./helpers/docs-markdown.ts";
import {
  descendantsOf,
  readMarkup,
  textOf,
  withId,
  type MarkupElement,
} from "./helpers/page-markup.ts";

/** Where the project takes donations. */
const { address: PROJECTS_OWN } = JSON.parse(
  docsText("tests/fixtures/donation-address.json"),
) as { readonly address: string };

/** The app's page. */
const PAGE = readMarkup(docsText("app/staking/ui/index.html"));

/**
 * Finds an element of the page by its id.
 *
 * @param id - The id.
 * @returns The element.
 */
function byId(id: string): MarkupElement {
  const [found] = withId(PAGE, id);
  assert.ok(found, `the page has no id "${id}"`);
  return found;
}

/**
 * Lists the items of the Help menu.
 *
 * @returns Each item, in the menu's order.
 */
function helpItems(): Array<MarkupElement> {
  return descendantsOf(byId("gofurs-help-menu")).filter(
    ({ name }) => name === "a" || name === "button",
  );
}

describe("the address that a person can send a gift to", () => {
  test("ships as the project's own, character by character", () => {
    assert.equal(loadDonationAddress(shipped), PROJECTS_OWN);
  });

  test("is one that a wallet holds the key of, and no account of a program", () => {
    assert.equal(isOffCurveAddress(address(PROJECTS_OWN)), false);
  });

  test("can be another by an override, for whoever hosts the app", () => {
    const other = dummyAddress(9);
    const read = overriding("donation.json", { address: other });
    assert.equal(loadDonationAddress(read), other);
  });

  test("is refused when it is no address, and so is a file without one, or with a key it does not take", () => {
    const refused = (override: unknown): string =>
      refusalOf(() =>
        loadDonationAddress(overriding("donation.json", override)),
      );
    assert.equal(
      refused({ address: PROJECTS_OWN.slice(0, 40) }),
      'config donation.json: "address" must be base58, 32 bytes: ' +
        PROJECTS_OWN.slice(0, 40),
    );
    assert.equal(
      refused({ memo: "thanks" }),
      "config donation.json: the file has a key it does not take: memo",
    );
    assert.equal(
      refusalOf(() => loadDonationAddress(onlyFile("donation.json", {}))),
      'config donation.json: "address" is missing',
    );
  });
});

describe("Donate", () => {
  test("is in the Help menu, and opens a dialog of that name", () => {
    const item = byId("gofurs-open-donate");
    assert.ok(helpItems().includes(item));
    assert.equal(textOf(item), "Donate");
    assert.equal(textOf(byId("gofurs-donate-title")), "Donate");
  });

  test("says that a donor must not expect any result, and that what is sent is on Solana", () => {
    const text = textOf(byId("gofurs-donate"));
    assert.match(
      text,
      /Please note, donors must not have any expectation of any result\./,
    );
    assert.match(
      text,
      /Send Solana \(\$SOL\), or the Solana token of your choice, to:/,
    );
  });

  test("takes the address from the settings alone: no page has it written in", () => {
    assert.equal(textOf(byId("gofurs-donate-address")), "---");
    for (const file of ["index", "user-manual", "disclosure"]) {
      const text = docsText(`app/staking/ui/${file}.html`);
      assert.ok(!text.includes(PROJECTS_OWN), `${file}.html has the address`);
    }
  });

  test("shows the address as text to copy, and as no link", () => {
    const dialog = descendantsOf(byId("gofurs-donate"));
    assert.ok(dialog.includes(byId("gofurs-donate-address")));
    assert.ok(!dialog.some(({ name }) => name === "a"));
    assert.equal(textOf(byId("gofurs-donate-copy")), "Copy the address");
    const said = byId("gofurs-donate-copied");
    assert.equal(said.attributes.get("role"), "status");
    assert.equal(textOf(said), "");
  });
});

describe("GitHub's Sponsor button", () => {
  /** The README's anchor that the button leads to. */
  const ANCHOR = "donations";

  /**
   * Takes the README's section that the button leads to.
   *
   * @returns Its text.
   */
  const section = (): string => {
    const readme = docsText("README.md");
    const heading = docsHeadings(readme).find((one) => one.anchor === ANCHOR);
    assert.ok(heading, `the README has no section "#${ANCHOR}"`);
    return docsSection(readme, heading);
  };

  test("leads to the README's Donations, and nowhere else", () => {
    const said = docsText(".github/FUNDING.yml")
      .split("\n")
      .filter((line) => line !== "" && !line.startsWith("#"));
    const link = `${docsRepositoryAddress()}#${ANCHOR}`;
    assert.deepEqual(said, ["custom:", `  - "${link}"`]);
  });

  test("shows the project's own address there, character by character, and no other", () => {
    assert.deepEqual(section().match(/[1-9A-HJ-NP-Za-km-z]{32,}/g), [
      PROJECTS_OWN,
    ]);
  });

  test("says there what the app's own dialog says: a donor must not expect any result", () => {
    assert.match(
      section().replaceAll("\n", " "),
      /Donors must not have any expectation of any result\./,
    );
  });
});

describe("Feedback", () => {
  test("is in the Help menu, and opens the project's list of issues in a new browser tab", () => {
    const { bugs } = JSON.parse(docsText("package.json")) as {
      readonly bugs: { readonly url: string };
    };
    const item = helpItems().find((one) => textOf(one) === "Feedback");
    assert.ok(item, "the Help menu has no Feedback");
    assert.equal(item.attributes.get("href"), bugs.url);
    assert.equal(item.attributes.get("target"), "_blank");
    assert.match(item.attributes.get("rel") ?? "", /\bnoopener\b/);
  });
});
