/**
 * Tests that the Gallery holds together: the page of screenshots on the
 * project's website (`scripts/build-pages-site/gallery.html`). Its header
 * is the User Manual's, its table of contents leads to each of its
 * headings, and it shows each screenshot of `assets/images/gallery/`, in
 * the order of the numbers that their names end in: 0, 1, 2 and so on.
 *
 * Each screenshot has a description, and its file's width and height. So
 * the page keeps the room for a picture that is still to come, and a link
 * of the table of contents ends where it should.
 *
 * Files are only read.
 *
 * @module
 */
import assert from "node:assert/strict";
import { posix } from "node:path";
import { describe, test } from "node:test";
import { repositoryFiles } from "../lib/storage/repository-files.ts";
import { SITE_FILES } from "../scripts/build-pages-site/site.ts";
import { docsFilesIn, GALLERY } from "./helpers/docs-files.ts";
import {
  descendantsOf,
  type MarkupElement,
  readMarkup,
  textOf,
} from "./helpers/page-markup.ts";
import {
  repositoryRoot,
  repositoryText,
} from "./helpers/scripts-repository.ts";

/** The folder of the screenshots. */
const FOLDER = "assets/images/gallery";

/** The User Manual. */
const MANUAL = "app/staking/ui/user-manual.html";

/**
 * Reads the number that a screenshot's name ends in: its place.
 *
 * @param file - The screenshot's file.
 * @returns Its number.
 */
function placeOf(file: string): number {
  const place = /_(\d+)\.jpg$/.exec(file)?.[1];
  assert.ok(place !== undefined, `${file} does not end in a number`);
  return Number(place);
}

/**
 * Lists the page's elements of one kind.
 *
 * @param name - The tag's name.
 * @returns Each one, in the page's order.
 */
function elementsNamed(name: string): Array<MarkupElement> {
  return readMarkup(repositoryText(GALLERY)).elements.filter(
    (element) => element.name === name,
  );
}

/**
 * Reads the size of a JPEG picture from its frame header. A header is
 * found by going from part to part: each has two bytes for its kind, two
 * for its length, and then its content.
 *
 * @param bytes - The file.
 * @returns The picture's width and height, in pixels.
 */
function jpegSize(bytes: Uint8Array): { width: number; height: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 2;
  /*- 0xffc0 begins the frame of a plain JPEG, and 0xffc2 that of one that
      shows itself whole at once and grows sharper as it loads. */
  while (![0xffc0, 0xffc2].includes(view.getUint16(at))) {
    at += 2 + view.getUint16(at + 2);
  }
  return { width: view.getUint16(at + 7), height: view.getUint16(at + 5) };
}

describe("the Gallery", () => {
  test("has the header of the User Manual, whose name leads to the page's top", () => {
    const [ours, manuals] = [GALLERY, MANUAL].map(
      (page) => /<header\b.*?<\/header>/s.exec(repositoryText(page))?.[0],
    );
    assert.ok(ours?.includes('href="#top"'));
    assert.equal(ours, manuals);
  });

  test("lists each of its headings in its table of contents, as it is written, and leads there", () => {
    const [contents] = elementsNamed("nav");
    assert.ok(contents, "the page has no table of contents");
    const headings = elementsNamed("h2").map((heading) => [
      `#${heading.attributes.get("id")}`,
      textOf(heading),
    ]);
    assert.deepEqual(
      descendantsOf(contents)
        .filter(({ name }) => name === "a")
        .map((link) => [link.attributes.get("href"), textOf(link)]),
      headings.filter(([place]) => place !== "#contents"),
    );
  });

  test("shows each screenshot of the folder, in the order of their numbers, which begin at 0 and leave none out", () => {
    const shown = elementsNamed("img").map(
      (picture) => picture.attributes.get("src") ?? "",
    );
    const kept = docsFilesIn(FOLDER, "").sort(
      (one, other) => placeOf(one) - placeOf(other),
    );
    assert.ok(kept.length > 0, "the folder has no screenshot");
    assert.deepEqual(
      kept.map((file) => placeOf(file)),
      [...kept.keys()],
    );
    assert.deepEqual(
      shown,
      kept.map((file) => `gallery/${posix.basename(file)}`),
    );
  });

  test("describes each screenshot, and gives the width and the height of its file", () => {
    const { read } = repositoryFiles(repositoryRoot());
    for (const { attributes } of elementsNamed("img")) {
      const shown = attributes.get("src") ?? "";
      const file = SITE_FILES.find(({ to }) => to === shown);
      assert.ok(file, `the site does not hold ${shown}`);
      assert.match(attributes.get("alt") ?? "", /^\p{Lu}.*\.$/u, shown);
      assert.deepEqual(
        {
          width: Number(attributes.get("width")),
          height: Number(attributes.get("height")),
        },
        jpegSize(read(file.from)),
        shown,
      );
    }
  });
});
