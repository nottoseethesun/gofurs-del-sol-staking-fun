/**
 * Tests for the one module that reads config files from the disk
 * (`lib/config/read-config.ts`): a layered file's text, a reader whose
 * overrides come from a folder of the person's choosing, and the list
 * of every JSON file under `config/`.
 *
 * The shipped defaults are read where they are. An override is only
 * ever read from a folder of the test's own, under the system's temp
 * directory, and never from this machine's `config/overrides/`.
 *
 * @module
 */
import assert from "node:assert/strict";
import { join, sep } from "node:path";
import { describe, test } from "node:test";
import { pathToFileURL } from "node:url";
import {
  configReader,
  listConfigTree,
  readConfigText,
} from "../lib/config/read-config.ts";
import { loadPageSettings } from "../lib/config/settings.ts";
import { writeBuilt } from "../lib/storage/build-file.ts";
import { refusalOf } from "./helpers/base-config-refusal.ts";
import { withTempFolder } from "./helpers/base-temp-folder.ts";
import { shipped } from "./helpers/config.ts";

/** Names that are no bare `name.json`. */
const REFUSED_NAMES: ReadonlyArray<string> = [
  "../server.json",
  "sub/server.json",
  "/etc/server.json",
  String.raw`..\server.json`,
  "server.JSON",
  "Server.json",
  "server",
  "server.json.bak",
  "server .json",
  "server.json\n",
  ".json",
  "",
];

/** An override of a test's own for `page.json`, as a person writes one. */
const PAGE_OVERRIDE = JSON.stringify({
  _about: ["A test's own override."],
  refreshSeconds: 45,
});

/**
 * Writes a file of a test's own.
 *
 * @param folder - The folder it goes in; made when missing.
 * @param name - Its name.
 * @param text - Its text.
 */
async function writeIn(
  folder: string,
  name: string,
  text: string,
): Promise<void> {
  await writeBuilt(pathToFileURL(join(folder, name)), text);
}

describe("readConfigText", () => {
  test("reads a shipped default's text", () => {
    const text = readConfigText("defaults", "server.json");
    assert.ok(text !== null);
    const server: unknown = JSON.parse(text);
    assert.ok(typeof server === "object" && server !== null);
    assert.ok("host" in server && "port" in server);
  });

  test("a default that does not exist reads as null", () => {
    assert.equal(readConfigText("defaults", "no-such-file.json"), null);
  });

  test("refuses anything but a bare name.json, in either layer", () => {
    for (const layer of ["defaults", "overrides"] as const) {
      for (const name of REFUSED_NAMES) {
        assert.equal(
          refusalOf(() => readConfigText(layer, name)),
          `not a config file name: ${JSON.stringify(name)}`,
        );
      }
    }
  });
});

describe("configReader", () => {
  test("with no folder given, is the project's own reader", () => {
    assert.equal(configReader(null), readConfigText);
  });

  test("reads the defaults from the project, whatever the folder", async () => {
    await withTempFolder("read-config", (folder) => {
      const read = configReader(folder);
      const fromProject = readConfigText("defaults", "server.json");
      assert.ok(fromProject !== null);
      assert.equal(read("defaults", "server.json"), fromProject);
      assert.equal(read("defaults", "no-such-file.json"), null);
      return Promise.resolve();
    });
  });

  test("reads an override from the folder, and the loader merges it", async () => {
    await withTempFolder("read-config", async (folder) => {
      await writeIn(folder, "page.json", PAGE_OVERRIDE);
      const read = configReader(folder);
      assert.equal(read("overrides", "page.json"), PAGE_OVERRIDE);
      const defaults = loadPageSettings(shipped);
      assert.notEqual(defaults.refreshMs, 45_000);
      assert.deepEqual(loadPageSettings(read), {
        ...defaults,
        refreshMs: 45_000,
      });
    });
  });

  test("an override the folder lacks reads as null, so the default stands", async () => {
    await withTempFolder("read-config", async (folder) => {
      await writeIn(folder, "server.json", "{}");
      const read = configReader(folder);
      assert.equal(read("overrides", "page.json"), null);
      assert.deepEqual(loadPageSettings(read), loadPageSettings(shipped));
    });
  });

  test("a folder that is not there changes nothing: the shipped settings stand", async () => {
    await withTempFolder("read-config", (folder) => {
      const read = configReader(join(folder, "never-made"));
      assert.equal(read("overrides", "page.json"), null);
      assert.deepEqual(loadPageSettings(read), loadPageSettings(shipped));
      return Promise.resolve();
    });
  });

  test("reads a folder whose name holds a space, a # and a %", async () => {
    await withTempFolder("read-config", async (folder) => {
      const named = join(folder, "my settings #1 100%");
      await writeIn(named, "page.json", PAGE_OVERRIDE);
      assert.equal(
        configReader(named)("overrides", "page.json"),
        PAGE_OVERRIDE,
      );
      assert.equal(loadPageSettings(configReader(named)).refreshMs, 45_000);
    });
  });

  test("refuses anything but a bare name.json, so no name leaves the folder", async () => {
    await withTempFolder("read-config", async (folder) => {
      const overrides = join(folder, "overrides");
      await writeIn(folder, "outside.json", PAGE_OVERRIDE);
      await writeIn(overrides, "page.json", PAGE_OVERRIDE);
      const read = configReader(overrides);
      for (const name of ["../outside.json", ...REFUSED_NAMES]) {
        assert.equal(
          refusalOf(() => read("overrides", name)),
          `not a config file name: ${JSON.stringify(name)}`,
        );
      }
    });
  });

  test("an override that is there but cannot be read fails loudly, by its path", async () => {
    await withTempFolder("read-config", async (folder) => {
      /*- A folder stands where the override's file should be. */
      await writeIn(join(folder, "page.json"), "inside.txt", "");
      const refusal = refusalOf(() => loadPageSettings(configReader(folder)));
      const opening = `${folder}${sep}page.json cannot be read: `;
      assert.ok(refusal.startsWith(opening), refusal);
      assert.ok(refusal.length > opening.length, refusal);
    });
  });
});

describe("listConfigTree", () => {
  test("lists the JSON files under config/, each by its path from there, sorted", () => {
    const files = listConfigTree();
    assert.ok(files.includes("defaults/server.json"));
    assert.ok(files.includes("defaults/rpc.json"));
    for (const file of files) {
      assert.match(file, /^[^\\]+\.json$/);
    }
    assert.deepEqual([...files].sort(), files);
  });
});
