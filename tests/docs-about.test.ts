/**
 * Tests of what the Help menu opens besides the User Manual: About, and
 * Check for Updates, in the app's page (`app/staking/ui/index.html`).
 *
 * About repeats what stands elsewhere: the license's copyright line,
 * the license's file, the project's address, and the place of the
 * vignette at the top of the README. Check for Updates names what
 * starts the app again after an update, for each way to install it.
 * These tests hold each to its source, so none can fall behind it.
 *
 * The page is read as text. No browser is used.
 *
 * @module
 */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { describe, test } from "node:test";
import type { InstallWay } from "../lib/updates/update-commands.ts";
import { readmeCommands } from "../scripts/test-install/readme.ts";
import { docsText } from "./helpers/docs-files.ts";
import {
  descendantsOf,
  readMarkup,
  textOf,
  withId,
  type MarkupElement,
} from "./helpers/page-markup.ts";

/** The app's page. */
const PAGE = readMarkup(docsText("app/staking/ui/index.html"));

/** What the package says of itself. */
const PACKAGE = JSON.parse(docsText("package.json")) as {
  readonly name: string;
  readonly license: string;
  readonly homepage: string;
  readonly repository: { readonly url: string };
};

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
 * Finds the project's address on GitHub, as `package.json` gives it.
 *
 * @returns The address, with no slash at its end.
 */
function project(): string {
  return PACKAGE.repository.url.replace(/^git\+/, "").replace(/\.git$/, "");
}

/**
 * Finds a link of the About dialog by what it says.
 *
 * @param label - What it says.
 * @returns Where it leads.
 */
function aboutLink(label: string): string {
  const link = descendantsOf(byId("gofurs-about")).find(
    (element) => element.name === "a" && textOf(element) === label,
  );
  assert.ok(link, `About has no link "${label}"`);
  return link.attributes.get("href") ?? "";
}

/**
 * Works out the anchor GitHub gives a heading.
 *
 * @param heading - The heading's text.
 * @returns The anchor, without its `#`.
 */
function anchorOf(heading: string): string {
  return heading
    .toLowerCase()
    .replace(/[^a-z0-9 -]/g, "")
    .replaceAll(" ", "-");
}

describe("the Help menu", () => {
  test("ends with Check for Updates and, last, About", () => {
    const opener = PAGE.elements.find(
      (element) =>
        element.name === "button" &&
        element.attributes.get("aria-label") === "Help" &&
        element.attributes.has("commandfor"),
    );
    assert.ok(opener, "the page has no Help menu");
    const items = descendantsOf(byId(opener.attributes.get("commandfor") ?? ""))
      .filter(({ name }) => name === "a" || name === "button")
      .map(textOf);
    assert.deepEqual(items.slice(-2), ["Check for Updates", "About"]);
  });
});

describe("the About dialog", () => {
  test("names the app whole", () => {
    assert.match(
      textOf(byId("gofurs-about")),
      /^About Gofurs del Sol Staking Fun\b/,
    );
  });

  test("gives the license's own copyright line, with its year", () => {
    const [line] = /^ *Copyright \d{4} .+$/m.exec(docsText("LICENSE")) ?? [];
    assert.ok(line, "the license has no copyright line");
    assert.equal(textOf(byId("gofurs-about-copyright")), line.trim());
  });

  test("links to the license's file, under the license's own name", () => {
    assert.equal(PACKAGE.license, "Apache-2.0");
    assert.equal(
      aboutLink("Apache License, Version 2.0"),
      `${project()}/blob/main/LICENSE`,
    );
    assert.ok(existsSync("LICENSE"));
  });

  test("links to the project and to the vignette, both at the README's title", () => {
    const [, title] = /^# (.+)$/m.exec(docsText("README.md")) ?? [];
    assert.ok(title, "the README has no title");
    const place = `${project()}/tree/main#${anchorOf(title)}`;
    assert.equal(aboutLink("The project on GitHub"), place);
    assert.equal(aboutLink("The vignette, “Dusk on the Row”"), place);
    assert.match(docsText("README.md"), /Dusk on the Row/);
  });

  test("leads to Check for Updates", () => {
    const button = byId("gofurs-about-updates");
    assert.ok(descendantsOf(byId("gofurs-about")).includes(button));
    assert.equal(textOf(button), textOf(byId("gofurs-open-updates")));
    assert.equal(textOf(button), textOf(byId("gofurs-updates-title")));
  });
});

describe("the Check for Updates dialog", () => {
  test("leads to the parts of the manual on an update, and on a copy that someone hosts", () => {
    const manual = readMarkup(docsText("app/staking/ui/user-manual.html"));
    for (const [part, id] of [
      ["gofurs-updates-steps", "update"],
      ["gofurs-updates-hosted", "hosted"],
    ] as const) {
      const links = descendantsOf(byId(part)).filter(
        ({ name }) => name === "a",
      );
      assert.deepEqual(
        links.map((link) => link.attributes.get("href")),
        [`/user-manual.html#${id}`],
      );
      const [heading] = withId(manual, id);
      assert.ok(heading, `the manual has a part "${id}"`);
      assert.deepEqual(links.map(textOf), [textOf(heading)]);
    }
  });

  test("tells each way to install the app its own steps, and how it starts again", () => {
    const { npm, git } = readmeCommands(docsText("README.md"));
    const parts = descendantsOf(byId("gofurs-updates-steps")).filter(
      ({ attributes }) => attributes.has("data-way"),
    );
    const startsOf = (way: InstallWay): Array<string> =>
      parts
        .filter(({ attributes }) => attributes.get("data-way") === way)
        .flatMap(descendantsOf)
        .filter(({ name }) => name === "code")
        .map(textOf);
    assert.deepEqual(startsOf("npm"), [npm.start]);
    assert.deepEqual(startsOf("git"), [git.start]);
    assert.deepEqual(
      parts.map(({ attributes }) => attributes.get("data-way")),
      ["npm", "git", "npm", "git"],
    );
  });

  test("asks npm for this package's latest version", () => {
    const { latestPackage } = JSON.parse(
      docsText("config/defaults/updates.json"),
    ) as { readonly latestPackage: string };
    assert.equal(
      latestPackage,
      `https://registry.npmjs.org/${PACKAGE.name}/latest`,
    );
  });

  test("asks GitHub for this project's releases, and links to them", () => {
    const updates = JSON.parse(docsText("config/defaults/updates.json")) as {
      readonly latestRelease: string;
      readonly releasePage: string;
    };
    const { pathname } = new URL(project());
    assert.equal(
      updates.latestRelease,
      `https://api.github.com/repos${pathname}/releases/latest`,
    );
    assert.equal(updates.releasePage, `${project()}/releases/latest`);
  });
});
