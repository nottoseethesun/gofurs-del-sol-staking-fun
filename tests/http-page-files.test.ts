/**
 * Tests of an app's page files (`lib/http/page-files.ts`), as the app
 * finds them in the folder that its build wrote. A file is served at its
 * name in the folder, which has a fingerprint of its content, and a page
 * at the address that people open. A file that is fetched from elsewhere
 * has its plain name there, and the fingerprint in its address alone. Only
 * what the app lists is served, and only a file whose name fits its
 * content. Each is given as it was when the app started, until the app
 * reads them all again, which it does only when it is told of a new build.
 * The page counts as built when every page is there, and every file that
 * one of them names. An app whose page is not built refuses to start, in
 * words that name the script to run.
 *
 * The files are in a temp folder of each test's own, where the build's
 * own `write-client.ts` writes them. `server-app-files.test.ts` holds the
 * app's own list and pages to the same.
 *
 * @module
 */
import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { describe, test } from "node:test";
import {
  pageFiles,
  requirePageBuilt,
  type PageFiles,
} from "../lib/http/page-files.ts";
import type { PageFile } from "../lib/http/page-handler.ts";
import { fingerprintedName } from "../lib/storage/fingerprints.ts";
import { UserError } from "../lib/user-error.ts";
import { writeClient } from "../scripts/build-page/write-client.ts";
import { withTempFolder, type TempFolder } from "./helpers/http-temp-folder.ts";

/** A small app's files, by their plain addresses. */
const LISTED: ReadonlyMap<string, PageFile> = new Map<string, PageFile>([
  ["/", { file: "index.html", type: "text/html", page: true }],
  ["/help.html", { file: "help.html", type: "text/html", page: true }],
  ["/app.js", { file: "app.js", type: "text/javascript" }],
  ["/styles.css", { file: "styles.css", type: "text/css" }],
  ["/icon.ico", { file: "icon.ico", type: "image/x-icon", unnamed: true }],
  ["/logo.png", { file: "logo.png", type: "image/png", fetched: true }],
]);

/** What its files hold. No build makes the logo, and no page names it. */
const FILES: Readonly<Record<string, string>> = {
  "app.js": "console.log('page');\n",
  "styles.css": "body { margin: 0; }\n",
  "icon.ico": "an icon",
};

/** Its pages, as they are written. */
const PAGES: Readonly<Record<string, string>> = {
  "index.html":
    '<link href="/styles.css" /><link href="/icon.ico" />' +
    '<script src="/app.js"></script>',
  "help.html":
    '<link href="styles.css" /><a href="/">Back</a>' +
    '<a href="https://other.example/app.js">Another site</a>',
};

/**
 * Names a file by its text.
 *
 * @param plain - Its plain name.
 * @param text - What it holds; what the small app's file does when
 *   omitted.
 * @returns Its name with the fingerprint.
 */
function named(plain: string, text = FILES[plain] ?? ""): string {
  return fingerprintedName(plain, new TextEncoder().encode(text));
}

/**
 * Builds the small app into a folder.
 *
 * @param folder - The folder.
 * @param files - Its files' texts, by their plain names.
 */
async function build(folder: TempFolder, files = FILES): Promise<void> {
  await writeClient(folder.at(""), {
    files: new Map(
      Object.entries(files).map(([name, text]) => [
        name,
        new TextEncoder().encode(text),
      ]),
    ),
    pages: new Map(Object.entries(PAGES)),
  });
}

/**
 * Opens what is in a folder, as the app does when it starts.
 *
 * @param folder - The folder.
 * @param finish - What a page needs besides; nothing when omitted.
 * @returns The files.
 */
async function opened(
  folder: TempFolder,
  finish = (_page: string, html: string): string => html,
): Promise<PageFiles> {
  return pageFiles(folder.at(""), LISTED, finish);
}

/**
 * Reads what is served at an address.
 *
 * @param files - The files.
 * @param address - The address.
 * @returns Its text.
 */
async function textAt(files: PageFiles, address: string): Promise<string> {
  const served = files.served.get(address);
  assert.ok(served !== undefined, `${address} is served`);
  return new TextDecoder().decode(await files.read(served.file));
}

describe("where a page's files are served", () => {
  test("each file at its name in the folder, and a browser may keep it", async () => {
    await withTempFolder("page-files", async (folder) => {
      await build(folder);
      const files = await opened(folder);
      for (const plain of ["app.js", "styles.css", "icon.ico"]) {
        const address = `/${named(plain)}`;
        assert.equal(files.addressOf(`/${plain}`), address);
        assert.deepEqual(files.served.get(address), {
          ...LISTED.get(`/${plain}`),
          file: named(plain),
          kept: true,
        });
        assert.equal(await textAt(files, address), FILES[plain]);
      }
    });
  });

  test("no file at its plain address, but for one that a browser asks for by itself, which it does not keep", async () => {
    await withTempFolder("page-files", async (folder) => {
      await build(folder);
      const files = await opened(folder);
      assert.equal(files.served.has("/app.js"), false);
      assert.equal(files.served.has("/styles.css"), false);
      assert.equal(files.served.get("/icon.ico")?.kept, undefined);
      assert.equal(await textAt(files, "/icon.ico"), FILES["icon.ico"]);
    });
  });

  test("a page at the address that people open, and no browser keeps it", async () => {
    await withTempFolder("page-files", async (folder) => {
      await build(folder);
      const files = await opened(folder);
      for (const address of ["/", "/help.html"]) {
        assert.equal(files.addressOf(address), address);
        assert.deepEqual(files.served.get(address), LISTED.get(address));
        assert.match(await textAt(files, address), /href="\/?styles-[0-9a-f]/);
      }
    });
  });

  test("a file that the folder does not have, nowhere", async () => {
    await withTempFolder("page-files", async (folder) => {
      await build(folder);
      await rm(folder.at(named("app.js")));
      const files = await opened(folder);
      for (const plain of ["/app.js", "/logo.png"]) {
        assert.equal(files.addressOf(plain), plain);
        assert.equal(files.served.has(plain), false, plain);
      }
    });
  });

  test("a file fetched from elsewhere by its plain name in the folder, with the fingerprint in its address alone", async () => {
    await withTempFolder("page-files", async (folder) => {
      const logo = Uint8Array.of(137, 80, 78, 71, 0, 255);
      await build(folder);
      await folder.write("logo.png", logo);
      const files = await opened(folder);
      const address = `/${fingerprintedName("logo.png", logo)}`;
      assert.equal(files.addressOf("/logo.png"), address);
      assert.deepEqual(files.served.get(address), {
        ...LISTED.get("/logo.png"),
        kept: true,
      });
      assert.equal(files.served.has("/logo.png"), false);
      assert.deepEqual(await files.read("logo.png"), logo);
    });
  });

  test("a file whose name does not fit what it holds, nowhere: a browser would keep the wrong content for a year", async () => {
    await withTempFolder("page-files", async (folder) => {
      await build(folder);
      const name = named("styles.css");
      await folder.write(name, "body { margin: 9px; } /* by hand */\n");
      const files = await opened(folder);
      assert.equal(files.served.has(`/${name}`), false);
      assert.equal(files.addressOf("/styles.css"), "/styles.css");
      assert.equal(await files.isBuilt(), false);
    });
  });

  test("each of two copies of a file under its own name, as a build that was cut short leaves them", async () => {
    await withTempFolder("page-files", async (folder) => {
      const older = "body { margin: 1px; }\n";
      await build(folder);
      await folder.write(named("styles.css", older), older);
      const files = await opened(folder);
      assert.equal(
        await textAt(files, `/${named("styles.css", older)}`),
        older,
      );
      assert.equal(
        await textAt(files, `/${named("styles.css")}`),
        FILES["styles.css"],
      );
      assert.equal(await files.isBuilt(), true);
    });
  });

  test("nothing that is in the folder and not on the app's list, and reading it is refused", async () => {
    await withTempFolder("page-files", async (folder) => {
      await build(folder);
      const others = ["launcher.js", "styles.css", named("secret.txt", "no")];
      for (const name of others) {
        await folder.write(name, "no");
      }
      const files = await opened(folder);
      for (const name of others) {
        assert.equal(files.served.has(`/${name}`), false, name);
        await assert.rejects(files.read(name), {
          message: `the app has no page file named ${name}`,
        });
      }
    });
  });
});

describe("what a page's file holds", () => {
  test("is what it held when the app started, whatever a build or an update does to the folder", async () => {
    await withTempFolder("page-files", async (folder) => {
      await build(folder);
      const files = await opened(folder);
      const page = await textAt(files, "/");
      await build(folder, { ...FILES, "styles.css": "body { margin: 1px; }" });
      await rm(folder.at(named("app.js")));
      await folder.write("index.html", "another page");
      assert.equal(await textAt(files, "/"), page);
      assert.equal(
        await textAt(files, files.addressOf("/styles.css")),
        FILES["styles.css"],
      );
      assert.equal(
        await textAt(files, files.addressOf("/app.js")),
        FILES["app.js"],
      );
      assert.equal(await files.isBuilt(), true);
    });
  });

  test("is finished once for a page, and as it is for every other file", async () => {
    const finished: Array<string> = [];
    await withTempFolder("page-files", async (folder) => {
      await build(folder);
      const files = await opened(folder, (page, html) => {
        finished.push(page);
        return `${html}<!-- ${page} -->`;
      });
      for (let time = 0; time < 2; time += 1) {
        assert.match(await textAt(files, "/"), /<!-- index\.html -->$/);
        assert.match(await textAt(files, "/help.html"), /<!-- help\.html -->$/);
        assert.equal(
          await textAt(files, files.addressOf("/app.js")),
          FILES["app.js"],
        );
      }
    });
    assert.deepEqual(finished.sort(), ["help.html", "index.html"]);
  });

  test("is told as what failed, where a file is there and cannot be read", async () => {
    await withTempFolder("page-files", async (folder) => {
      await build(folder);
      await folder.write("logo.png/inner.txt", "a folder in its place");
      const files = await opened(folder);
      assert.equal(files.addressOf("/logo.png"), "/logo.png");
      assert.equal(files.served.get("/logo.png")?.kept, false);
      await assert.rejects(files.read("logo.png"), { code: "EISDIR" });
      assert.equal(await files.isBuilt(), true, "no page names the logo");
    });
  });
});

describe("the page's files, read again", () => {
  /** Another stylesheet for the small app. */
  const LATER = "body { margin: 1px; }\n";

  test("are those of the new build, each at its new address, and an earlier one is served no more", async () => {
    await withTempFolder("page-files", async (folder) => {
      await build(folder);
      const files = await opened(folder, (_page, html) => `${html}<!-- -->`);
      const { served } = files;
      const [before, script] = ["/styles.css", "/app.js"].map(files.addressOf);
      await build(folder, { ...FILES, "styles.css": LATER });
      assert.equal(await files.readAgain(), true);
      assert.equal(files.served, served, "the server holds the same map");
      const address = `/${named("styles.css", LATER)}`;
      assert.equal(files.addressOf("/styles.css"), address);
      assert.equal(await textAt(files, address), LATER);
      assert.equal(served.has(before ?? ""), false);
      assert.equal(files.addressOf("/app.js"), script);
      assert.equal(await textAt(files, script ?? ""), FILES["app.js"]);
      for (const page of ["/", "/help.html"]) {
        const html = await textAt(files, page);
        assert.ok(html.includes(address.slice(1)), html);
        assert.match(html, /<!-- -->$/, "the page is finished again too");
      }
    });
  });

  test("are the app's own alone: a fetched one stays at the address that it had when the app started", async () => {
    await withTempFolder("page-files", async (folder) => {
      const [logo, later] = [Uint8Array.of(1, 2, 3), Uint8Array.of(4, 5, 6)];
      await build(folder);
      await folder.write("logo.png", logo);
      const files = await opened(folder);
      const address = files.addressOf("/logo.png");
      const entry = files.served.get(address);
      assert.equal(address, `/${fingerprintedName("logo.png", logo)}`);
      for (const change of [
        () => folder.write("logo.png", later),
        () => rm(folder.at("logo.png")),
      ]) {
        await change();
        await build(folder, { ...FILES, "styles.css": LATER });
        assert.equal(await files.readAgain(), true);
        assert.equal(files.addressOf("/logo.png"), address);
        assert.deepEqual(files.served.get(address), entry);
        assert.deepEqual(await files.read("logo.png"), logo);
      }
      assert.equal(await textAt(files, files.addressOf("/styles.css")), LATER);
    });
  });

  test("stay as they were where the new build is not whole, or cannot be read", async () => {
    await withTempFolder("page-files", async (folder) => {
      await build(folder);
      const files = await opened(folder);
      const [page, address] = [
        await textAt(files, "/"),
        files.addressOf("/styles.css"),
      ];
      const stay = async (): Promise<void> => {
        assert.equal(await textAt(files, "/"), page);
        assert.equal(files.addressOf("/styles.css"), address);
        assert.equal(await textAt(files, address), FILES["styles.css"]);
      };
      await build(folder, { ...FILES, "styles.css": LATER });
      const later = named("styles.css", LATER);
      await rm(folder.at(later));
      assert.equal(await files.readAgain(), false);
      await stay();
      await folder.write(`${later}/inner.txt`, "a folder in its place");
      await assert.rejects(files.readAgain(), { code: "EISDIR" });
      await stay();
      await rm(folder.at(later), { recursive: true });
      await build(folder, { ...FILES, "styles.css": LATER });
      assert.equal(await files.readAgain(), true, "a later build is taken");
      assert.equal(await textAt(files, `/${later}`), LATER);
    });
  });

  test("are read one time after the other, so that the newest build is the one that stands", async () => {
    await withTempFolder("page-files", async (folder) => {
      await build(folder);
      const files = await opened(folder);
      const asked: Array<Promise<boolean>> = [];
      for (const margin of [1, 2, 3]) {
        const text = `body { margin: ${margin}px; }\n`;
        await build(folder, { ...FILES, "styles.css": text });
        asked.push(files.readAgain());
      }
      assert.equal((await Promise.all(asked)).at(-1), true);
      assert.equal(
        await textAt(files, files.addressOf("/styles.css")),
        "body { margin: 3px; }\n",
      );
    });
  });
});

describe("whether the page is built", () => {
  test("it is once every page is there, and every file that a page names", async () => {
    await withTempFolder("page-files", async (folder) => {
      await build(folder);
      assert.equal(await (await opened(folder)).isBuilt(), true);
    });
  });

  test("it is not without the folder, without a page, or without a file that a page names", async () => {
    await withTempFolder("page-files", async (folder) => {
      const nowhere = await pageFiles(
        folder.at("no-such-folder/"),
        LISTED,
        (_page, html) => html,
      );
      assert.equal(await nowhere.isBuilt(), false);
      for (const missing of [
        "index.html",
        "help.html",
        named("app.js"),
        named("styles.css"),
        named("icon.ico"),
      ]) {
        await build(folder);
        await rm(folder.at(missing));
        assert.equal(await (await opened(folder)).isBuilt(), false, missing);
      }
    });
  });

  test("it is where a build that ran while the files were read has ended since: they are read once more", async () => {
    await withTempFolder("page-files", async (folder) => {
      await build(folder);
      await rm(folder.at(named("app.js")));
      const files = await opened(folder);
      await build(folder);
      assert.equal(files.served.has(`/${named("app.js")}`), false);
      assert.equal(await files.isBuilt(), true);
      assert.equal(await textAt(files, `/${named("app.js")}`), FILES["app.js"]);
    });
  });

  test("it is not when a page names a file by its plain name, as the source does", async () => {
    await withTempFolder("page-files", async (folder) => {
      await build(folder);
      for (const [name, html] of Object.entries(PAGES)) {
        await folder.write(name, html);
      }
      await folder.write("styles.css", FILES["styles.css"] ?? "");
      await folder.write("app.js", FILES["app.js"] ?? "");
      assert.equal(await (await opened(folder)).isBuilt(), false);
    });
  });

  test("a file that is there and cannot be read, or a page that cannot be finished, is told as that, and not as a page that is not built", async () => {
    await withTempFolder("page-files", async (folder) => {
      await build(folder);
      const unfinished = await opened(folder, () => {
        throw new Error("no place for the settings");
      });
      await assert.rejects(unfinished.isBuilt(), /no place for the settings/);
      const script = named("app.js");
      await rm(folder.at(script));
      await folder.write(`${script}/inner.txt`, "a folder in its place");
      const files = await opened(folder);
      await assert.rejects(files.isBuilt(), { code: "EISDIR" });
    });
  });
});

describe("requirePageBuilt", () => {
  test("lets an app whose page is built start", async () => {
    await requirePageBuilt(() => Promise.resolve(true), "build");
    await withTempFolder("page-files", async (folder) => {
      await build(folder);
      await requirePageBuilt((await opened(folder)).isBuilt, "build");
    });
  });

  test("refuses an app whose page is not built, and names the script that builds it", async () => {
    await withTempFolder("page-files", async (folder) => {
      const files = await opened(folder);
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
