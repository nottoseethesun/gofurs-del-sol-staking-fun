/**
 * Tests of the map of the app's page files
 * (`app/staking/server/app-files.ts`): the addresses the browser may
 * ask for, the file and the type each is served with, which of them
 * are pages, and the readers of the files themselves.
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
  SERVED,
  TOKEN_LOGO_ADDRESS,
  appFiles,
  readSavedLogo,
} from "../app/staking/server/app-files.ts";
import { loadClientSettings } from "../lib/config/client-settings.ts";
import { isMissing } from "../lib/storage/build-file.ts";
import { isLogoAddress } from "../lib/token-logo/saved-logo.ts";
import { overriding, shipped } from "./helpers/config.ts";
import { settingsIn } from "./helpers/page-built.ts";

/** Each address the app serves, with its file and its type. */
const EXPECTED: ReadonlyArray<readonly [string, string, string]> = [
  ["/", "index.html", "text/html; charset=utf-8"],
  ["/app.js", "app.js", "text/javascript; charset=utf-8"],
  ["/apple-touch-icon.png", "apple-touch-icon.png", "image/png"],
  ["/disclosure.html", "disclosure.html", "text/html; charset=utf-8"],
  ["/favicon.ico", "favicon.ico", "image/x-icon"],
  ["/favicon.svg", "favicon.svg", "image/svg+xml"],
  ["/styles.css", "styles.css", "text/css; charset=utf-8"],
  ["/token-logo.png", "token-logo.png", "image/png"],
  ["/user-manual.html", "user-manual.html", "text/html; charset=utf-8"],
];

/**
 * Reads a file's text.
 *
 * @param bytes - The file's bytes.
 * @returns Its text.
 */
function textOf(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}

describe("the addresses the app serves", () => {
  test("are these nine and no other, each with its own file and type", () => {
    const served = [...SERVED.entries()]
      .map(([address, { file, type }]) => [address, file, type] as const)
      .sort(([one], [other]) => (one < other ? -1 : 1));
    assert.deepEqual(served, EXPECTED);
  });

  test("every HTML document is a page, so each carries the Content Security Policy", () => {
    const pages: Array<string> = [];
    for (const [address, served] of SERVED) {
      const isHtml = served.type.startsWith("text/html");
      assert.equal(served.page === true, isHtml, address);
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

  test("the coin logo's address is listed, serves a PNG, and begins with the slash that tells it from text", () => {
    assert.equal(TOKEN_LOGO_ADDRESS, "/token-logo.png");
    assert.equal(SERVED.get(TOKEN_LOGO_ADDRESS)?.type, "image/png");
    assert.equal(isLogoAddress(TOKEN_LOGO_ADDRESS), true);
  });
});

describe("the page's files", () => {
  test("the User Manual and the Disclosure are read as whole pages of their own", async () => {
    const files = appFiles(loadClientSettings(shipped));
    for (const name of ["user-manual.html", "disclosure.html"] as const) {
      const text = textOf(await files.read(name));
      assert.match(text, /^<!doctype html>/i, name);
      assert.match(text, /<\/html>\s*$/, name);
    }
  });

  test("the stylesheet and the icon's files are read from the app's own folder", async () => {
    const files = appFiles(loadClientSettings(shipped));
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
    const files = appFiles(loadClientSettings(shipped));
    if (await files.isBuilt()) {
      assert.ok((await files.read("app.js")).length > 0);
    } else {
      await assert.rejects(files.read("app.js"), (error) => isMissing(error));
    }
  });

  test("the client's HTML holds the settings this run of the app loaded, with nothing else in it changed", async () => {
    const custom = overriding("page.json", { refreshSeconds: 45 });
    const files = appFiles(loadClientSettings(custom));
    if (!(await files.isBuilt())) {
      return;
    }
    const html = textOf(await files.read("index.html"));
    assert.deepEqual(settingsIn(html), loadClientSettings(custom));
    assert.equal(loadClientSettings(custom).refreshMs, 45_000);
    const other = appFiles(loadClientSettings(shipped));
    const usual = textOf(await other.read("index.html"));
    assert.deepEqual(settingsIn(usual), loadClientSettings(shipped));
    assert.equal(
      html.replace(/"refreshMs":\d+/, ""),
      usual.replace(/"refreshMs":\d+/, ""),
    );
  });

  test("the saved logo reads as the file's bytes, or as none when the build saved none", async () => {
    const saved = await readSavedLogo();
    const files = appFiles(loadClientSettings(shipped));
    if (saved === null) {
      await assert.rejects(files.read("token-logo.png"), (error) =>
        isMissing(error),
      );
    } else {
      assert.deepEqual(await files.read("token-logo.png"), saved);
    }
  });
});
