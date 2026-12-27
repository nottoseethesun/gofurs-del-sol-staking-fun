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
import {
  descendantsOf,
  readMarkup,
  textOf,
  theElement,
  withId,
} from "./helpers/page-markup.ts";
import { repositoryText } from "./helpers/scripts-repository.ts";

/** The app's page. */
const PAGE = readMarkup(repositoryText("app/staking/ui/index.html"));

/** What the package says of itself. */
const PACKAGE = JSON.parse(repositoryText("package.json")) as {
  readonly name: string;
  readonly license: string;
  readonly homepage: string;
  readonly repository: { readonly url: string };
};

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
  const link = descendantsOf(theElement(PAGE, "gofurs-about")).find(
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
  test("ends with Check for Updates, the Disclosure and, last, About", () => {
    const opener = PAGE.elements.find(
      (element) =>
        element.name === "button" &&
        element.attributes.get("aria-label") === "Help" &&
        element.attributes.has("commandfor"),
    );
    assert.ok(opener, "the page has no Help menu");
    const items = descendantsOf(
      theElement(PAGE, opener.attributes.get("commandfor") ?? ""),
    )
      .filter(({ name }) => name === "a" || name === "button")
      .map(textOf);
    assert.deepEqual(items.slice(-3), [
      "Check for Updates",
      "Disclosure",
      "About",
    ]);
  });
});

describe("the About dialog", () => {
  test("names the app whole", () => {
    assert.match(
      textOf(theElement(PAGE, "gofurs-about")),
      /^About Gofurs del Sol Staking Fun\b/,
    );
  });

  test("gives the license's own copyright line, with its year", () => {
    const [line] =
      /^ *Copyright \d{4} .+$/m.exec(repositoryText("LICENSE")) ?? [];
    assert.ok(line, "the license has no copyright line");
    assert.equal(
      textOf(theElement(PAGE, "gofurs-about-copyright")),
      line.trim(),
    );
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
    const [, title] = /^# (.+)$/m.exec(repositoryText("README.md")) ?? [];
    assert.ok(title, "the README has no title");
    const place = `${project()}/tree/main#${anchorOf(title)}`;
    assert.equal(aboutLink("The Project on GitHub"), place);
    assert.equal(aboutLink("The Vignette, “Dusk on the Row”"), place);
    assert.match(repositoryText("README.md"), /Dusk on the Row/);
  });

  test("leads to Check for Updates", () => {
    const button = theElement(PAGE, "gofurs-about-updates");
    assert.ok(descendantsOf(theElement(PAGE, "gofurs-about")).includes(button));
    assert.equal(
      textOf(button),
      textOf(theElement(PAGE, "gofurs-open-updates")),
    );
    assert.equal(
      textOf(button),
      textOf(theElement(PAGE, "gofurs-updates-title")),
    );
  });
});

describe("the Check for Updates dialog", () => {
  test("leads to the parts of the manual on an update, and on a copy that someone hosts", () => {
    const manual = readMarkup(
      repositoryText("app/staking/ui/user-manual.html"),
    );
    for (const [part, id] of [
      ["gofurs-updates-steps", "update"],
      ["gofurs-updates-hosted", "hosted"],
    ] as const) {
      const links = descendantsOf(theElement(PAGE, part)).filter(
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
    const { git, release } = readmeCommands(repositoryText("README.md"));
    const parts = descendantsOf(
      theElement(PAGE, "gofurs-updates-steps"),
    ).filter(({ attributes }) => attributes.has("data-way"));
    const startsOf = (way: InstallWay): Array<string> =>
      parts
        .filter(({ attributes }) => attributes.get("data-way") === way)
        .flatMap(descendantsOf)
        .filter(({ name }) => name === "code")
        .map(textOf);
    assert.deepEqual(startsOf("npm"), ["---"], "the server names it");
    assert.deepEqual(startsOf("git"), [git.start]);
    assert.deepEqual(startsOf("release"), [release.start]);
    assert.deepEqual(
      parts.map(({ attributes }) => attributes.get("data-way")),
      ["npm", "git", "release", "npm", "git", "release"],
    );
  });

  test("names the terminal's window as the one to close, and the reload as the last step, as the manual does", () => {
    const manual = readMarkup(
      repositoryText("app/staking/ui/user-manual.html"),
    );
    const [heading] = withId(manual, "update");
    const list = manual.elements.find(
      ({ name, line }) => name === "ol" && line > (heading?.line ?? Infinity),
    );
    assert.ok(list, 'the manual has steps under "update"');
    for (const place of [theElement(PAGE, "gofurs-updates-steps"), list]) {
      const steps = descendantsOf(place)
        .filter(({ name }) => name === "li")
        .map(textOf);
      assert.equal(steps.length, 4);
      assert.match(steps[0] ?? "", /^Stop the app: close the terminal window/);
      assert.match(steps[2] ?? "", /^Start the /);
      assert.match(steps[3] ?? "", /^Reload .* browser tab or window/);
    }
  });

  test("asks npm for this package's latest version", () => {
    const { latestPackage } = JSON.parse(
      repositoryText("config/defaults/updates.json"),
    ) as { readonly latestPackage: string };
    assert.equal(
      latestPackage,
      `https://registry.npmjs.org/${PACKAGE.name}/latest`,
    );
  });

  test("asks GitHub for this project's releases, and links to them", () => {
    const updates = JSON.parse(
      repositoryText("config/defaults/updates.json"),
    ) as {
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
