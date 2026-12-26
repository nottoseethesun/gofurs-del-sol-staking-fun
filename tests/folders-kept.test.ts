/**
 * Tests of the check that the tests leave `config/` as they found it
 * (`scripts/folders-kept/`, `npm run test:folders-kept`). They cover
 * what a snapshot reads of a path, and how two snapshots differ, in
 * words: a file made, removed or written, a folder whose entries
 * changed, and what the skip rule leaves out. Most disks here are held
 * in memory, where each time is exact. Some tests read a temp folder of
 * their own, as the check reads the repository. They also cover the
 * command's kept paths, help and exit codes.
 *
 * @module
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  folderReader,
  type FolderReader,
  type PathState,
} from "../lib/storage/repository-files.ts";
import { EXIT, KEPT, buildCommand } from "../scripts/folders-kept/cli.ts";
import { changes, snapshot } from "../scripts/folders-kept/snapshot.ts";
import { onOneLine, runCommand } from "./helpers/scripts-command.ts";
import { folderNames } from "./helpers/scripts-repository.ts";
import { tempFolder } from "./helpers/scripts-temp-folder.ts";

/** A path on the disk held in memory, and a folder's entries. */
type MemoryEntry = PathState & { readonly names?: ReadonlyArray<string> };

/**
 * A disk held in memory.
 *
 * @param entries - Each path's state, and each folder's entries.
 * @returns A reader of it, and each folder it listed.
 */
function memoryDisk(entries: Readonly<Record<string, MemoryEntry>>): {
  readonly reader: FolderReader;
  readonly listed: Array<string>;
} {
  const listed: Array<string> = [];
  return {
    listed,
    reader: {
      state: (path) => {
        const entry = entries[path];
        return entry === undefined
          ? null
          : { kind: entry.kind, size: entry.size, mtimeMs: entry.mtimeMs };
      },
      names: (folder) => {
        listed.push(folder);
        return entries[folder]?.names ?? [];
      },
    },
  };
}

/** A folder of defaults and overrides, as config/ is, beside one file. */
const DISK = {
  config: {
    kind: "folder",
    size: 0,
    mtimeMs: 1,
    names: ["overrides", "defaults", "README.md"],
  },
  "config/README.md": { kind: "file", size: 10, mtimeMs: 2 },
  "config/defaults": {
    kind: "folder",
    size: 0,
    mtimeMs: 3,
    names: ["server.json", "rpc.json"],
  },
  "config/defaults/server.json": { kind: "file", size: 99, mtimeMs: 4 },
  "config/defaults/rpc.json": { kind: "file", size: 50, mtimeMs: 5 },
  "config/overrides": {
    kind: "folder",
    size: 0,
    mtimeMs: 6,
    names: ["rpc.json"],
  },
  "config/overrides/rpc.json": { kind: "file", size: 12, mtimeMs: 7.5 },
  ".env": { kind: "file", size: 20, mtimeMs: 8 },
} as const satisfies Record<string, MemoryEntry>;

/** The words for a folder whose entries changed. */
const ENTRY_CHANGED = ": an entry was made or removed in it";

describe("a snapshot of a path", () => {
  test("holds each file's size and time, and each folder's own time, at every depth", () => {
    assert.deepEqual(snapshot("config", [], memoryDisk(DISK).reader), {
      ".": "folder, 1",
      "README.md": "file, 10 bytes, 2",
      defaults: "folder, 3",
      "defaults/rpc.json": "file, 50 bytes, 5",
      "defaults/server.json": "file, 99 bytes, 4",
      overrides: "folder, 6",
      "overrides/rpc.json": "file, 12 bytes, 7.5",
    });
  });

  test("leaves out an entry skipped by its path within, and all it holds", () => {
    const { reader, listed } = memoryDisk(DISK);
    assert.deepEqual(
      Object.keys(snapshot("config", ["overrides"], reader)).sort(),
      [
        ".",
        "README.md",
        "defaults",
        "defaults/rpc.json",
        "defaults/server.json",
      ],
    );
    assert.ok(!listed.includes("config/overrides"));
  });

  test("skips by the whole path within, not by a name at any depth", () => {
    const { reader } = memoryDisk(DISK);
    const nested = snapshot("config", ["defaults/rpc.json"], reader);
    assert.ok(!Object.hasOwn(nested, "defaults/rpc.json"));
    assert.ok(Object.hasOwn(nested, "overrides/rpc.json"));
    const byName = snapshot("config", ["rpc.json"], reader);
    assert.equal(Object.keys(byName).length, 7);
  });

  test("of a file is its own one entry", () => {
    assert.deepEqual(snapshot(".env", [], memoryDisk(DISK).reader), {
      ".": "file, 20 bytes, 8",
    });
  });

  test("of a path that is not there holds nothing", () => {
    assert.deepEqual(snapshot("not-there", [], memoryDisk(DISK).reader), {});
  });

  test("reads a link as itself, and never follows it", () => {
    const { reader, listed } = memoryDisk({
      config: { kind: "folder", size: 0, mtimeMs: 1, names: ["overrides"] },
      "config/overrides": { kind: "link", size: 7, mtimeMs: 2 },
    });
    assert.deepEqual(snapshot("config", [], reader), {
      ".": "folder, 1",
      overrides: "link, 7 bytes, 2",
    });
    assert.deepEqual(listed, ["config"]);
  });

  test("reads what is neither file, folder nor link as one entry", () => {
    const { reader } = memoryDisk({
      config: { kind: "folder", size: 0, mtimeMs: 1, names: ["socket"] },
      "config/socket": { kind: "other", size: 0, mtimeMs: 3 },
    });
    assert.equal(snapshot("config", [], reader).socket, "other, 0 bytes, 3");
  });

  test("leaves out an entry that went while the folder was read", () => {
    const { reader } = memoryDisk({
      config: { kind: "folder", size: 0, mtimeMs: 1, names: ["gone.json"] },
    });
    assert.deepEqual(snapshot("config", [], reader), { ".": "folder, 1" });
  });
});

describe("the changes between two snapshots", () => {
  const before = snapshot("config", [], memoryDisk(DISK).reader);

  test("are none when nothing changed", () => {
    assert.deepEqual(changes("config", before, before), []);
    assert.deepEqual(changes("config", {}, {}), []);
  });

  test("name each entry made, removed or written, sorted", () => {
    const after: Record<string, string> = {
      ...before,
      "overrides/server.json": "file, 3 bytes, 9",
      "README.md": "file, 11 bytes, 10",
    };
    delete after["overrides/rpc.json"];
    assert.deepEqual(changes("config", before, after), [
      "config/README.md was written",
      "config/overrides/rpc.json was removed",
      "config/overrides/server.json was created",
    ]);
  });

  test("name a file written and put back, the same size, by its time", () => {
    const after = { ...before, "defaults/rpc.json": "file, 50 bytes, 11" };
    assert.deepEqual(changes("config", before, after), [
      "config/defaults/rpc.json was written",
    ]);
  });

  test("name a folder whose entry came and went, the path itself by its label", () => {
    const after = { ...before, ".": "folder, 12", overrides: "folder, 13" };
    assert.deepEqual(changes("config", before, after), [
      `config/overrides${ENTRY_CHANGED}`,
      `config${ENTRY_CHANGED}`,
    ]);
  });

  test("name a folder made with all it holds, and one removed with all it held", () => {
    const made = {
      ...before,
      extra: "folder, 14",
      "extra/a.json": "file, 1 bytes, 15",
    };
    assert.deepEqual(changes("config", before, made), [
      "config/extra was created",
      "config/extra/a.json was created",
    ]);
    assert.deepEqual(changes("config", made, before), [
      "config/extra was removed",
      "config/extra/a.json was removed",
    ]);
  });

  test("name a kept file by its label alone", () => {
    const was = { ".": "file, 20 bytes, 8" };
    assert.deepEqual(changes(".env", was, { ".": "file, 21 bytes, 9" }), [
      ".env was written",
    ]);
    assert.deepEqual(changes(".env", was, {}), [".env was removed"]);
    assert.deepEqual(changes(".env", {}, was), [".env was created"]);
  });
});

describe("a folder on the disk", () => {
  /**
   * The lines that name a file, a folder's own line left out. A
   * folder's time is the disk's to give, to the precision of its clock.
   * So whether a folder's own line shows is not held to here.
   *
   * @param lines - Every change.
   * @returns The changes of files.
   */
  function ofFiles(lines: ReadonlyArray<string>): Array<string> {
    return lines.filter((line) => !line.endsWith(ENTRY_CHANGED));
  }

  test("that no one touched gives no change", async () => {
    const folder = await tempFolder("folders-kept");
    try {
      await folder.write("kept/defaults/server.json", '{ "port": 1 }');
      await folder.write("kept/README.md", "kept");
      const reader = folderReader(folder.path);
      const before = snapshot("kept", [], reader);
      assert.deepEqual(Object.keys(before).sort(), [
        ".",
        "README.md",
        "defaults",
        "defaults/server.json",
      ]);
      assert.match(before["README.md"] ?? "", /^file, 4 bytes, [\d.]+$/);
      assert.match(before.defaults ?? "", /^folder, [\d.]+$/);
      assert.deepEqual(
        changes("kept", before, snapshot("kept", [], reader)),
        [],
      );
    } finally {
      await folder.dispose();
    }
  });

  test("names a file made, a file removed and a file rewritten", async () => {
    const folder = await tempFolder("folders-kept");
    try {
      await folder.write("kept/a.json", "one");
      await folder.write("kept/b.json", "two");
      await folder.write("kept/inner/c.json", "three");
      const reader = folderReader(folder.path);
      const before = snapshot("kept", [], reader);
      await folder.write("kept/inner/new.json", "made");
      await folder.remove("kept/b.json");
      await folder.write("kept/a.json", "one, and more");
      const after = snapshot("kept", [], reader);
      assert.deepEqual(ofFiles(changes("kept", before, after)), [
        "kept/a.json was written",
        "kept/b.json was removed",
        "kept/inner/new.json was created",
      ]);
      assert.equal(after["a.json"]?.startsWith("file, 13 bytes, "), true);
    } finally {
      await folder.dispose();
    }
  });

  test("names nothing under an entry that is skipped, and everything under it when it is not", async () => {
    const folder = await tempFolder("folders-kept");
    try {
      await folder.write("kept/a.json", "one");
      await folder.write("kept/scratch/x.json", "two");
      const reader = folderReader(folder.path);
      const skipped = snapshot("kept", ["scratch"], reader);
      const whole = snapshot("kept", [], reader);
      await folder.write("kept/scratch/new.json", "made");
      await folder.write("kept/scratch/x.json", "two, and more");
      assert.deepEqual(
        changes("kept", skipped, snapshot("kept", ["scratch"], reader)),
        [],
      );
      assert.deepEqual(
        ofFiles(changes("kept", whole, snapshot("kept", [], reader))),
        [
          "kept/scratch/new.json was created",
          "kept/scratch/x.json was written",
        ],
      );
    } finally {
      await folder.dispose();
    }
  });

  test("that is made, or removed, is named with all it holds", async () => {
    const folder = await tempFolder("folders-kept");
    try {
      const reader = folderReader(folder.path);
      const none = snapshot("kept", [], reader);
      assert.deepEqual(none, {});
      await folder.write("kept/a.json", "one");
      const made = snapshot("kept", [], reader);
      assert.deepEqual(changes("kept", none, made), [
        "kept was created",
        "kept/a.json was created",
      ]);
      await folder.remove("kept");
      assert.deepEqual(changes("kept", made, snapshot("kept", [], reader)), [
        "kept was removed",
        "kept/a.json was removed",
      ]);
    } finally {
      await folder.dispose();
    }
  });
});

describe("the command of npm run test:folders-kept", () => {
  test("keeps config/, with nothing in it left out", () => {
    assert.deepEqual(KEPT, [{ path: "config", skip: [] }]);
    assert.ok(folderNames("config").includes("defaults"));
  });

  test("has an exit code for each way a run ends", () => {
    assert.deepEqual(EXIT, { ok: 0, usage: 1, failed: 2, changed: 3 });
  });

  test("its help says what it compares, how to run it, and its exit codes", async () => {
    const run = await runCommand(buildCommand(), ["--help"]);
    assert.equal(run.exitCode, 0);
    assert.equal(run.stderr, "");
    const help = onOneLine(run.stdout);
    for (const phrase of [
      "Usage: folders-kept [options]",
      "Run the tests, and fail when they change config/.",
      "compares what config/ held before them with what it holds after",
      "never writes config/, even to put it back: such a write fails the run, naming each file made, removed or written.",
      "npm run test:folders-kept",
      "Exit codes: 0 the tests passed and changed nothing kept, 1 bad arguments, 2 a test failed or the tests ran too little of the code, 3 the tests passed but changed what is kept.",
    ]) {
      assert.ok(help.includes(phrase), `the help says: ${phrase}`);
    }
  });

  test("takes no option and no argument of its own", async () => {
    for (const args of [["--watch"], ["config"]]) {
      let ran = 0;
      const command = buildCommand().action(() => {
        ran += 1;
      });
      const run = await runCommand(command, args);
      assert.equal(run.exitCode, EXIT.usage, args.join(" "));
      assert.equal(ran, 0);
      assert.match(run.stderr, /^error: /);
    }
  });
});
