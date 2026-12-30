/**
 * Tests of the list of the app's page files
 * (`app/staking/server/app-files.ts`), and of the app's own client as the
 * server reads it: each file's plain address, the file and the type it is
 * served with, which of them are pages, what the pages name, the tokens'
 * saved logos, and how the app takes over a new build while it runs.
 *
 * The client is the one that the build makes of the files in the
 * repository, in a temp folder of each test's own
 * (`tests/helpers/page-client.ts`). No test reads the app's `dist/`.
 * `server-pages.test.ts` serves the same list over a small page.
 *
 * The client's HTML is served with the settings of this run of the app
 * in it, whatever the build put there.
 *
 * @module
 */
import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { describe, test } from "node:test";
import { pathToFileURL } from "node:url";
import {
  BUILT_FOLDER,
  LISTED,
  STAKING_LOGO_ADDRESS,
  TOKEN_LOGO_ADDRESS,
  appFiles,
  savedLogo,
  takeNewBuild,
} from "../app/staking/server/app-files.ts";
import { loadClientSettings } from "../lib/config/client-settings.ts";
import type { PageFiles } from "../lib/http/page-files.ts";
import { fingerprintedName } from "../lib/storage/fingerprints.ts";
import { writeClient } from "../scripts/build-page/write-client.ts";
import { levelsInto, type KeptLine } from "./helpers/base-log.ts";
import { overriding, shipped } from "./helpers/config.ts";
import { settingsIn } from "./helpers/page-built.ts";
import {
  DIST_FOLDER,
  STAND_IN_SCRIPT,
  builtParts,
  withBuiltClient,
} from "./helpers/page-client.ts";
import { readMarkup } from "./helpers/page-markup.ts";
import { repositoryRoot } from "./helpers/scripts-repository.ts";
import { pngBytes } from "./helpers/server-png.ts";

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

/** The settings the build puts into the client, in each test. */
const BUILT_WITH = loadClientSettings(shipped);

/**
 * Reads what is served at an address.
 *
 * @param files - The client's files.
 * @param address - The address.
 * @returns Its text.
 */
async function textAt(files: PageFiles, address: string): Promise<string> {
  const served = files.served.get(address);
  assert.ok(served !== undefined, `${address} is served`);
  return new TextDecoder().decode(await files.read(served.file));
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

  test("each logo's address is listed, and serves a PNG of its own; they alone are fetched, and all else is the app's own", () => {
    assert.deepEqual(LISTED.get(TOKEN_LOGO_ADDRESS), {
      file: "token-logo.png",
      type: "image/png",
      fetched: true,
    });
    assert.deepEqual(LISTED.get(STAKING_LOGO_ADDRESS), {
      file: "staking-token-logo.png",
      type: "image/png",
      fetched: true,
    });
    const fetched = [...LISTED.values()].filter((one) => one.fetched === true);
    assert.equal(fetched.length, 2);
  });
});

describe("the app's own client, as the build makes it", () => {
  test("counts as built, and is in the folder that the build writes", async () => {
    assert.equal(
      BUILT_FOLDER.href,
      new URL(`${DIST_FOLDER}/`, pathToFileURL(repositoryRoot())).href,
    );
    await withBuiltClient(BUILT_WITH, async (folder) => {
      const files = await appFiles(BUILT_WITH, folder.at(""));
      assert.equal(await files.isBuilt(), true);
      const nowhere = await appFiles(BUILT_WITH, folder.at("no-such-folder/"));
      assert.equal(await nowhere.isBuilt(), false);
    });
  });

  test("is kept for good by a browser but for its pages, and only the icon has its plain address too", async () => {
    await withBuiltClient(BUILT_WITH, async (folder) => {
      const files = await appFiles(BUILT_WITH, folder.at(""));
      const logos = [TOKEN_LOGO_ADDRESS, STAKING_LOGO_ADDRESS];
      for (const [address, { page, unnamed }] of LISTED) {
        const at = files.addressOf(address);
        assert.equal(unnamed === true, address === "/favicon.ico", address);
        if (page === true) {
          assert.equal(at, address);
          assert.equal(files.served.get(at)?.kept, undefined, address);
        } else if (logos.includes(address)) {
          assert.equal(at, address);
          assert.equal(files.served.has(at), false, address);
        } else {
          assert.notEqual(at, address);
          assert.equal(files.served.get(at)?.kept, true, address);
          assert.equal(files.served.has(address), unnamed === true, address);
        }
      }
    });
  });

  test("has pages that name only what is served, and each file by its name in the folder", async () => {
    await withBuiltClient(BUILT_WITH, async (folder) => {
      const files = await appFiles(BUILT_WITH, folder.at(""));
      for (const [address, { page }] of LISTED) {
        if (page !== true) {
          continue;
        }
        const paths = pathsIn(await textAt(files, address), address);
        for (const path of paths) {
          const served = files.served.get(path);
          assert.ok(served, `${address} names ${path}, which is not served`);
          assert.equal(served.kept, served.page === true ? undefined : true);
        }
        for (const plain of [
          "/styles.css",
          "/favicon.ico",
          "/favicon.svg",
          "/apple-touch-icon.png",
        ]) {
          assert.ok(paths.has(files.addressOf(plain)), `${address}: ${plain}`);
        }
        assert.equal(paths.has(files.addressOf("/app.js")), address === "/");
      }
    });
  });

  test("has a stylesheet that names no file, since only a page is given the names with the fingerprints", async () => {
    await withBuiltClient(BUILT_WITH, async (folder) => {
      const files = await appFiles(BUILT_WITH, folder.at(""));
      const styles = await textAt(files, files.addressOf("/styles.css"));
      assert.ok(styles.length > 0);
      assert.doesNotMatch(styles, /@import|url\(/);
    });
  });

  test("has the User Manual and the Disclosure as whole pages of their own, an icon, and its script", async () => {
    await withBuiltClient(BUILT_WITH, async (folder) => {
      const files = await appFiles(BUILT_WITH, folder.at(""));
      for (const address of ["/user-manual.html", "/disclosure.html"]) {
        const text = await textAt(files, address);
        assert.match(text, /^<!doctype html>/i, address);
        assert.match(text, /<\/html>\s*$/, address);
      }
      const icon = files.addressOf("/favicon.svg");
      assert.match(await textAt(files, icon), /^<svg[\s>]/);
      const script = files.addressOf("/app.js");
      assert.equal(await textAt(files, script), STAND_IN_SCRIPT);
    });
  });

  test("holds the settings this run of the app loaded, with nothing else in its HTML changed", async () => {
    await withBuiltClient(BUILT_WITH, async (folder) => {
      const custom = loadClientSettings(
        overriding("page.json", { refreshSeconds: 45 }),
      );
      assert.equal(custom.refreshMs, 45_000);
      const html = await textAt(await appFiles(custom, folder.at("")), "/");
      assert.deepEqual(settingsIn(html), custom);
      const usual = await textAt(
        await appFiles(BUILT_WITH, folder.at("")),
        "/",
      );
      assert.deepEqual(settingsIn(usual), BUILT_WITH);
      assert.equal(
        html.replace(/"refreshMs":\d+/, ""),
        usual.replace(/"refreshMs":\d+/, ""),
      );
    });
  });
});

describe("a token's saved logo", () => {
  test("is given byte for byte, each token its own, or as none where the build saved none", async () => {
    await withBuiltClient(BUILT_WITH, async (folder) => {
      const none = await appFiles(BUILT_WITH, folder.at(""));
      assert.equal(await savedLogo(none, TOKEN_LOGO_ADDRESS), null);
      assert.equal(await savedLogo(none, STAKING_LOGO_ADDRESS), null);
      const coin = pngBytes(64, 64, 40);
      const staking = pngBytes(32, 32, 20);
      await folder.write("token-logo.png", coin);
      const one = await appFiles(BUILT_WITH, folder.at(""));
      assert.equal(
        one.addressOf(TOKEN_LOGO_ADDRESS),
        `/${fingerprintedName("token-logo.png", coin)}`,
      );
      assert.deepEqual(await savedLogo(one, TOKEN_LOGO_ADDRESS), coin);
      assert.equal(await savedLogo(one, STAKING_LOGO_ADDRESS), null);
      await folder.write("staking-token-logo.png", staking);
      const both = await appFiles(BUILT_WITH, folder.at(""));
      assert.deepEqual(await savedLogo(both, TOKEN_LOGO_ADDRESS), coin);
      assert.deepEqual(await savedLogo(both, STAKING_LOGO_ADDRESS), staking);
    });
  });

  test("that is there and cannot be read is told as that, and the app counts as built all the same", async () => {
    await withBuiltClient(BUILT_WITH, async (folder) => {
      await folder.write("token-logo.png/inner.txt", "a folder in its place");
      const files = await appFiles(BUILT_WITH, folder.at(""));
      await assert.rejects(savedLogo(files, TOKEN_LOGO_ADDRESS), {
        code: "EISDIR",
      });
      assert.equal(await files.isBuilt(), true);
    });
  });
});

describe("a new build of the client, while the app runs", () => {
  /**
   * Has the app take over what is in the folder now.
   *
   * @param files - The client's files.
   * @returns What it logged.
   */
  const taken = async (files: PageFiles): Promise<ReadonlyArray<KeptLine>> => {
    const kept: Array<KeptLine> = [];
    await takeNewBuild(files, levelsInto(kept));
    return kept;
  };

  test("is served from then on, with the settings of this run of the app, and the log says what to do", async () => {
    await withBuiltClient(BUILT_WITH, async (folder) => {
      const custom = loadClientSettings(
        overriding("page.json", { refreshSeconds: 45 }),
      );
      const files = await appFiles(custom, folder.at(""));
      const { files: sources, pages } = await builtParts(BUILT_WITH);
      const manual = "<!doctype html><p>Another manual</p>";
      await writeClient(folder.at(""), {
        files: sources,
        pages: new Map([...pages, ["user-manual.html", manual]]),
      });
      assert.deepEqual(await taken(files), [
        {
          level: "info",
          line:
            "[staking] the page was built again: load it again in your " +
            "browser to see the change",
        },
      ]);
      assert.equal(await textAt(files, "/user-manual.html"), manual);
      assert.deepEqual(settingsIn(await textAt(files, "/")), custom);
    });
  });

  test("that is not whole, or cannot be read, changes nothing, and the log warns of it", async () => {
    await withBuiltClient(BUILT_WITH, async (folder) => {
      const files = await appFiles(BUILT_WITH, folder.at(""));
      const [page, address] = [
        await textAt(files, "/"),
        files.addressOf("/styles.css"),
      ];
      const name = address.slice(1);
      await rm(folder.at(name));
      assert.deepEqual(await taken(files), [
        {
          level: "warn",
          line:
            "[staking] the new build of the page is not whole. The app goes " +
            "on with the build that it has.",
        },
      ]);
      await folder.write(`${name}/inner.txt`, "a folder in its place");
      const [warned, ...rest] = await taken(files);
      assert.deepEqual(rest, []);
      assert.equal(warned?.level, "warn");
      assert.match(
        warned?.line ?? "",
        /^\[staking\] the new build of the page could not be read: EISDIR.*\. The app goes on with the build that it has\.$/,
      );
      assert.equal(await textAt(files, "/"), page);
      assert.ok(files.served.has(address));
    });
  });
});
