/**
 * Tests of how the build makes the client: what it is made of
 * (`scripts/build-page/client-parts.ts`), and how that is written
 * (`scripts/build-page/write-client.ts`). Each file that a page names is
 * written under a name with a fingerprint of its content, and the pages
 * name it so. A changed file takes the place of the older one, and
 * nothing else in the folder is touched.
 *
 * Each test writes in a temp folder of its own. The app's own client is
 * gathered from the files in the repository (`tests/helpers/page-client.ts`).
 * `server-app-files.test.ts` reads it back, as the app's server does.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  LISTED,
  STAKING_LOGO_ADDRESS,
  TOKEN_LOGO_ADDRESS,
} from "../app/staking/server/app-files.ts";
import { loadClientSettings } from "../lib/config/client-settings.ts";
import { withSettings } from "../lib/config/settings-block.ts";
import { namesIn, readIfPresent } from "../lib/storage/build-file.ts";
import { fingerprintedName } from "../lib/storage/fingerprints.ts";
import { repositoryFiles } from "../lib/storage/repository-files.ts";
import {
  clientParts,
  plainSources,
} from "../scripts/build-page/client-parts.ts";
import {
  withFileNames,
  writeClient,
} from "../scripts/build-page/write-client.ts";
import { shipped } from "./helpers/config.ts";
import { withTempFolder, type TempFolder } from "./helpers/http-temp-folder.ts";
import {
  PAGE_FOLDER,
  pageBuiltText,
  settingsIn,
} from "./helpers/page-built.ts";
import { STAND_IN_SCRIPT, builtParts } from "./helpers/page-client.ts";
import {
  repositoryRoot,
  repositoryText,
} from "./helpers/scripts-repository.ts";

/** A small client's files, by their plain names. */
const FILES = {
  "app.js": "console.log('page');\n",
  "styles.css": "body { margin: 0; }\n",
};

/** A small client's pages. */
const PAGES = {
  "index.html": '<link href="/styles.css" /><script src="/app.js"></script>\n',
  "help.html": '<link href="styles.css" /><a href="index.html">Back</a>\n',
};

/**
 * Writes a text as a file holds it.
 *
 * @param text - The text.
 * @returns Its bytes.
 */
function bytesOf(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

/**
 * Names a file by its text.
 *
 * @param plain - Its plain name.
 * @param text - What it holds.
 * @returns Its name with the fingerprint.
 */
function named(plain: string, text: string): string {
  return fingerprintedName(plain, bytesOf(text));
}

/**
 * Writes a small client into a folder.
 *
 * @param folder - The folder.
 * @param files - Its files' texts, by their plain names.
 * @param pages - Its pages.
 * @returns What was written.
 */
async function written(
  folder: TempFolder,
  files: Readonly<Record<string, string>> = FILES,
  pages: Readonly<Record<string, string>> = PAGES,
): ReturnType<typeof writeClient> {
  return writeClient(folder.at(""), {
    files: new Map(
      Object.entries(files).map(([name, text]) => [name, bytesOf(text)]),
    ),
    pages: new Map(Object.entries(pages)),
  });
}

/**
 * Reads a file's text.
 *
 * @param folder - Its folder.
 * @param name - Its name.
 * @returns Its text; `null` when it is not there.
 */
async function textIn(
  folder: TempFolder,
  name: string,
): Promise<string | null> {
  const bytes = await readIfPresent(folder.at(name));
  return bytes === null ? null : new TextDecoder().decode(bytes);
}

describe("what the client is made of", () => {
  const settings = loadClientSettings(shipped);

  test("is every file that the server lists, but the tokens' logos", async () => {
    const { files, pages } = await builtParts(settings);
    const logos = [TOKEN_LOGO_ADDRESS, STAKING_LOGO_ADDRESS];
    const listed = [...LISTED].filter(([address]) => !logos.includes(address));
    assert.deepEqual(
      [...pages.keys()],
      listed.filter(([, { page }]) => page).map(([, { file }]) => file),
    );
    assert.deepEqual(
      [...files.keys()],
      listed.filter(([, { page }]) => !page).map(([, { file }]) => file),
    );
    assert.equal(files.size + pages.size, LISTED.size - logos.length);
  });

  test("has the parts that the client's HTML names in their places, and the settings it starts with", async () => {
    const { pages } = await builtParts(settings);
    const html = pages.get("index.html") ?? "";
    assert.equal(html, withSettings(pageBuiltText(), settings));
    assert.deepEqual(settingsIn(html), settings);
  });

  test("has every other page and file as it is written, and the script as it is bundled", async () => {
    const { files, pages } = await builtParts(settings);
    const repository = repositoryFiles(repositoryRoot());
    for (const [name, html] of pages) {
      if (name !== "index.html") {
        assert.equal(html, repositoryText(`${PAGE_FOLDER}/${name}`), name);
      }
    }
    for (const [name, content] of files) {
      assert.deepEqual(
        content,
        name === "app.js"
          ? bytesOf(STAND_IN_SCRIPT)
          : repository.read(`${PAGE_FOLDER}/${name}`),
        name,
      );
    }
  });

  test("is read from every file of the source but the script, and each of those is listed", () => {
    assert.deepEqual([...plainSources()].sort(), [
      "apple-touch-icon.png",
      "disclosure.html",
      "favicon.ico",
      "favicon.svg",
      "index.html",
      "styles.css",
      "user-manual.html",
    ]);
  });

  test("is not gathered when a source cannot be read, or the script cannot be bundled", async () => {
    const read = async (): Promise<Uint8Array> => bytesOf(pageBuiltText());
    const script = async (): Promise<Uint8Array> => bytesOf(STAND_IN_SCRIPT);
    const failing = async (): Promise<Uint8Array> => {
      throw new Error("no such thing");
    };
    await clientParts({ read, script, settings });
    for (const source of [
      { read: failing, script, settings },
      { read, script: failing, settings },
    ]) {
      await assert.rejects(clientParts(source), /no such thing/);
    }
  });
});

describe("a page's names for the files", () => {
  const names = new Map([
    ["styles.css", "styles-0123456789abcdef.css"],
    ["app.js", "app-fedcba9876543210.js"],
  ]);

  test("are the ones with the fingerprints, whether it writes one with a slash in front or without", () => {
    assert.equal(
      withFileNames(
        '<link href="/styles.css" /><link href="styles.css" />' +
          '<script src="/app.js"></script>',
        names,
      ),
      '<link href="/styles-0123456789abcdef.css" />' +
        '<link href="styles-0123456789abcdef.css" />' +
        '<script src="/app-fedcba9876543210.js"></script>',
    );
  });

  test("are all that is changed: every other address, and every other word, stays as it is written", () => {
    const html = [
      '<a href="/">Home</a>',
      '<a href="help.html#styles.css">Another page</a>',
      '<a href="#styles.css">Below</a>',
      '<a href="https://other.example/styles.css">Another site\'s</a>',
      '<a href="//other.example/styles.css">Another site\'s</a>',
      '<a href="../styles.css">Another folder\'s</a>',
      '<a href="my-styles.css">Another file</a>',
      "<p>/styles.css, href=/styles.css</p>",
    ].join("\n");
    assert.equal(withFileNames(html, names), html);
  });
});

describe("the written client", () => {
  test("has each file under its name with the fingerprint, and the pages, which name the files so", async () => {
    await withTempFolder("write-client", async (folder) => {
      const told = await written(folder);
      const script = named("app.js", FILES["app.js"]);
      const styles = named("styles.css", FILES["styles.css"]);
      const index = `<link href="/${styles}" /><script src="/${script}"></script>\n`;
      const help = `<link href="${styles}" /><a href="index.html">Back</a>\n`;
      assert.deepEqual(await namesIn(folder.at("")), [
        script,
        "help.html",
        "index.html",
        styles,
      ]);
      assert.equal(await textIn(folder, script), FILES["app.js"]);
      assert.equal(await textIn(folder, styles), FILES["styles.css"]);
      assert.equal(await textIn(folder, "index.html"), index);
      assert.equal(await textIn(folder, "help.html"), help);
      assert.deepEqual(told, [
        { name: script, bytes: FILES["app.js"].length, isNew: true },
        { name: styles, bytes: FILES["styles.css"].length, isNew: true },
        { name: "index.html", bytes: index.length, isNew: true },
        { name: "help.html", bytes: help.length, isNew: true },
      ]);
    });
  });

  test("tells which of it is new: a changed file, and each page that names it or was changed itself", async () => {
    await withTempFolder("write-client", async (folder) => {
      const news = async (
        ...given: [Record<string, string>?, Record<string, string>?]
      ): Promise<ReadonlyArray<string>> =>
        (await written(folder, ...given))
          .filter(({ isNew }) => isNew)
          .map(({ name }) => name);
      assert.equal((await news()).length, 4);
      assert.deepEqual(await news(), []);
      const script = "console.log('again');\n";
      const files = { ...FILES, "app.js": script };
      assert.deepEqual(await news(files), [
        named("app.js", script),
        "index.html",
      ]);
      const pages = { ...PAGES, "help.html": "<p>Another help</p>\n" };
      assert.deepEqual(await news(files, pages), ["help.html"]);
    });
  });

  test("has a changed file under another name, and what an earlier build wrote of it is gone", async () => {
    await withTempFolder("write-client", async (folder) => {
      const others = [
        "launcher.js",
        "notes.txt",
        "token-logo.png",
        "staking-token-logo.png",
      ];
      for (const name of others) {
        await folder.write(name, "not the client's");
      }
      await written(folder);
      const changed = "body { margin: 1px; }\n";
      await written(folder, { ...FILES, "styles.css": changed });
      const styles = named("styles.css", changed);
      assert.deepEqual(
        await namesIn(folder.at("")),
        [
          ...others,
          named("app.js", FILES["app.js"]),
          "help.html",
          "index.html",
          styles,
        ].sort(),
      );
      assert.equal(await textIn(folder, styles), changed);
      const index = (await textIn(folder, "index.html")) ?? "";
      assert.ok(index.includes(`href="/${styles}"`), index);
    });
  });

  test("has the same names after another build of the same sources", async () => {
    await withTempFolder("write-client", async (folder) => {
      await written(folder);
      const names = await namesIn(folder.at(""));
      await written(folder);
      assert.deepEqual(await namesIn(folder.at("")), names);
    });
  });

  test("has every file that a page of it names also after a build that failed on the way", async () => {
    await withTempFolder("write-client", async (folder) => {
      await written(folder);
      const before = await textIn(folder, "help.html");
      /*- A folder in the place of a page fails that page's write. */
      await folder.write("last.html/inner.txt", "in the way");
      const files = { ...FILES, "styles.css": "body { margin: 1px; }\n" };
      await assert.rejects(
        written(folder, files, {
          "index.html": PAGES["index.html"],
          "last.html": "<p>never written</p>",
          "help.html": PAGES["help.html"],
        }),
      );
      assert.equal(await textIn(folder, "help.html"), before);
      const names = await namesIn(folder.at(""));
      for (const page of ["index.html", "help.html"]) {
        const html = (await textIn(folder, page)) ?? "";
        const inPage = [...html.matchAll(/"\/?([a-z]+-[0-9a-f]{16}\.\w+)"/g)];
        assert.ok(inPage.length > 0, page);
        for (const [, name = ""] of inPage) {
          assert.ok(names.includes(name), `${page} names ${name}`);
        }
      }
    });
  });
});
