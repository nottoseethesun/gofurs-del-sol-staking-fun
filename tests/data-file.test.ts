/**
 * Tests of the app's own data file (`lib/storage/data-file.ts`): read
 * whole, and written whole or not at all, with a folder and a file no
 * other account may read. A write that fails leaves the file as it
 * was, and nothing beside it.
 *
 * Each test works in a folder of its own
 * (`tests/helpers/base-temp-folder.ts`).
 *
 * @module
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dataFile, dataFolder } from "../lib/storage/data-file.ts";
import {
  modeOf,
  namesIn,
  putFolder,
  putText,
  textAt,
} from "./helpers/base-disk.ts";
import { withTempFolder } from "./helpers/base-temp-folder.ts";

/** What the folder's owner may do, and no one else. */
const OWNER_FOLDER = 0o700;

/** What the file's owner may do, and no one else. */
const OWNER_FILE = 0o600;

describe("the data folder", () => {
  test("is an address that ends with a slash, so a file's name goes below it", () => {
    assert.equal(dataFolder("/home/me/data").href, "file:///home/me/data/");
  });

  test("named with a slash at its end, a space or a percent sign is the folder it says", () => {
    for (const path of ["/home/me/data/", "/home/me/my data", "/srv/100%"]) {
      const folder = dataFolder(path);
      assert.ok(folder.href.endsWith("/"), folder.href);
      assert.equal(
        fileURLToPath(new URL("settings.json", folder)),
        join(path, "settings.json"),
      );
    }
  });

  test("named from where the command runs is found there", () => {
    const folder = dataFolder("mine");
    assert.equal(fileURLToPath(folder), join(process.cwd(), "mine", "/"));
  });
});

describe("the data file", () => {
  test("that was never written reads as none, and the read makes no folder", async () => {
    await withTempFolder("data-file", async (folder) => {
      const file = dataFile(pathToFileURL(join(folder, "deep", "one.json")));
      assert.equal(await file.read(), null);
      assert.deepEqual(await namesIn(folder), []);
    });
  });

  test("is written with its folder, for its owner's eyes only, and read back whole", async () => {
    await withTempFolder("data-file", async (folder) => {
      const place = join(folder, "deep", "er", "one.json");
      const file = dataFile(pathToFileURL(place));
      await file.write("first, with a ✓\n");
      assert.equal(await file.read(), "first, with a ✓\n");
      assert.equal(await modeOf(place), OWNER_FILE);
      assert.equal(await modeOf(join(folder, "deep", "er")), OWNER_FOLDER);
      await file.write("second");
      assert.equal(await file.read(), "second");
      assert.equal(await modeOf(place), OWNER_FILE);
      assert.deepEqual(await namesIn(join(folder, "deep", "er")), ["one.json"]);
    });
  });

  test("takes the place of a file others could read, and they can no longer", async () => {
    await withTempFolder("data-file", async (folder) => {
      const place = join(folder, "one.json");
      await putText(place, "before", 0o644);
      await dataFile(pathToFileURL(place)).write("after");
      assert.equal(await textAt(place), "after");
      assert.equal(await modeOf(place), OWNER_FILE);
    });
  });

  test("two writes at once never mix: one of them stands, whole", async () => {
    await withTempFolder("data-file", async (folder) => {
      const file = dataFile(pathToFileURL(join(folder, "one.json")));
      const texts = ["a", "b", "c"].map((letter) => letter.repeat(100_000));
      await Promise.all(texts.map((text) => file.write(text)));
      assert.ok(texts.includes((await file.read()) ?? ""));
      assert.deepEqual(await namesIn(folder), ["one.json"]);
    });
  });

  test("a write that fails says so, and leaves what was there and nothing beside it", async () => {
    await withTempFolder("data-file", async (folder) => {
      /*- A folder stands where the file would go, and it is not empty.
          So the rename at the end of the write fails. */
      const place = join(folder, "one.json");
      await putFolder(place);
      await putText(join(place, "kept"), "kept");
      const file = dataFile(pathToFileURL(place));
      await assert.rejects(file.write("new"));
      assert.deepEqual(await namesIn(folder), ["one.json"]);
      assert.equal(await textAt(join(place, "kept")), "kept");
    });
  });

  test("a read that fails for another reason than a missing file is told", async () => {
    await withTempFolder("data-file", async (folder) => {
      const place = join(folder, "one.json");
      await putFolder(place);
      await assert.rejects(dataFile(pathToFileURL(place)).read(), {
        code: "EISDIR",
      });
    });
  });
});
