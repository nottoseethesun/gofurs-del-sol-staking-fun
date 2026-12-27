/**
 * Tests of the GitHub Pages site's builder
 * (`scripts/build-pages-site/`): which files the site holds, which
 * links of a page count as files of the site, that a missing file or
 * a link to a file the site lacks stops the build before anything is
 * written, and that the command takes no argument. The disk is a map
 * in memory, but for one test that reads the project's real pages.
 *
 * @module
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { readIfPresent } from "../lib/storage/build-file.ts";
import { buildCommand } from "../scripts/build-pages-site/cli.ts";
import {
  BrokenSiteError,
  SITE_FILES,
  buildSite,
  localLinks,
  type SiteDisk,
  type SiteFile,
} from "../scripts/build-pages-site/site.ts";
import { GALLERY } from "./helpers/docs-files.ts";

/** The project's folder, which the site's real files come from. */
const PROJECT = new URL("../", import.meta.url);

/**
 * A disk in memory.
 *
 * @param sources - Each source file's text, by its name.
 * @returns The disk, what was read and what was written.
 */
function memoryDisk(sources: Readonly<Record<string, string>>): {
  readonly disk: SiteDisk;
  readonly reads: Array<string>;
  readonly written: Map<string, string>;
} {
  const reads: Array<string> = [];
  const written = new Map<string, string>();
  return {
    disk: {
      read: (from) => {
        reads.push(from);
        const text = sources[from];
        return Promise.resolve(
          text === undefined ? null : new TextEncoder().encode(text),
        );
      },
      write: (to, content) => {
        written.set(to, new TextDecoder().decode(content));
        return Promise.resolve();
      },
    },
    reads,
    written,
  };
}

test("a page's local links are its files, without # or ? parts", () => {
  const html =
    '<link rel="stylesheet" href="styles.css" />' +
    '<a href="disclosure.html">d</a>' +
    '<a href="user-manual.html#faq">f</a>' +
    '<img src="favicon.svg?v=2" alt="" />';
  assert.deepEqual(localLinks(html), [
    "styles.css",
    "disclosure.html",
    "user-manual.html",
    "favicon.svg",
  ]);
});

test("links to other sites and to a place in the page are not files", () => {
  const html =
    '<a href="#faq">f</a>' +
    '<a href="https://example.org/a.html">a</a>' +
    '<a href="mailto:someone@example.org">m</a>' +
    '<a href="//example.org/b.html">b</a>';
  assert.deepEqual(localLinks(html), []);
});

test("a file linked twice is named once", () => {
  const html = '<a href="a.html#one">1</a><a href="a.html#two">2</a>';
  assert.deepEqual(localLinks(html), ["a.html"]);
});

test("every file is copied unchanged, each source read once", async () => {
  const files: ReadonlyArray<SiteFile> = [
    { from: "manual.html", to: "index.html" },
    { from: "manual.html", to: "manual.html" },
    { from: "look.css", to: "look.css" },
  ];
  const manual =
    '<link rel="stylesheet" href="look.css" /><a href="manual.html#a">a</a>';
  const { disk, reads, written } = memoryDisk({
    "manual.html": manual,
    "look.css": "p { margin: 0; }",
  });
  const result = await buildSite(disk, files);
  assert.deepEqual(reads, ["manual.html", "look.css"]);
  assert.deepEqual(
    [...written],
    [
      ["index.html", manual],
      ["manual.html", manual],
      ["look.css", "p { margin: 0; }"],
    ],
  );
  assert.deepEqual(result, [
    { to: "index.html", bytes: manual.length },
    { to: "manual.html", bytes: manual.length },
    { to: "look.css", bytes: 16 },
  ]);
});

test("a link to a file the site lacks stops the build, nothing written", async () => {
  const { disk, written } = memoryDisk({
    "manual.html": '<a href="gone.html">g</a><a href="look.css">c</a>',
    "look.css": "",
  });
  await assert.rejects(
    buildSite(disk, [
      { from: "look.css", to: "look.css" },
      { from: "manual.html", to: "manual.html" },
    ]),
    (error: unknown) => {
      assert.ok(error instanceof BrokenSiteError);
      assert.match(error.message, /^manual\.html links to gone\.html, /);
      return true;
    },
  );
  assert.equal(written.size, 0);
});

test("a stylesheet's text is not read for links", async () => {
  const { disk, written } = memoryDisk({
    "look.css": 'a[href="gone.html"] { color: red; }',
  });
  await buildSite(disk, [{ from: "look.css", to: "look.css" }]);
  assert.equal(written.size, 1);
});

test("the site is the manual, twice, the Disclosure, the stylesheet, the icon's three files, and the Gallery with its screenshots", () => {
  const UI = "app/staking/ui";
  const [screenshots, files] = [true, false].map((wanted) =>
    SITE_FILES.filter(({ to }) => to.startsWith("gallery/") === wanted),
  );
  assert.deepEqual(
    files?.map(({ from, to }) => `${from} -> ${to}`),
    [
      `${UI}/user-manual.html -> index.html`,
      `${UI}/user-manual.html -> user-manual.html`,
      `${UI}/disclosure.html -> disclosure.html`,
      `${UI}/styles.css -> styles.css`,
      `${UI}/favicon.svg -> favicon.svg`,
      `${UI}/favicon.ico -> favicon.ico`,
      `${UI}/apple-touch-icon.png -> apple-touch-icon.png`,
      `${GALLERY} -> gallery.html`,
    ],
  );
  assert.ok(screenshots !== undefined && screenshots.length > 0);
  for (const { from, to } of screenshots) {
    assert.equal(from, `assets/images/${to}`);
  }
});

test("the project's own pages link only to files the site holds", async () => {
  const written = new Map<string, number>();
  const result = await buildSite({
    read: (from) => readIfPresent(new URL(from, PROJECT)),
    write: (to, content) => {
      written.set(to, content.length);
      return Promise.resolve();
    },
  });
  assert.equal(result.length, SITE_FILES.length);
  assert.equal(written.get("index.html"), written.get("user-manual.html"));
  assert.ok((written.get("disclosure.html") ?? 0) > 0);
});

test("a missing source file stops the build, nothing written", async () => {
  const { disk, written } = memoryDisk({ "look.css": "" });
  await assert.rejects(
    buildSite(disk, [
      { from: "look.css", to: "look.css" },
      { from: "manual.html", to: "manual.html" },
    ]),
    (error: unknown) => {
      assert.ok(error instanceof BrokenSiteError);
      assert.match(error.message, /^manual\.html is missing, /);
      return true;
    },
  );
  assert.equal(written.size, 0);
});

test("the command builds the site, and takes no argument", async () => {
  let builds = 0;
  const command = buildCommand(() => {
    builds += 1;
    return Promise.resolve();
  });
  await command.parseAsync(["node", "build-pages-site"]);
  assert.equal(builds, 1);
});

test("the command refuses an argument, and builds nothing", async () => {
  let builds = 0;
  const command = buildCommand(() => {
    builds += 1;
    return Promise.resolve();
  })
    .exitOverride()
    .configureOutput({ writeErr: () => undefined });
  await assert.rejects(
    command.parseAsync(["node", "build-pages-site", "elsewhere"]),
    /too many arguments/,
  );
  assert.equal(builds, 0);
});
