/**
 * Tests of the name of a file that a page names
 * (`lib/storage/fingerprints.ts`): the plain name, with a fingerprint of
 * what the file holds in front of its type. The name changes with the
 * content and with nothing else. A plain name also tells the names that
 * the file had, and may have, from every other name in the folder.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  fingerprintedName,
  isFingerprinted,
} from "../lib/storage/fingerprints.ts";

/** How the SHA-256 hash of the text "abc" begins, as its standard says. */
const ABC = "ba7816bf8f01cfea";

/**
 * Writes a text as a file holds it.
 *
 * @param text - The text.
 * @returns Its bytes.
 */
function bytesOf(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

describe("a file's name with its fingerprint", () => {
  test("has the first 16 characters of the content's SHA-256 in front of the type", () => {
    assert.equal(
      fingerprintedName("styles.css", bytesOf("abc")),
      `styles-${ABC}.css`,
    );
    assert.equal(
      fingerprintedName("styles.css", bytesOf("")),
      "styles-e3b0c44298fc1c14.css",
    );
  });

  test("keeps the rest of the plain name, whatever hyphens and dots it has", () => {
    for (const [plain, name] of [
      ["apple-touch-icon.png", `apple-touch-icon-${ABC}.png`],
      ["app.min.js", `app.min-${ABC}.js`],
      ["LICENSE", `LICENSE-${ABC}`],
    ] as const) {
      assert.equal(fingerprintedName(plain, bytesOf("abc")), name);
    }
  });

  test("is another once the content is another, and the same for as long as it is not", () => {
    const name = fingerprintedName("app.js", bytesOf("let a = 1;"));
    assert.equal(fingerprintedName("app.js", bytesOf("let a = 1;")), name);
    assert.notEqual(fingerprintedName("app.js", bytesOf("let a = 2;")), name);
  });
});

describe("a file's plain name", () => {
  test("knows the file by its name with a fingerprint, of whatever content", () => {
    for (const plain of ["styles.css", "apple-touch-icon.png", "LICENSE"]) {
      for (const content of ["", "abc", "another"]) {
        const name = fingerprintedName(plain, bytesOf(content));
        assert.equal(isFingerprinted(name, plain), true, name);
      }
    }
  });

  test("takes no other name for one: not the plain name, nor another file's, nor one that is being written", () => {
    for (const name of [
      "styles.css",
      "styles-.css",
      `styles-${ABC.slice(1)}.css`,
      `styles-${ABC}0.css`,
      `styles-${ABC.toUpperCase()}.css`,
      `styles-${ABC.slice(1)}g.css`,
      `styles_${ABC}.css`,
      `styles${ABC}.css`,
      `styles-${ABC}.js`,
      `styles-${ABC}.css.0b5e2c1a.tmp`,
      `my-styles-${ABC}.css`,
      `styles-old-${ABC}.css`,
      `../styles-${ABC}.css`,
      "",
    ]) {
      assert.equal(isFingerprinted(name, "styles.css"), false, name);
    }
  });

  test("tells two files apart whose names end alike", () => {
    const icon = fingerprintedName("icon.png", bytesOf("abc"));
    const touch = fingerprintedName("touch-icon.png", bytesOf("abc"));
    assert.equal(isFingerprinted(touch, "icon.png"), false);
    assert.equal(isFingerprinted(icon, "touch-icon.png"), false);
  });
});
