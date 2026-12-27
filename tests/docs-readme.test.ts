/**
 * Tests that the README (`README.md`) holds what a newcomer needs,
 * and that it agrees with the files it speaks of: its banner image and
 * the scene under it, its screenshots and the Gallery that has the rest,
 * its Install section and the Prerequisites that section leads to, the
 * three ways to install that Update and Uninstall have too, the document
 * its Configure section leads to, and the address it says the app opens
 * at.
 *
 * `docs-markdown.test.ts` holds the README's table of contents and
 * its links to the rules every document keeps. The examples in its
 * Configure section are held by `docs-configuration.test.ts`. Nothing
 * is written.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { loadServerSettings } from "../lib/config/settings.ts";
import { shipped } from "./helpers/config.ts";
import { docsPathKind, docsSiteAddress } from "./helpers/docs-files.ts";
import {
  CONTENTS_HEADING,
  docsCommands,
  docsHeadings,
  docsLinks,
  docsSection,
  type DocsHeading,
} from "./helpers/docs-markdown.ts";
import { repositoryText } from "./helpers/scripts-repository.ts";

/** The README. */
const README = "README.md";

/** The section that tells the banner's scene, by its heading. */
const SCENE = "Dusk on the Row";

/** The image the README opens with. */
const BANNER = "assets/images/banner-image.jpg";

/** The section that shows the app, by its heading. */
const SCREENSHOTS = "Screenshots";

/** The pictures of the app in that section: the Gallery's first two. */
const PICTURES: ReadonlyArray<string> = [
  "assets/images/gallery/top_wallet-connected_0.jpg",
  "assets/images/gallery/your-stakes_1.jpg",
];

/** The ways to install, as their headings name them, in order. */
const WAYS: ReadonlyArray<string> = [
  "From npm (Recommended)",
  "From a GitHub Release",
  "From Source (e.g. `git clone ...`)",
];

/** The document that has every setting. */
const SETTINGS = "docs/configuration.md";

/** An address on this computer, with its port. */
const LOCAL_ADDRESS = /http:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):\d+/g;

/**
 * Each computer the Prerequisites must cover: how its section's
 * heading names it, and the command that installs with its tool.
 */
const COVERED: ReadonlyArray<{
  readonly computer: string;
  readonly heading: RegExp;
  readonly command: RegExp;
}> = [
  {
    computer: "Linux, with apt",
    heading: /Debian|Ubuntu/,
    command: /^sudo apt(?:-get)? install\b/,
  },
  {
    computer: "Linux, the Red Hat way",
    heading: /Red Hat/,
    command: /^sudo (?:dnf|yum) install\b/,
  },
  {
    computer: "macOS and Linux, with Homebrew",
    heading: /macOS and Linux/,
    command: /^brew install\b/,
  },
  {
    computer: "a Mac with an Intel processor, with nvm",
    heading: /Intel/,
    command: /^nvm install 26$/,
  },
  {
    computer: "Windows, with Chocolatey",
    heading: /Windows/,
    command: /^choco install\b/,
  },
];

/**
 * Finds one of the README's sections by its heading.
 *
 * @param text - The README.
 * @param title - The heading's text.
 * @returns The heading.
 */
function sectionNamed(text: string, title: string): DocsHeading {
  const heading = docsHeadings(text).find(
    (one) => one.level === 2 && one.text === title,
  );
  assert.ok(heading, `the README has no "## ${title}" section`);
  return heading;
}

/**
 * Lists the headings inside a section.
 *
 * @param text - The README.
 * @param section - The section's heading.
 * @returns Each deeper heading, up to the next section.
 */
function headingsIn(text: string, section: DocsHeading): Array<DocsHeading> {
  const all = docsHeadings(text);
  const next = all.find(
    (one) => one.line > section.line && one.level <= section.level,
  );
  return all.filter(
    (one) =>
      one.line > section.line && (next === undefined || one.line < next.line),
  );
}

describe("the README's opening", () => {
  test("the banner is the only image above the first section", () => {
    const text = repositoryText(README);
    const first = docsHeadings(text).find((one) => one.level === 2);
    assert.ok(first, "the README has no section");
    const above = docsLinks(text).filter(
      (link) => link.image && link.line < first.line,
    );
    assert.deepEqual(
      above.map((image) => image.target),
      [BANNER],
    );
    const opening = text.split("\n").slice(0, first.line - 1);
    assert.equal(
      opening.some((line) => /<img\b/i.test(line)),
      false,
      "an image is written as HTML above the first section",
    );
  });

  test("the banner's file is in the repository", () => {
    assert.equal(docsPathKind(BANNER), "file");
  });

  test("the scene shows its first paragraph, and folds the rest away until a reader asks for it", () => {
    const text = repositoryText(README);
    const scene = docsSection(text, sectionNamed(text, SCENE)).trim();
    const [first, opening, next] = scene.split("\n\n");
    assert.match(first ?? "", /^It is evening in Monterey\b.*\.$/);
    /*- `open` would unfold it, whatever its value. The empty lines after
        the summary and before the end have GitHub read what is inside
        as Markdown. */
    assert.equal(
      opening,
      "<details>\n<summary>. . . Discover more about this scene</summary>",
    );
    assert.match(next ?? "", /^The burrow is the safe choice\b/);
    assert.ok(scene.endsWith("January 1945)._\n\n</details>"));
    assert.equal(scene.match(/<\/?(?:details|summary)\b/g)?.length, 4);
  });
});

describe("the README's Screenshots", () => {
  test("come right after the Table of Contents", () => {
    const titles = docsHeadings(repositoryText(README))
      .filter((one) => one.level === 2)
      .map((one) => one.text);
    assert.equal(
      titles.indexOf(SCREENSHOTS) - 1,
      titles.indexOf(CONTENTS_HEADING),
    );
  });

  test("show the app, and then lead to the Gallery on the project's website", () => {
    const text = repositoryText(README);
    const links = docsLinks(docsSection(text, sectionNamed(text, SCREENSHOTS)));
    assert.deepEqual(
      links.map(({ image, target }) => [image, target]),
      [
        ...PICTURES.map((picture) => [true, picture]),
        [false, `${docsSiteAddress()}gallery.html`],
      ],
    );
  });
});

describe("the README's Install section", () => {
  test("gives the install from npm first, and recommends that one alone", () => {
    const text = repositoryText(README);
    const ways = headingsIn(text, sectionNamed(text, "Install")).filter(
      (one) => one.level === 3,
    );
    const [first, ...rest] = ways;
    assert.ok(first, "the Install section names no way to install");
    assert.match(first.text, /npm/);
    assert.match(first.text, /recommended/i);
    assert.deepEqual(
      rest.filter((way) => /recommended/i.test(way.text)),
      [],
      "a second way to install is recommended too",
    );
    assert.ok(rest.length > 0, "the Install section names one way only");
  });

  test("the recommended way gives the npm command that installs the app", () => {
    const text = repositoryText(README);
    const [first] = headingsIn(text, sectionNamed(text, "Install"));
    assert.ok(first, "the Install section names no way to install");
    const commands = docsCommands(docsSection(text, first));
    assert.ok(
      commands.some((line) =>
        /^(?:sudo )?npm install (?:--global|-g)\b/.test(line),
      ),
      `"${first.text}" gives no "npm install --global" command`,
    );
  });

  test("leads to the Prerequisites", () => {
    const text = repositoryText(README);
    const prerequisites = sectionNamed(text, "Prerequisites");
    const install = sectionNamed(text, "Install");
    const links = docsLinks(docsSection(text, install)).map(
      (link) => link.target,
    );
    assert.ok(
      links.includes(`#${prerequisites.anchor}`),
      `the Install section has no link to #${prerequisites.anchor}`,
    );
    assert.ok(
      prerequisites.line < install.line,
      "the Prerequisites come after the Install section",
    );
  });
});

describe("the README's three ways to install", () => {
  for (const title of ["Install", "Update", "Uninstall"]) {
    test(`are in ${title}, under the same headings, and each says what to do`, () => {
      const text = repositoryText(README);
      const parts = headingsIn(text, sectionNamed(text, title)).filter(
        (one) => one.level === 3,
      );
      const ways = parts.slice(0, WAYS.length);
      assert.deepEqual(
        ways.map((way) => way.text),
        WAYS,
      );
      /*- Install alone has more: how to offer the app to others. */
      assert.equal(parts.length > WAYS.length, title === "Install");
      for (const way of ways) {
        assert.notEqual(docsSection(text, way).trim(), "", way.text);
      }
    });
  }
});

describe("the README's Prerequisites", () => {
  for (const { computer, heading, command } of COVERED) {
    test(`cover ${computer}, with the command that installs`, () => {
      const text = repositoryText(README);
      const section = headingsIn(
        text,
        sectionNamed(text, "Prerequisites"),
      ).find((one) => heading.test(one.text));
      assert.ok(section, `no heading of the Prerequisites names ${computer}`);
      const commands = docsCommands(docsSection(text, section));
      assert.ok(
        commands.some((line) => command.test(line)),
        `"${section.text}" gives no command like ${String(command)}`,
      );
    });
  }
});

describe("the README's account of the settings", () => {
  test("leads to the document that has every setting", () => {
    const text = repositoryText(README);
    const section = docsSection(text, sectionNamed(text, "Configure"));
    assert.ok(docsLinks(section).some((link) => link.target === SETTINGS));
  });

  test("the address it says the app opens at is the shipped one", () => {
    const { host, port } = loadServerSettings(shipped);
    const named = repositoryText(README).match(LOCAL_ADDRESS) ?? [];
    assert.ok(named.length > 0, "the README names no address to open");
    for (const address of named) {
      assert.equal(address, `http://${host}:${port}`);
    }
  });
});
