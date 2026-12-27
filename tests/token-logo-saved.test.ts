/**
 * Tests of the look for a token's saved logo
 * (`lib/token-logo/saved-logo.ts`), as the app takes it once for each
 * logo, when it starts. The answer is the address the logo is served at
 * when a usable one is saved, and none otherwise. The log then says why,
 * and what a page without the logo shows.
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
import { savedLogoAddress } from "../lib/token-logo/saved-logo.ts";
import { logInto } from "./helpers/base-log.ts";
import { withTempFolder, type TempFolder } from "./helpers/http-temp-folder.ts";
import { PNG_HEADER_BYTES, pngBytes } from "./helpers/server-png.ts";

/** The address the page asks for the saved logo by. */
const ADDRESS = "/token-logo.png";

/** The name the logo is saved under. */
const SAVED = "token-logo.png";

/** The tests' limits: a file of 100 bytes, and 64 pixels each way. */
const LIMITS = { maxBytes: 100, maxPixels: 64 };

/** What the log says of a page that has no logo. */
const WITHOUT = "a browser that stores no copy of it shows $gofurs";

/** What a look for the saved logo came to. */
interface Look {
  /** The logo's address, or `null` for none. */
  readonly address: string | null;
  /** Each line logged, oldest first. */
  readonly lines: ReadonlyArray<string>;
}

/**
 * Looks for a logo in a folder that may hold one.
 *
 * @param folder - The folder the logo is saved in, or is not.
 * @returns What the look came to.
 */
async function lookIn(folder: TempFolder): Promise<Look> {
  const lines: Array<string> = [];
  const address = await savedLogoAddress({
    name: "the coin's logo",
    read: () => readIfPresent(folder.at(SAVED)),
    address: ADDRESS,
    instead: "$gofurs",
    limits: LIMITS,
    log: logInto(lines),
  });
  return { address, lines };
}

describe("the look for a token's saved logo", () => {
  test("gives the address the logo is served at, when one is saved, and logs nothing", async () => {
    await withTempFolder("saved-logo", async (folder) => {
      await folder.write(SAVED, pngBytes(48, 32));
      assert.deepEqual(await lookIn(folder), { address: ADDRESS, lines: [] });
    });
  });

  test("gives none when no logo is saved, and the log says how to get one", async () => {
    await withTempFolder("saved-logo", async (folder) => {
      assert.deepEqual(await lookIn(folder), {
        address: null,
        lines: [
          `[staking] the coin's logo is not saved: ${WITHOUT}. npm run build fetches it.`,
        ],
      });
    });
  });

  test("gives none when the saved file is not a PNG image, and the log says so", async () => {
    await withTempFolder("saved-logo", async (folder) => {
      await folder.write(SAVED, '<svg xmlns="http://www.w3.org/2000/svg"/>');
      assert.deepEqual(await lookIn(folder), {
        address: null,
        lines: [
          `[staking] the coin's logo is not used, as it is not a PNG image: ${WITHOUT}`,
        ],
      });
    });
  });

  test("gives none when the saved logo is over the size limit, or the pixel limit", async () => {
    await withTempFolder("saved-logo", async (folder) => {
      await folder.write(SAVED, pngBytes(48, 32, 101 - PNG_HEADER_BYTES));
      assert.deepEqual(await lookIn(folder), {
        address: null,
        lines: [
          `[staking] the coin's logo is not used, as it is larger than 100 bytes: ${WITHOUT}`,
        ],
      });
      await folder.write(SAVED, pngBytes(65, 64));
      assert.deepEqual(await lookIn(folder), {
        address: null,
        lines: [
          `[staking] the coin's logo is not used, as it is 65 by 64 pixels, and the most allowed is 64 each way: ${WITHOUT}`,
        ],
      });
    });
  });

  test("gives none when the saved logo cannot be read, and the log says why", async () => {
    await withTempFolder("saved-logo", async (folder) => {
      /*- A folder stands where the logo's file should be. */
      await folder.write(`${SAVED}/inside.txt`, "not a logo");
      const { address, lines } = await lookIn(folder);
      assert.equal(address, null);
      assert.equal(lines.length, 1);
      assert.match(
        lines[0] ?? "",
        /^\[staking\] the coin's logo cannot be read \(.+\): a browser that stores no copy of it shows \$gofurs$/,
      );
    });
  });
});
