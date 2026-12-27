/**
 * Tests for the shipped config files, and for the list that says which
 * JSON Schema checks which (`lib/config/file-schemas.ts`). Every file
 * the repository ships under `config/defaults/` has a schema, and
 * passes it. A shipped file no schema covers is a problem. So are a
 * file elsewhere under `config/`, an override with no default, and a
 * file that breaks its schema. Each problem names the file and, where
 * there is one, the key.
 *
 * Only shipped files are read, and overrides in a folder of the test's
 * own, never this machine's.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  LAYERED_FILE_SCHEMAS,
  checkConfigFiles,
  checkConfigTree,
} from "../lib/config/file-schemas.ts";
import { isJsonObject, loadConfigFile } from "../lib/config/load.ts";
import { listConfigTree } from "../lib/config/read-config.ts";
import { loadRpcSettings } from "../lib/config/rpc-settings.ts";
import { checked } from "../lib/config/schema.ts";
import { loadExplorer, loadNetwork } from "../lib/config/settings.ts";
import { loadStakingSettings } from "../lib/config/staking-settings.ts";
import { refusalOf } from "./helpers/base-config-refusal.ts";
import { memory, overriding, shipped } from "./helpers/config.ts";
import { tempFolder } from "./helpers/scripts-temp-folder.ts";

/**
 * Lists the files the repository ships under `config/defaults/`, and
 * none of this machine's own.
 *
 * @returns Each file's path from `config/`, sorted.
 */
function shippedFiles(): ReadonlyArray<string> {
  return listConfigTree().filter((path) => path.startsWith("defaults/"));
}

describe("the shipped config files", () => {
  test("each has a schema, and each schema has its file", () => {
    assert.deepEqual(
      shippedFiles(),
      Object.keys(LAYERED_FILE_SCHEMAS)
        .sort()
        .map((name) => `defaults/${name}`),
    );
  });

  test("each passes its schema", () => {
    assert.deepEqual(checkConfigFiles(shippedFiles(), shipped), []);
  });

  test("each says what its settings mean, in an _about of its own", () => {
    for (const name of Object.keys(LAYERED_FILE_SCHEMAS)) {
      const file: unknown = JSON.parse(shipped("defaults", name) ?? "{}");
      assert.ok(typeof file === "object" && file !== null, name);
      const about: unknown = "_about" in file ? file._about : null;
      assert.ok(Array.isArray(about) && about.length > 0, name);
      for (const line of about) {
        assert.ok(typeof line === "string" && line.trim() !== "", name);
      }
    }
  });

  test("each refuses a key it does not take, naming the file and the key", () => {
    for (const [name, schema] of Object.entries(LAYERED_FILE_SCHEMAS)) {
      const stray = { ...loadConfigFile(name, shipped), stray: 1 };
      const refusal = refusalOf(() => checked(name, schema(), stray));
      assert.ok(refusal.startsWith(`config ${name}: `), refusal);
      assert.ok(refusal.includes("stray"), refusal);
    }
  });

  test("each ignores a key that starts with _, at its top and further in", () => {
    for (const name of Object.keys(LAYERED_FILE_SCHEMAS)) {
      const plain = loadConfigFile(name, shipped);
      const first = Object.keys(plain).find((key) => isJsonObject(plain[key]));
      const noted = overriding(name, {
        _note: "a comment of the test's own",
        ...(first === undefined ? {} : { [first]: { _note: ["deeper"] } }),
      });
      assert.deepEqual(loadConfigFile(name, noted), plain, name);
      assert.deepEqual(checkConfigFiles([`defaults/${name}`], noted), []);
    }
  });

  test("name one network, which every file keyed by network describes", () => {
    const { network } = loadStakingSettings(shipped);
    assert.equal(loadNetwork(network, shipped).name, network);
    assert.equal(typeof loadExplorer(network, shipped).name, "string");
    assert.equal(loadRpcSettings(network, shipped).network, network);
  });
});

describe("checkConfigFiles", () => {
  test("a shipped file no schema covers is a problem, by its path", () => {
    assert.deepEqual(
      checkConfigFiles([...shippedFiles(), "defaults/new.json"], shipped),
      ["config/defaults/new.json has no JSON Schema"],
    );
  });

  test("a file elsewhere under config/, at any depth, is a problem: nothing reads it", () => {
    assert.deepEqual(
      checkConfigFiles(
        [
          "stray.json",
          "deep/er/file.json",
          "defaults/sub/page.json",
          "overrides/sub/page.json",
        ],
        () => null,
      ),
      [
        "config/stray.json has no JSON Schema",
        "config/deep/er/file.json has no JSON Schema",
        "config/defaults/sub/page.json has no JSON Schema",
        "config/overrides/sub/page.json has no JSON Schema",
      ],
    );
  });

  test("an override with no default is a problem: nothing reads it", () => {
    assert.deepEqual(
      checkConfigFiles(["overrides/ghost.json"], () => "{}"),
      [
        "config/overrides/ghost.json overrides no file in config/defaults/, so nothing reads it",
      ],
    );
  });

  test("an override of a default is no problem of its own", () => {
    const files = ["defaults/page.json", "overrides/page.json"];
    const read = overriding("page.json", { refreshSeconds: 45 });
    assert.deepEqual(checkConfigFiles(files, read), []);
  });

  test("a default is checked with its override merged, as the app reads it", () => {
    const files = ["defaults/page.json", "overrides/page.json"];
    const read = overriding("page.json", { refreshSeconds: 4 });
    assert.deepEqual(checkConfigFiles(files, read), [
      'config page.json: "refreshSeconds" must be a whole number from 5 to 3600',
    ]);
  });

  test("a listed default that is missing, or is not JSON, is a problem by its path", () => {
    assert.deepEqual(checkConfigFiles(["defaults/page.json"], memory({})), [
      "config/defaults/page.json is missing",
    ]);
    const broken = memory({ "defaults/page.json": "{" });
    const [problem, ...others] = checkConfigFiles(
      ["defaults/page.json"],
      broken,
    );
    assert.match(problem ?? "", /^config\/defaults\/page\.json is not JSON: /);
    assert.deepEqual(others, []);
  });

  test("reports every problem, one line each, in the files' order", () => {
    const read = memory({
      "defaults/server.json": '{"host":"127.0.0.1","port":5050}',
      "defaults/spin.json": '{"memoryCapGb":0}',
      "defaults/calendar.json": '{"reminderHoursBefore":12}',
    });
    assert.deepEqual(
      checkConfigFiles(
        [
          "defaults/spin.json",
          "defaults/server.json",
          "notes.json",
          "defaults/calendar.json",
        ],
        read,
      ),
      [
        'config spin.json: "memoryCapGb" must be a whole number from 1 to 1024',
        "config/notes.json has no JSON Schema",
        'config calendar.json: "eventMinutes" is missing',
      ],
    );
  });

  test("with no files, finds no problem", () => {
    assert.deepEqual(checkConfigFiles([], shipped), []);
  });

  test("an error that is no config problem comes through", () => {
    const bug = new TypeError("a bug");
    assert.throws(
      () =>
        checkConfigFiles(["defaults/page.json"], () => {
          throw bug;
        }),
      (error: unknown) => error === bug,
    );
  });
});

describe("checkConfigTree", () => {
  test("with a folder of a person's own, checks each default with its override from there, and no other file of the folder", async () => {
    const folder = await tempFolder("config-tree");
    try {
      await folder.write("server.json", JSON.stringify({ port: 5050 }));
      await folder.write("notes.json", JSON.stringify({ of: "the person's" }));
      assert.deepEqual(checkConfigTree(folder.path), []);
      await folder.write("server.json", JSON.stringify({ port: 0 }));
      const [problem, ...more] = checkConfigTree(folder.path);
      assert.match(problem ?? "", /^config server\.json: "port" must be /);
      assert.deepEqual(more, []);
    } finally {
      await folder.dispose();
    }
  });
});
