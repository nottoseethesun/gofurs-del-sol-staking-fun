/**
 * Tests of the token's mark (`lib/token-logo/saved-logo.ts`): what the
 * page puts in front of an amount of the staked token. The getter
 * answers with the address the saved logo is served at when a usable
 * logo is saved, and with the token's symbol as text when none is. It
 * is a string either way, and the page tells the two apart by the
 * slash an address begins with.
 *
 * The saved logo is looked for in a temp folder of each test's own,
 * through the reader the app itself uses
 * (`lib/storage/build-file.ts`). Each image is a PNG header built in
 * code (`tests/helpers/server-png.ts`).
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { readIfPresent } from "../lib/storage/build-file.ts";
import {
  isLogoAddress,
  tokenMarkGetter,
} from "../lib/token-logo/saved-logo.ts";
import { logInto } from "./helpers/base-log.ts";
import { withTempFolder, type TempFolder } from "./helpers/http-temp-folder.ts";
import { PNG_HEADER_BYTES, pngBytes } from "./helpers/server-png.ts";

/** The address the page asks for the saved logo by. */
const ADDRESS = "/token-logo.png";

/** The name the logo is saved under. */
const SAVED = "token-logo.png";

/** The tests' limits: a file of 100 bytes, and 64 pixels each way. */
const LIMITS = { maxBytes: 100, maxPixels: 64 };

/** The token's mark, as built over a folder, and what building it did. */
interface Built {
  /** The getter. */
  readonly mark: () => string;
  /** Each line logged, oldest first. */
  readonly lines: ReadonlyArray<string>;
  /** How many times the saved logo has been looked for. */
  readonly reads: () => number;
}

/**
 * Builds the getter of the token's mark over a folder that may hold a
 * saved logo.
 *
 * @param folder - The folder the logo is saved in, or is not.
 * @param text - What stands in for the logo; `$gofurs` when omitted.
 * @returns The getter, and what building it did.
 */
async function markOver(
  folder: TempFolder,
  text: string = "$gofurs",
): Promise<Built> {
  const lines: Array<string> = [];
  let reads = 0;
  const mark = await tokenMarkGetter({
    read: () => {
      reads += 1;
      return readIfPresent(folder.at(SAVED));
    },
    address: ADDRESS,
    text,
    limits: LIMITS,
    log: logInto(lines),
  });
  return { mark, lines, reads: () => reads };
}

describe("the token's mark", () => {
  test("is the address the saved logo is served at, when a logo is saved", async () => {
    await withTempFolder("saved-logo", async (folder) => {
      await folder.write(SAVED, pngBytes(48, 32));
      const { mark, lines } = await markOver(folder);
      assert.equal(mark(), "/token-logo.png");
      assert.equal(typeof mark(), "string");
      assert.equal(isLogoAddress(mark()), true);
      assert.deepEqual(lines, []);
    });
  });

  test("is the text $gofurs when no logo is saved, and the log says how to get one", async () => {
    await withTempFolder("saved-logo", async (folder) => {
      const { mark, lines } = await markOver(folder);
      assert.equal(mark(), "$gofurs");
      assert.equal(typeof mark(), "string");
      assert.equal(isLogoAddress(mark()), false);
      assert.deepEqual(lines, [
        "[staking] no coin logo is saved: amounts show $gofurs. npm run build fetches it.",
      ]);
    });
  });

  test("is whatever text the settings give, when no logo is saved", async () => {
    await withTempFolder("saved-logo", async (folder) => {
      const { mark, lines } = await markOver(folder, "GOFURS");
      assert.equal(mark(), "GOFURS");
      assert.deepEqual(lines, [
        "[staking] no coin logo is saved: amounts show GOFURS. npm run build fetches it.",
      ]);
    });
  });

  test("is the text when the saved file is not a PNG image, and the log says so", async () => {
    await withTempFolder("saved-logo", async (folder) => {
      await folder.write(SAVED, '<svg xmlns="http://www.w3.org/2000/svg"/>');
      const { mark, lines } = await markOver(folder);
      assert.equal(mark(), "$gofurs");
      assert.deepEqual(lines, [
        "[staking] the saved coin logo is not used, as it is not a PNG image: amounts show $gofurs",
      ]);
    });
  });

  test("is the text when the saved logo is over the size limit, or the pixel limit", async () => {
    await withTempFolder("saved-logo", async (folder) => {
      await folder.write(SAVED, pngBytes(48, 32, 101 - PNG_HEADER_BYTES));
      const large = await markOver(folder);
      assert.equal(large.mark(), "$gofurs");
      assert.deepEqual(large.lines, [
        "[staking] the saved coin logo is not used, as it is larger than 100 bytes: amounts show $gofurs",
      ]);
      await folder.write(SAVED, pngBytes(65, 64));
      const wide = await markOver(folder);
      assert.equal(wide.mark(), "$gofurs");
      assert.deepEqual(wide.lines, [
        "[staking] the saved coin logo is not used, as it is 65 by 64 pixels, and the most allowed is 64 each way: amounts show $gofurs",
      ]);
    });
  });

  test("is the text when the saved logo cannot be read, and the log says why", async () => {
    await withTempFolder("saved-logo", async (folder) => {
      /*- A folder stands where the logo's file should be. */
      await folder.write(`${SAVED}/inside.txt`, "not a logo");
      const { mark, lines } = await markOver(folder);
      assert.equal(mark(), "$gofurs");
      assert.equal(lines.length, 1);
      assert.match(
        lines[0] ?? "",
        /^\[staking\] the saved coin logo cannot be read \(.+\): amounts show \$gofurs$/,
      );
    });
  });

  test("is settled once, when the getter is built: the logo is not looked for again", async () => {
    await withTempFolder("saved-logo", async (folder) => {
      const { mark, reads } = await markOver(folder);
      assert.equal(mark(), "$gofurs");
      await folder.write(SAVED, pngBytes(48, 32));
      assert.equal(mark(), "$gofurs");
      assert.equal(mark(), "$gofurs");
      assert.equal(reads(), 1);
      const { mark: next } = await markOver(folder);
      assert.equal(next(), "/token-logo.png", "the next start finds it");
    });
  });
});

describe("isLogoAddress", () => {
  test("takes what begins with a slash for a logo's address, and anything else for text", () => {
    assert.equal(isLogoAddress("/token-logo.png"), true);
    for (const text of [
      "$gofurs",
      "GOFURS",
      "GOFURS/USD",
      "token-logo.png",
      "",
    ]) {
      assert.equal(isLogoAddress(text), false, text);
    }
  });
});
