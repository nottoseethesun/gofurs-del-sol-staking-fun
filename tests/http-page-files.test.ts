/**
 * Tests of an app's page files (`lib/http/page-files.ts`): a file is
 * given by the name its page asks for, from the app's own map of
 * places, as it was when the app started; the page counts as built when
 * its bundle was there; and an app whose page is not built refuses to
 * start, in words that name the script to run.
 *
 * The files are in a temp folder of each test's own.
 *
 * @module
 */
import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { describe, test } from "node:test";
import { pageFiles, requirePageBuilt } from "../lib/http/page-files.ts";
import { isMissing } from "../lib/storage/build-file.ts";
import { UserError } from "../lib/user-error.ts";
import { withTempFolder, type TempFolder } from "./helpers/http-temp-folder.ts";

/** The names a small page asks for its files by. */
type Name = "index.html" | "app.js" | "logo.png";

/**
 * Maps a small page's files to their places in a folder. The page's
 * script is kept under another name than the page asks for it by, as
 * the app keeps its own.
 *
 * @param folder - The folder.
 * @returns Each file's place, by the name the page asks for.
 */
function placesIn(folder: TempFolder): Record<Name, URL> {
  return {
    "index.html": folder.at("index.html"),
    "app.js": folder.at("built/main.js"),
    "logo.png": folder.at("logo.png"),
  };
}

describe("pageFiles", () => {
  test("reads a file by the name the page asks for, byte for byte", async () => {
    await withTempFolder("page-files", async (folder) => {
      await folder.write("index.html", "<!doctype html><title>Page</title>");
      await folder.write("built/main.js", "console.log('page');\n");
      await folder.write("logo.png", Uint8Array.of(137, 80, 78, 71, 0, 255));
      const files = pageFiles(placesIn(folder), "app.js");
      assert.equal(
        new TextDecoder().decode(await files.read("index.html")),
        "<!doctype html><title>Page</title>",
      );
      assert.equal(
        new TextDecoder().decode(await files.read("app.js")),
        "console.log('page');\n",
      );
      assert.deepEqual(
        await files.read("logo.png"),
        Uint8Array.of(137, 80, 78, 71, 0, 255),
      );
    });
  });

  test("a file that a build or an update changes, removes or adds while the app runs is given as it was at the start", async () => {
    await withTempFolder("page-files", async (folder) => {
      await folder.write("index.html", "the first page");
      await folder.write("built/main.js", "the first script");
      const files = pageFiles(placesIn(folder), "app.js");
      assert.equal(await files.isBuilt(), true);
      const given = async (name: Name): Promise<string> =>
        new TextDecoder().decode(await files.read(name));
      assert.equal(await given("index.html"), "the first page");
      await folder.write("index.html", "another page");
      await rm(folder.at("built/main.js"));
      await folder.write("logo.png", "a logo");
      assert.equal(await given("index.html"), "the first page");
      assert.equal(await given("app.js"), "the first script");
      assert.equal(await files.isBuilt(), true);
      await assert.rejects(files.read("logo.png"), (error) => isMissing(error));
    });
  });

  test("a file that is not there fails the read as missing", async () => {
    await withTempFolder("page-files", async (folder) => {
      const files = pageFiles(placesIn(folder), "app.js");
      await assert.rejects(files.read("logo.png"), (error) => isMissing(error));
    });
  });

  test("the page is built when its bundle exists, and not before", async () => {
    await withTempFolder("page-files", async (folder) => {
      const isBuilt = (): Promise<boolean> =>
        pageFiles(placesIn(folder), "app.js").isBuilt();
      await folder.write("index.html", "<!doctype html>");
      assert.equal(await isBuilt(), false);
      await folder.write("built/main.js", "");
      assert.equal(await isBuilt(), true);
    });
  });

  test("a bundle that is there and cannot be read is told as that, and not as a page that is not built", async () => {
    await withTempFolder("page-files", async (folder) => {
      await folder.write("built/main.js/inner.txt", "a folder in its place");
      const files = pageFiles(placesIn(folder), "app.js");
      await assert.rejects(files.isBuilt(), { code: "EISDIR" });
    });
  });

  test("which file is the bundle is the app's to say", async () => {
    await withTempFolder("page-files", async (folder) => {
      await folder.write("index.html", "<!doctype html>");
      const places = placesIn(folder);
      assert.equal(await pageFiles(places, "index.html").isBuilt(), true);
      assert.equal(await pageFiles(places, "app.js").isBuilt(), false);
    });
  });
});

describe("requirePageBuilt", () => {
  test("lets an app whose page is built start", async () => {
    await requirePageBuilt(() => Promise.resolve(true), "build");
    await withTempFolder("page-files", async (folder) => {
      await folder.write("built/main.js", "");
      const files = pageFiles(placesIn(folder), "app.js");
      await requirePageBuilt(files.isBuilt, "build");
    });
  });

  test("refuses an app whose page is not built, and names the script that builds it", async () => {
    await withTempFolder("page-files", async (folder) => {
      const files = pageFiles(placesIn(folder), "app.js");
      for (const isBuilt of [() => Promise.resolve(false), files.isBuilt]) {
        await assert.rejects(
          requirePageBuilt(isBuilt, "build:page"),
          (error) => {
            assert.ok(error instanceof UserError, String(error));
            assert.equal(error.status, 500);
            assert.equal(
              error.message,
              "the app is not built; run npm run build:page, then start again",
            );
            return true;
          },
        );
      }
    });
  });
});
