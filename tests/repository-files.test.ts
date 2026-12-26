/**
 * Tests for the gate's one reader of the repository's own files
 * (`lib/storage/repository-files.ts`): the files git lists, a file's
 * bytes, and what a path holds.
 *
 * The listing is read from this repository, read only: nothing is
 * written under it. Every other test works in a folder of its own
 * under the system's temp directory, removed when the test is done. A
 * file there is written through `lib/storage/build-file.ts`. A link,
 * an empty folder and a path's time are made with `node:fs` itself.
 *
 * @module
 */
import assert from "node:assert/strict";
import { mkdir, symlink, utimes } from "node:fs/promises";
import { join } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { writeBuilt } from "../lib/storage/build-file.ts";
import {
  folderReader,
  repositoryFiles,
} from "../lib/storage/repository-files.ts";
import { withTempFolder } from "./helpers/base-temp-folder.ts";

/** This repository's root folder. */
const ROOT = new URL("../", import.meta.url);

/** Folders git ignores, which hold files once the app is built and run. */
const IGNORED_FOLDERS = [
  "node_modules/",
  "app/staking/dist/",
  "logs/",
  "_site/",
];

/**
 * A time to give a path. It is a whole, even number of seconds, which
 * every filesystem keeps as it is given.
 */
const KNOWN_TIME_MS = Date.UTC(2020, 0, 2, 3, 4, 6);

/**
 * Opens this repository's files.
 *
 * @returns Its files, read only.
 */
function thisRepository(): ReturnType<typeof repositoryFiles> {
  return repositoryFiles(fileURLToPath(ROOT));
}

/**
 * Writes a file in a folder, making the folders between.
 *
 * @param folder - The folder's path.
 * @param name - The file's path from the folder, with forward slashes.
 * @param content - Its text, or its bytes.
 */
async function put(
  folder: string,
  name: string,
  content: string | Uint8Array,
): Promise<void> {
  await writeBuilt(pathToFileURL(join(folder, ...name.split("/"))), content);
}

/**
 * Says whether the platform has no links and no devices as Linux and
 * macOS have them. Windows has not.
 *
 * @returns `true` where a test of a link or a device cannot run.
 */
function notPosix(): boolean {
  return process.platform === "win32";
}

describe("repositoryFiles, on this repository", () => {
  test("lists the files git tracks or would track", () => {
    const files = thisRepository().list();
    const expected = [
      "CLAUDE.md",
      "package.json",
      "config/defaults/page.json",
      "lib/storage/repository-files.ts",
      "tests/repository-files.test.ts",
    ];
    for (const file of expected) {
      assert.ok(files.includes(file), file);
    }
  });

  test("lists the files sorted, each once, with forward slashes", () => {
    const files = thisRepository().list();
    files.forEach((file, index) => {
      const before = files[index - 1];
      assert.ok(
        before === undefined || before < file,
        `${file} is listed after ${String(before)}`,
      );
      assert.ok(!file.includes("\\"), file);
    });
  });

  test("leaves out the files git ignores", () => {
    const ignored = thisRepository()
      .list()
      .filter((file) =>
        IGNORED_FOLDERS.some((folder) => file.startsWith(folder)),
      );
    assert.deepEqual(ignored, []);
  });

  test("lists only paths that name a file", () => {
    const repository = thisRepository();
    assert.deepEqual(
      repository.list().filter((file) => !repository.isFile(file)),
      [],
    );
  });

  test("given paths, lists only the files under them", () => {
    const repository = thisRepository();
    const under = repository.list(["lib/storage", "config/defaults"]);
    const expected = repository
      .list()
      .filter(
        (file) =>
          file.startsWith("lib/storage/") ||
          file.startsWith("config/defaults/"),
      );
    assert.deepEqual(under, expected);
    assert.ok(under.includes("lib/storage/repository-files.ts"));
    assert.ok(under.includes("config/defaults/page.json"));
  });

  test("given a file's own path, lists that file alone", () => {
    assert.deepEqual(thisRepository().list(["package.json"]), ["package.json"]);
  });

  test("lists nothing under a path that holds no file", () => {
    assert.deepEqual(thisRepository().list(["no-such-folder"]), []);
  });

  test("throws, with what git said, when git cannot list a path", () => {
    assert.throws(
      () => thisRepository().list(["../outside-this-repository"]),
      (error) =>
        error instanceof Error &&
        /^git ls-files failed: \S/.test(error.message),
    );
  });

  test("throws when the root folder is not there", async () => {
    /*- The folder is removed once its path is handed back. */
    const gone = await withTempFolder("repository-files", (folder) =>
      Promise.resolve(folder),
    );
    assert.throws(
      () => repositoryFiles(gone).list(),
      (error) =>
        error instanceof Error && "code" in error && error.code === "ENOENT",
    );
  });
});

describe("repositoryFiles, in a folder of the test's own", () => {
  test("reads a file's bytes, by its path from the root with forward slashes", async () => {
    await withTempFolder("repository-files", async (folder) => {
      const bytes = Uint8Array.from({ length: 256 }, (_, index) => index);
      await put(folder, "one/two/data.bin", bytes);
      const read = repositoryFiles(folder).read("one/two/data.bin");
      assert.deepEqual(Array.from(read), Array.from(bytes));
    });
  });

  test("says a path names a file only where a file is: not a folder, and not nothing", async () => {
    await withTempFolder("repository-files", async (folder) => {
      await put(folder, "one/file.txt", "text");
      const { isFile } = repositoryFiles(folder);
      assert.equal(isFile("one/file.txt"), true);
      assert.equal(isFile("one"), false);
      assert.equal(isFile("one/no-such.txt"), false);
      assert.equal(isFile("no-such-folder/file.txt"), false);
    });
  });

  test(
    "does not follow a link: a link to a file is no file",
    { skip: notPosix() },
    async () => {
      await withTempFolder("repository-files", async (folder) => {
        await put(folder, "file.txt", "text");
        await symlink(join(folder, "file.txt"), join(folder, "link"));
        assert.equal(repositoryFiles(folder).isFile("link"), false);
      });
    },
  );
});

describe("folderReader", () => {
  test("gives a file's kind, its size in bytes, and when its content last changed", async () => {
    await withTempFolder("repository-files", async (folder) => {
      /*- Five bytes in four characters: the last takes two. */
      await put(folder, "one/file.txt", "caf\u00e9");
      const known = new Date(KNOWN_TIME_MS);
      await utimes(join(folder, "one", "file.txt"), known, known);
      assert.deepEqual(folderReader(folder).state("one/file.txt"), {
        kind: "file",
        size: 5,
        mtimeMs: KNOWN_TIME_MS,
      });
    });
  });

  test("gives a folder's kind, and a time that changes when an entry is made in it", async () => {
    await withTempFolder("repository-files", async (folder) => {
      await put(folder, "box/first.txt", "first");
      const known = new Date(KNOWN_TIME_MS);
      await utimes(join(folder, "box"), known, known);
      const reader = folderReader(folder);
      const before = reader.state("box");
      assert.equal(before?.kind, "folder");
      assert.equal(before?.mtimeMs, KNOWN_TIME_MS);
      await put(folder, "box/second.txt", "second");
      const after = reader.state("box");
      assert.equal(after?.kind, "folder");
      assert.notEqual(after?.mtimeMs, KNOWN_TIME_MS);
    });
  });

  test("gives null where nothing is, and under a folder that is not there", async () => {
    await withTempFolder("repository-files", async (folder) => {
      const reader = folderReader(folder);
      assert.equal(reader.state("no-such.txt"), null);
      assert.equal(reader.state("no/such/path.txt"), null);
    });
  });

  test(
    "reads a link as itself, whatever it points to",
    { skip: notPosix() },
    async () => {
      await withTempFolder("repository-files", async (folder) => {
        await put(folder, "box/file.txt", "text");
        await symlink(join(folder, "box", "file.txt"), join(folder, "to-file"));
        await symlink(join(folder, "box"), join(folder, "to-folder"));
        await symlink(join(folder, "no-such"), join(folder, "to-nothing"));
        const reader = folderReader(folder);
        for (const link of ["to-file", "to-folder", "to-nothing"]) {
          assert.equal(reader.state(link)?.kind, "link", link);
        }
      });
    },
  );

  test(
    "calls what is no file, no folder and no link other",
    { skip: notPosix() },
    () => {
      assert.equal(folderReader("/dev").state("null")?.kind, "other");
    },
  );

  test("lists a folder's entries by name, a folder among them", async () => {
    await withTempFolder("repository-files", async (folder) => {
      await put(folder, "box/a.txt", "a");
      await put(folder, "box/inner/b.txt", "b");
      const names = folderReader(folder).names("box");
      assert.deepEqual([...names].sort(), ["a.txt", "inner"]);
    });
  });

  test("lists no entry for an empty folder", async () => {
    await withTempFolder("repository-files", async (folder) => {
      await mkdir(join(folder, "empty"));
      assert.deepEqual(folderReader(folder).names("empty"), []);
    });
  });
});
