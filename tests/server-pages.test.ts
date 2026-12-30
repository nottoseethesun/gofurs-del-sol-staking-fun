/**
 * Tests of the page's files as the app serves them: the app's own map
 * of addresses (`app/staking/server/app-files.ts`), behind the page
 * handler, on a real server. Each page is served under the Content
 * Security Policy, and asked for each time. Each file has its type, and
 * an address with a fingerprint of its content, so a browser may keep
 * it. Nothing but the listed addresses gives a file, however a path is
 * written.
 *
 * The server is the app's, put together over a small page in a temp
 * folder (`tests/helpers/server-app.ts`), on a free port of 127.0.0.1.
 * A path that climbs is sent byte for byte through a socket, since
 * `fetch` would tidy it first.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { writeFingerprinted } from "../lib/storage/build-file.ts";
import {
  rawAnswer,
  rawBody,
  rawRequest,
  rawStatus,
} from "./helpers/http-listening.ts";
import {
  KEPT_HEADERS,
  PAGE_POLICY,
  SHARED_HEADERS,
} from "./helpers/http-requests.ts";
import { SMALL_PAGE, withApp, type TestApp } from "./helpers/server-app.ts";
import { pngBytes } from "./helpers/server-png.ts";

/** Each page's address, and the name of the file it is served from. */
const PAGES: ReadonlyArray<readonly [string, string]> = [
  ["/", "index.html"],
  ["/user-manual.html", "user-manual.html"],
  ["/disclosure.html", "disclosure.html"],
];

/** Each other file's plain address, its plain name, and its type. */
const OTHER_FILES: ReadonlyArray<readonly [string, string, string]> = [
  ["/app.js", "app.js", "text/javascript; charset=utf-8"],
  ["/styles.css", "styles.css", "text/css; charset=utf-8"],
  ["/favicon.svg", "favicon.svg", "image/svg+xml"],
  ["/favicon.ico", "favicon.ico", "image/x-icon"],
  ["/apple-touch-icon.png", "apple-touch-icon.png", "image/png"],
];

describe("the page's files, as the app serves them", () => {
  test("each page is served as HTML, under the Content Security Policy, and names its files by where they are served", async () => {
    await withApp({}, async ({ origin, addressOf }) => {
      for (const [address, file] of PAGES) {
        const response = await fetch(`${origin}${address}`);
        assert.equal(response.status, 200, address);
        assert.equal(
          response.headers.get("content-type"),
          "text/html; charset=utf-8",
          address,
        );
        assert.equal(
          response.headers.get("content-security-policy"),
          PAGE_POLICY,
          address,
        );
        for (const [name, value] of SHARED_HEADERS) {
          assert.equal(
            response.headers.get(name),
            value,
            `${address}: ${name}`,
          );
        }
        assert.equal(
          await response.text(),
          SMALL_PAGE[file]?.replace('"/app.js"', `"${addressOf("/app.js")}"`),
          address,
        );
      }
    });
  });

  test("the script, the stylesheet and the icon's files are served with their own types, never to be sniffed, and a browser may keep them", async () => {
    await withApp({}, async ({ origin, addressOf }) => {
      for (const [address, file, type] of OTHER_FILES) {
        const response = await fetch(`${origin}${addressOf(address)}`);
        assert.equal(response.status, 200, address);
        assert.equal(response.headers.get("content-type"), type, address);
        for (const [name, value] of KEPT_HEADERS) {
          assert.equal(
            response.headers.get(name),
            value,
            `${address}: ${name}`,
          );
        }
        assert.equal(response.headers.get("set-cookie"), null, address);
        assert.equal(await response.text(), SMALL_PAGE[file], address);
      }
    });
  });

  test("the plain address of a file gives none, but for the icon that a browser asks for by itself, which it does not keep", async () => {
    await withApp({}, async ({ origin }) => {
      for (const [address, file] of OTHER_FILES) {
        const response = await fetch(`${origin}${address}`);
        const isIcon = address === "/favicon.ico";
        assert.equal(response.status, isIcon ? 200 : 404, address);
        for (const [name, value] of SHARED_HEADERS) {
          assert.equal(
            response.headers.get(name),
            value,
            `${address}: ${name}`,
          );
        }
        assert.equal(
          await response.text(),
          isIcon ? SMALL_PAGE[file] : '{"error":"Not found."}',
          address,
        );
      }
    });
  });

  test("a query does not change which file an address gives", async () => {
    await withApp({}, async ({ origin, addressOf }) => {
      const response = await fetch(
        `${origin}${addressOf("/app.js")}?v=3&x=/../secret.txt`,
      );
      assert.equal(response.status, 200);
      assert.equal(await response.text(), SMALL_PAGE["app.js"]);
    });
  });

  test("each logo is served as a PNG, byte for byte, when the build saved it", async () => {
    const logos = {
      "token-logo.png": pngBytes(64, 64, 40),
      "staking-token-logo.png": pngBytes(32, 32, 20),
    };
    const use = async ({ origin, addressOf }: TestApp): Promise<void> => {
      for (const [file, logo] of Object.entries(logos)) {
        const response = await fetch(`${origin}${addressOf(`/${file}`)}`);
        assert.equal(response.status, 200, file);
        assert.equal(response.headers.get("content-type"), "image/png");
        assert.equal(response.headers.get("x-content-type-options"), "nosniff");
        assert.deepEqual(new Uint8Array(await response.arrayBuffer()), logo);
      }
    };
    await withApp({}, use, logos);
  });

  test("a logo that is not saved has no address: its plain one is a 404, and no fault", async () => {
    await withApp({}, async ({ origin, addressOf, lines }) => {
      for (const address of ["/token-logo.png", "/staking-token-logo.png"]) {
        assert.equal(addressOf(address), address);
        const response = await fetch(`${origin}${address}`);
        assert.equal(response.status, 404, address);
        assert.deepEqual(await response.json(), { error: "Not found." });
      }
      assert.deepEqual(lines, []);
    });
  });

  test("a file beside the page that the map does not list is never served, however its path is written", async () => {
    await withApp({}, async ({ origin, listen, folder }) => {
      await folder.write("secret.txt", "the folder's secret");
      await folder.write("inner/secret.txt", "the folder's secret");
      await folder.write("launcher.js", "the folder's secret");
      const secret = new TextEncoder().encode("the folder's secret");
      const named = await writeFingerprinted(folder.at(""), "own.js", secret);
      const tidy = await fetch(`${origin}/secret.txt`);
      assert.equal(tidy.status, 404);
      const host = `127.0.0.1:${listen.port}`;
      const targets = [
        "/secret.txt",
        "/launcher.js",
        `/${named}`,
        "/inner/secret.txt",
        "/./secret.txt",
        "/../secret.txt",
        "/..%2fsecret.txt",
        "/%2e%2e/secret.txt",
        "/app.js/../secret.txt",
        "/app.js/..%2fsecret.txt",
        "/index.html",
        "/styles.css/",
      ];
      for (const target of targets) {
        const answer = await rawAnswer(
          listen.port,
          rawRequest("GET", target, host),
        );
        assert.equal(rawStatus(answer), 404, target);
        assert.equal(rawBody(answer), '{"error":"Not found."}', target);
        assert.equal(answer.includes("the folder's secret"), false, target);
      }
    });
  });

  test("a path that begins with two slashes is no listed address, and gives no file", async () => {
    await withApp({}, async ({ listen }) => {
      const host = `127.0.0.1:${listen.port}`;
      const targets = [
        "//secret.txt",
        "//evil.example/",
        "//evil.example/app.js",
      ];
      for (const target of targets) {
        const answer = await rawAnswer(
          listen.port,
          rawRequest("GET", target, host),
        );
        assert.notEqual(rawStatus(answer), 200, target);
      }
    });
  });
});
