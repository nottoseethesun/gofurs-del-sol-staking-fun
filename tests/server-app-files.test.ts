/**
 * Tests of the map of the app's page files
 * (`app/staking/server/app-files.ts`): each file's plain address, the
 * file and the type it is served with, which of them are pages, what the
 * pages name, and the readers of the files themselves.
 *
 * The files written by hand are read from the app's own `ui/` folder,
 * and nothing is written there. The built files, in the app's `dist/`,
 * may or may not be on this machine, so a test of them holds either
 * way. `server-pages.test.ts` serves the same map from a folder of its
 * own.
 *
 * The client's HTML is served with the settings of this run of the app
 * in it, whatever the build put there.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  LISTED,
  STAKING_LOGO_ADDRESS,
  TOKEN_LOGO_ADDRESS,
  appFiles,
  readSavedLogo,
} from "../app/staking/server/app-files.ts";
import { loadClientSettings } from "../lib/config/client-settings.ts";
import { isMissing } from "../lib/storage/build-file.ts";
import { overriding, shipped } from "./helpers/config.ts";
import { settingsIn } from "./helpers/page-built.ts";
import { readMarkup } from "./helpers/page-markup.ts";

/** Each file's plain address, with its file and its type. */
const EXPECTED: ReadonlyArray<readonly [string, string, string]> = [
  ["/", "index.html", "text/html; charset=utf-8"],
  ["/app.js", "app.js", "text/javascript; charset=utf-8"],
  ["/apple-touch-icon.png", "apple-touch-icon.png", "image/png"],
  ["/disclosure.html", "disclosure.html", "text/html; charset=utf-8"],
  ["/favicon.ico", "favicon.ico", "image/x-icon"],
  ["/favicon.svg", "favicon.svg", "image/svg+xml"],
  ["/staking-token-logo.png", "staking-token-logo.png", "image/png"],
  ["/styles.css", "styles.css", "text/css; charset=utf-8"],
  ["/token-logo.png", "token-logo.png", "image/png"],
  ["/user-manual.html", "user-manual.html", "text/html; charset=utf-8"],
];

/** A stand-in for the server's own origin. */
const ORIGIN = "http://app.invalid";

/**
 * Reads a file's text.
 *
 * @param bytes - The file's bytes.
 * @returns Its text.
 */
function textOf(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}

/**
 * Lists what a page names on the server it comes from: its files, and
 * the pages it links to.
 *
 * @param html - The page.
 * @param at - The page's own address.
 * @returns Each path, once.
 */
function pathsIn(html: string, at: string): ReadonlySet<string> {
  const paths = new Set<string>();
  for (const { attributes } of readMarkup(html).elements) {
    for (const name of ["href", "src"]) {
      const url = URL.parse(attributes.get(name) ?? "#", `${ORIGIN}${at}`);
      if (url?.origin === ORIGIN) {
        paths.add(url.pathname);
      }
    }
  }
  return paths;
}

describe("the files' plain addresses", () => {
  test("are these ten and no other, each with its own file and type", () => {
    const listed = [...LISTED.entries()]
      .map(([address, { file, type }]) => [address, file, type] as const)
      .sort(([one], [other]) => (one < other ? -1 : 1));
    assert.deepEqual(listed, EXPECTED);
  });

  test("every HTML document is a page, so each carries the Content Security Policy", () => {
    const pages: Array<string> = [];
    for (const [address, { type, page }] of LISTED) {
      const isHtml = type.startsWith("text/html");
      assert.equal(page === true, isHtml, address);
      if (isHtml) {
        pages.push(address);
      }
    }
    assert.deepEqual(pages.sort(), [
      "/",
      "/disclosure.html",
      "/user-manual.html",
    ]);
  });

  test("each logo's address is listed, and serves a PNG of its own", () => {
    assert.deepEqual(LISTED.get(TOKEN_LOGO_ADDRESS), {
      file: "token-logo.png",
      type: "image/png",
    });
    assert.deepEqual(LISTED.get(STAKING_LOGO_ADDRESS), {
      file: "staking-token-logo.png",
      type: "image/png",
    });
  });
});

describe("the page's files", () => {
  test("a browser may keep each of them for good but the pages, and asks for the icon alone by its plain address too", async () => {
    const files = await appFiles(loadClientSettings(shipped));
    for (const [address, { page, unnamed }] of LISTED) {
      const at = files.addressOf(address);
      if (page === true) {
        assert.equal(at, address);
        assert.equal(files.served.get(at)?.kept, undefined, address);
      } else if (at !== address) {
        assert.equal(files.served.get(at)?.kept, true, address);
        assert.equal(files.served.has(address), unnamed === true, address);
      }
      assert.equal(unnamed === true, address === "/favicon.ico", address);
    }
    assert.notEqual(files.addressOf("/styles.css"), "/styles.css");
  });

  test("each page names only what the app serves, and each file by the address with its fingerprint", async () => {
    const files = await appFiles(loadClientSettings(shipped));
    for (const [address, { file, page }] of LISTED) {
      if (
        page !== true ||
        (file === "index.html" && !(await files.isBuilt()))
      ) {
        continue;
      }
      const paths = pathsIn(textOf(await files.read(file)), address);
      for (const path of paths) {
        const served = files.served.get(path);
        assert.ok(served, `${file} names ${path}, which is not served`);
        assert.equal(
          served.kept === true,
          served.page !== true,
          `${file}: ${path}`,
        );
      }
      for (const plain of [
        "/styles.css",
        "/favicon.ico",
        "/favicon.svg",
        "/apple-touch-icon.png",
      ]) {
        assert.ok(paths.has(files.addressOf(plain)), `${file}: ${plain}`);
      }
    }
  });

  test("the stylesheet names no file, since only a page is given the addresses with the fingerprints", async () => {
    const files = await appFiles(loadClientSettings(shipped));
    const styles = textOf(await files.read("styles.css"));
    assert.doesNotMatch(styles, /@import|url\(/);
  });

  test("the User Manual and the Disclosure are read as whole pages of their own", async () => {
    const files = await appFiles(loadClientSettings(shipped));
    for (const name of ["user-manual.html", "disclosure.html"] as const) {
      const text = textOf(await files.read(name));
      assert.match(text, /^<!doctype html>/i, name);
      assert.match(text, /<\/html>\s*$/, name);
    }
  });

  test("the stylesheet and the icon's files are read from the app's own folder", async () => {
    const files = await appFiles(loadClientSettings(shipped));
    for (const name of [
      "styles.css",
      "favicon.ico",
      "apple-touch-icon.png",
    ] as const) {
      assert.ok((await files.read(name)).length > 0, name);
    }
    assert.match(textOf(await files.read("favicon.svg")), /^<svg[\s>]/);
  });

  test("the page counts as built exactly when its script can be read", async () => {
    const files = await appFiles(loadClientSettings(shipped));
    if (await files.isBuilt()) {
      assert.ok((await files.read("app.js")).length > 0);
    } else {
      await assert.rejects(files.read("app.js"), (error) => isMissing(error));
    }
  });

  test("the client's HTML holds the settings this run of the app loaded, with nothing else in it changed", async () => {
    const custom = overriding("page.json", { refreshSeconds: 45 });
    const files = await appFiles(loadClientSettings(custom));
    if (!(await files.isBuilt())) {
      return;
    }
    const html = textOf(await files.read("index.html"));
    assert.deepEqual(settingsIn(html), loadClientSettings(custom));
    assert.equal(loadClientSettings(custom).refreshMs, 45_000);
    const other = await appFiles(loadClientSettings(shipped));
    const usual = textOf(await other.read("index.html"));
    assert.deepEqual(settingsIn(usual), loadClientSettings(shipped));
    assert.equal(
      html.replace(/"refreshMs":\d+/, ""),
      usual.replace(/"refreshMs":\d+/, ""),
    );
  });

  test("a saved logo reads as the file's bytes, or as none when the build saved none", async () => {
    const files = await appFiles(loadClientSettings(shipped));
    for (const file of ["token-logo.png", "staking-token-logo.png"] as const) {
      const saved = await readSavedLogo(file);
      if (saved === null) {
        await assert.rejects(files.read(file), (error) => isMissing(error));
      } else {
        assert.deepEqual(await files.read(file), saved);
      }
    }
  });
});
