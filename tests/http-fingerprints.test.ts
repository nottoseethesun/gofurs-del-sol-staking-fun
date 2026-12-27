/**
 * Tests of the addresses that a page's files are served at
 * (`lib/http/fingerprints.ts`): each file's name has a fingerprint of
 * its content, the pages name the files by it, and a page itself keeps
 * the address that people open.
 *
 * The files are in a temp folder of each test's own, and are read by the
 * app's own `lib/http/page-files.ts`. `server-pages.test.ts` serves the
 * app's own list this way, through a real server.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  fingerprinted,
  type FingerprintedFiles,
} from "../lib/http/fingerprints.ts";
import { pageFiles } from "../lib/http/page-files.ts";
import type { PageFile } from "../lib/http/page-handler.ts";
import { isMissing } from "../lib/storage/build-file.ts";
import { withTempFolder, type TempFolder } from "./helpers/http-temp-folder.ts";

/** The names a small app reads its files by. */
type Name =
  | "index.html"
  | "help.html"
  | "app.js"
  | "styles.css"
  | "icon.ico"
  | "logo.png";

/** The small app's files, by their plain addresses. */
const LISTED: ReadonlyMap<string, PageFile<Name>> = new Map<
  string,
  PageFile<Name>
>([
  ["/", { file: "index.html", type: "text/html", page: true }],
  ["/about/help.html", { file: "help.html", type: "text/html", page: true }],
  ["/app.js", { file: "app.js", type: "text/javascript" }],
  ["/styles.css", { file: "styles.css", type: "text/css" }],
  ["/icon.ico", { file: "icon.ico", type: "image/x-icon", unnamed: true }],
  ["/logo.png", { file: "logo.png", type: "image/png" }],
]);

/** What the files hold. The logo is one that a build may leave out. */
const CONTENTS: Readonly<Record<Exclude<Name, "logo.png">, string>> = {
  "index.html": '<script src="/app.js"></script><img src="/logo.png" />',
  "help.html": '<link rel="stylesheet" href="../styles.css" />',
  "app.js": "console.log('page');",
  "styles.css": "body { margin: 0; }",
  "icon.ico": "an icon",
};

/**
 * Leaves a page as it is.
 *
 * @param _name - The page's name.
 * @param html - Its HTML.
 * @returns The same HTML.
 */
function asItIs(_name: Name, html: string): string {
  return html;
}

/**
 * Writes the small app's files into a folder, and opens them.
 *
 * @param folder - The folder.
 * @param changed - What differs from {@link CONTENTS}, by the file's name.
 * @param finish - What a page needs besides.
 * @returns The files, as they are served.
 */
async function opened(
  folder: TempFolder,
  changed: Partial<Record<Name, string>> = {},
  finish: (name: Name, html: string) => string = asItIs,
): Promise<FingerprintedFiles<Name>> {
  for (const [name, text] of Object.entries({ ...CONTENTS, ...changed })) {
    await folder.write(name, text);
  }
  const places: Record<Name, URL> = {
    "index.html": folder.at("index.html"),
    "help.html": folder.at("help.html"),
    "app.js": folder.at("app.js"),
    "styles.css": folder.at("styles.css"),
    "icon.ico": folder.at("icon.ico"),
    "logo.png": folder.at("logo.png"),
  };
  return fingerprinted(pageFiles(places, "app.js"), LISTED, finish);
}

/**
 * Reads a file's text.
 *
 * @param files - The files.
 * @param name - Which one.
 * @returns Its text, as it is served.
 */
async function textOf(
  files: FingerprintedFiles<Name>,
  name: Name,
): Promise<string> {
  return new TextDecoder().decode(await files.read(name));
}

describe("the address a file is served at", () => {
  test("has a fingerprint of the content in the file's name, and a browser may keep what is there", async () => {
    await withTempFolder("fingerprints", async (folder) => {
      const files = await opened(folder, { "logo.png": "a logo" });
      for (const [address, shape] of [
        ["/app.js", /^\/app-[0-9a-f]{16}\.js$/],
        ["/styles.css", /^\/styles-[0-9a-f]{16}\.css$/],
        ["/icon.ico", /^\/icon-[0-9a-f]{16}\.ico$/],
        ["/logo.png", /^\/logo-[0-9a-f]{16}\.png$/],
      ] as const) {
        const at = files.addressOf(address);
        assert.match(at, shape);
        assert.deepEqual(files.served.get(at), {
          ...LISTED.get(address),
          kept: true,
        });
      }
    });
  });

  test("is another once the content is another, and the same for as long as it is not", async () => {
    const addressesWith = async (
      changed: Partial<Record<Name, string>>,
    ): Promise<ReadonlyArray<string>> =>
      withTempFolder("fingerprints", async (folder) => {
        const files = await opened(folder, changed);
        return ["/app.js", "/styles.css"].map(files.addressOf);
      });
    const [script, styles] = await addressesWith({});
    assert.deepEqual(await addressesWith({}), [script, styles]);
    const [script2, styles2] = await addressesWith({
      "styles.css": "body { margin: 1px; }",
    });
    assert.equal(script2, script);
    assert.notEqual(styles2, styles);
  });

  test("is the only one of a file, but for a file that a browser asks for by itself", async () => {
    await withTempFolder("fingerprints", async (folder) => {
      const files = await opened(folder);
      assert.equal(files.served.get("/app.js"), undefined);
      assert.equal(files.served.get("/styles.css"), undefined);
      const plain = files.served.get("/icon.ico");
      assert.equal(plain?.file, "icon.ico");
      assert.equal(plain?.kept, undefined);
    });
  });

  test("is the plain one for a page, which no browser may keep", async () => {
    await withTempFolder("fingerprints", async (folder) => {
      const files = await opened(folder);
      for (const address of ["/", "/about/help.html"]) {
        assert.equal(files.addressOf(address), address);
        assert.deepEqual(files.served.get(address), LISTED.get(address));
      }
    });
  });

  test("is the plain one for a file that is missing or cannot be read, and asking for it says why", async () => {
    await withTempFolder("fingerprints", async (folder) => {
      const files = await opened(folder);
      assert.equal(files.addressOf("/logo.png"), "/logo.png");
      assert.deepEqual(files.served.get("/logo.png"), LISTED.get("/logo.png"));
      await assert.rejects(files.read("logo.png"), (error) => isMissing(error));
      assert.match(await textOf(files, "index.html"), /src="\/logo\.png"/);
    });
    await withTempFolder("fingerprints", async (folder) => {
      await folder.write("logo.png/inner.txt", "a folder in its place");
      const files = await opened(folder);
      assert.equal(files.addressOf("/logo.png"), "/logo.png");
      await assert.rejects(files.read("logo.png"), { code: "EISDIR" });
    });
  });
});

describe("a page", () => {
  test("names each file by the address it is served at, whether it is written whole or from the page's own place", async () => {
    await withTempFolder("fingerprints", async (folder) => {
      const files = await opened(folder, {
        "help.html":
          '<link href="/styles.css" /><link href="../styles.css" />' +
          '<script src="../app.js"></script>',
      });
      const [styles, script] = ["/styles.css", "/app.js"].map(files.addressOf);
      assert.equal(
        await textOf(files, "help.html"),
        `<link href="${styles}" /><link href="${styles}" />` +
          `<script src="${script}"></script>`,
      );
    });
  });

  test("keeps every other address, and every other word, as it is written", async () => {
    const html = [
      '<a href="/">Home</a>',
      '<a href="help.html">This page</a>',
      '<a href="#styles.css">Below</a>',
      '<a href="https://other.example/styles.css">Another site\'s</a>',
      '<a href="//other.example/styles.css">Another site\'s</a>',
      '<a href="http://">No address at all</a>',
      '<a href="styles.css">In a folder where there is none</a>',
      "<p>/styles.css, href=/styles.css</p>",
    ].join("\n");
    await withTempFolder("fingerprints", async (folder) => {
      const files = await opened(folder, { "help.html": html });
      assert.equal(await textOf(files, "help.html"), html);
    });
  });

  test("is finished once, with its files' addresses in it, and nothing but a page is", async () => {
    const finished: Array<Name> = [];
    await withTempFolder("fingerprints", async (folder) => {
      const files = await opened(folder, {}, (name, html) => {
        finished.push(name);
        return `${html}<!-- ${name}: ${html.includes("-")} -->`;
      });
      for (let time = 0; time < 2; time += 1) {
        assert.match(
          await textOf(files, "index.html"),
          /<!-- index\.html: true -->$/,
        );
        assert.match(
          await textOf(files, "help.html"),
          /<!-- help\.html: true -->$/,
        );
        assert.equal(await textOf(files, "app.js"), CONTENTS["app.js"]);
      }
    });
    assert.deepEqual(finished.sort(), ["help.html", "index.html"]);
  });

  test("that cannot be finished fails when it is asked for, and the rest is served", async () => {
    await withTempFolder("fingerprints", async (folder) => {
      const files = await opened(folder, {}, (name, html) => {
        if (name === "help.html") {
          throw new Error("no place for the settings");
        }
        return html;
      });
      await assert.rejects(
        files.read("help.html"),
        /no place for the settings/,
      );
      assert.match(await textOf(files, "index.html"), /^<script src="\/app-/);
      assert.equal(await files.isBuilt(), true);
    });
  });
});
