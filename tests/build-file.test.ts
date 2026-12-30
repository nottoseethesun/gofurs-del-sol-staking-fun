/**
 * Tests for the build's file writer and reader
 * (`lib/storage/build-file.ts`). A built file is written whole or not
 * at all, with the mode its kind needs, and with no temporary file left
 * beside it. A file that is not there reads as `null`. A file that a page
 * names is written under its name with a fingerprint, and only what
 * earlier builds wrote of that file is removed.
 *
 * Each test works in a folder of its own under the system's temp
 * directory, removed when the test is done. Nothing is written under
 * the repository. What the writer left is read back with `node:fs`
 * itself, never through the module under test.
 *
 * @module
 */
import assert from "node:assert/strict";
import { readFile, readdir, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, test } from "node:test";
import { pathToFileURL } from "node:url";
import {
  isMissing,
  namesIn,
  readIfPresent,
  removeEarlier,
  writeBuilt,
  writeFingerprinted,
} from "../lib/storage/build-file.ts";
import { fingerprintedName } from "../lib/storage/fingerprints.ts";
import { withTempFolder } from "./helpers/base-temp-folder.ts";

/** The bits of a mode that say who may read, write and run a file. */
const PERMISSION_BITS = 0o777;

/** The mode of a file its owner writes and everyone reads. */
const READ_BY_ALL = 0o644;

/** The mode of a program its owner writes, and everyone reads and runs. */
const RUN_BY_ALL = 0o755;

/** An error with a code, as a filesystem call throws one. */
class CodedError extends Error {
  /**
   * @param code - The error's code, such as `ENOENT`.
   */
  constructor(readonly code: string) {
    super(`a made-up error: ${code}`);
  }
}

/**
 * Names a file in a folder.
 *
 * @param folder - The folder's path.
 * @param name - The file's path from the folder, with forward slashes.
 * @returns The file's URL.
 */
function fileIn(folder: string, name: string): URL {
  return pathToFileURL(join(folder, ...name.split("/")));
}

/**
 * Reads who may read, write and run a file.
 *
 * @param file - The file.
 * @returns Its permission bits, such as `0o644`.
 */
async function permissionsOf(file: URL): Promise<number> {
  return (await stat(file)).mode & PERMISSION_BITS;
}

/**
 * Reads the code of what a filesystem call threw.
 *
 * @param error - What was thrown.
 * @returns Its code, such as `EISDIR`; `null` when it has none.
 */
function codeOf(error: unknown): string | null {
  return error instanceof Error &&
    "code" in error &&
    typeof error.code === "string"
    ? error.code
    : null;
}

/**
 * Says whether a platform keeps a file's mode as it is set. Windows
 * does not.
 *
 * @returns `true` where a mode cannot be checked.
 */
function modesNotKept(): boolean {
  return process.platform === "win32";
}

describe("writeBuilt", () => {
  test("writes text whole, as UTF-8", async () => {
    await withTempFolder("build-file", async (folder) => {
      const file = fileIn(folder, "page.html");
      const text = "<p>caf\u00e9 \u{1d4b3} \u2713</p>\n";
      await writeBuilt(file, text);
      assert.equal(await readFile(file, "utf8"), text);
    });
  });

  test("writes bytes whole, every value a byte can hold", async () => {
    await withTempFolder("build-file", async (folder) => {
      const file = fileIn(folder, "logo.png");
      const bytes = Uint8Array.from({ length: 256 }, (_, index) => index);
      await writeBuilt(file, bytes);
      assert.deepEqual(Array.from(await readFile(file)), Array.from(bytes));
    });
  });

  test("writes a file with nothing in it", async () => {
    await withTempFolder("build-file", async (folder) => {
      const file = fileIn(folder, "empty.txt");
      await writeBuilt(file, "");
      assert.equal((await stat(file)).size, 0);
    });
  });

  test("makes the file's folder when it is missing, however deep", async () => {
    await withTempFolder("build-file", async (folder) => {
      const file = fileIn(folder, "app/staking/dist/launcher.js");
      await writeBuilt(file, "export {};\n");
      assert.equal(await readFile(file, "utf8"), "export {};\n");
      assert.deepEqual(await readdir(folder), ["app"]);
    });
  });

  test("writes a file whose path holds a space, a # and a %", async () => {
    await withTempFolder("build-file", async (folder) => {
      const file = fileIn(folder, "my app #1/100% done.txt");
      await writeBuilt(file, "built");
      assert.equal(await readFile(file, "utf8"), "built");
      assert.deepEqual(await readdir(folder), ["my app #1"]);
      assert.deepEqual(await readdir(join(folder, "my app #1")), [
        "100% done.txt",
      ]);
    });
  });

  test(
    "a file is written by its owner and read by everyone, when no kind is given too",
    { skip: modesNotKept() },
    async () => {
      await withTempFolder("build-file", async (folder) => {
        const plain = fileIn(folder, "plain.txt");
        const named = fileIn(folder, "named.txt");
        await writeBuilt(plain, "text");
        await writeBuilt(named, "text", "file");
        assert.equal(await permissionsOf(plain), READ_BY_ALL);
        assert.equal(await permissionsOf(named), READ_BY_ALL);
      });
    },
  );

  test(
    "a program is also run by everyone",
    { skip: modesNotKept() },
    async () => {
      await withTempFolder("build-file", async (folder) => {
        const file = fileIn(folder, "launcher.js");
        await writeBuilt(file, "#!/usr/bin/env node\n", "program");
        assert.equal(await permissionsOf(file), RUN_BY_ALL);
      });
    },
  );

  test(
    "a second write gives the file the mode of its own kind",
    { skip: modesNotKept() },
    async () => {
      await withTempFolder("build-file", async (folder) => {
        const file = fileIn(folder, "launcher.js");
        await writeBuilt(file, "text");
        await writeBuilt(file, "#!/usr/bin/env node\n", "program");
        assert.equal(await permissionsOf(file), RUN_BY_ALL);
        await writeBuilt(file, "text");
        assert.equal(await permissionsOf(file), READ_BY_ALL);
      });
    },
  );

  test("a second write replaces the first, with nothing of the first left", async () => {
    await withTempFolder("build-file", async (folder) => {
      const file = fileIn(folder, "main.js");
      await writeBuilt(file, "the first build, which is the longer one\n");
      await writeBuilt(file, "the second\n");
      assert.equal(await readFile(file, "utf8"), "the second\n");
    });
  });

  test("leaves no temporary file beside the file, after one write or after two", async () => {
    await withTempFolder("build-file", async (folder) => {
      const file = fileIn(folder, "main.js");
      await writeBuilt(file, "one");
      assert.deepEqual(await readdir(folder), ["main.js"]);
      await writeBuilt(file, "two");
      assert.deepEqual(await readdir(folder), ["main.js"]);
    });
  });

  test("writes at once never mix: the file is one of them, whole, and nothing else is left", async () => {
    await withTempFolder("build-file", async (folder) => {
      const file = fileIn(folder, "main.js");
      const builds = ["a", "b", "c", "d"].map((letter) =>
        letter.repeat(200_000),
      );
      await Promise.all(builds.map((build) => writeBuilt(file, build)));
      const written = await readFile(file, "utf8");
      assert.ok(builds.includes(written), "the file is no one build, whole");
      assert.deepEqual(await readdir(folder), ["main.js"]);
    });
  });

  test("when a folder is in the file's place, the write fails and leaves no temporary file", async () => {
    await withTempFolder("build-file", async (folder) => {
      /*- Writing a file under `taken` makes `taken` a folder. The
       *  rename onto it then fails, after the temporary file is
       *  written. */
      await writeBuilt(fileIn(folder, "taken/kept.txt"), "kept");
      await assert.rejects(
        () => writeBuilt(fileIn(folder, "taken"), "new"),
        (error) =>
          error instanceof Error &&
          "syscall" in error &&
          error.syscall === "rename",
      );
      assert.deepEqual(await readdir(folder), ["taken"]);
      assert.deepEqual(await readdir(join(folder, "taken")), ["kept.txt"]);
      assert.equal(
        await readFile(fileIn(folder, "taken/kept.txt"), "utf8"),
        "kept",
      );
    });
  });

  test("when a file is in the folder's place, the write fails and changes nothing", async () => {
    await withTempFolder("build-file", async (folder) => {
      await writeBuilt(fileIn(folder, "dist"), "a file, where a folder goes");
      await assert.rejects(
        () => writeBuilt(fileIn(folder, "dist/launcher.js"), "new"),
        (error) => codeOf(error) !== null,
      );
      assert.deepEqual(await readdir(folder), ["dist"]);
      assert.equal(
        await readFile(fileIn(folder, "dist"), "utf8"),
        "a file, where a folder goes",
      );
    });
  });
});

describe("readIfPresent", () => {
  test("reads a file's bytes, every one", async () => {
    await withTempFolder("build-file", async (folder) => {
      const file = fileIn(folder, "logo.png");
      const bytes = Uint8Array.from({ length: 256 }, (_, index) => 255 - index);
      await writeFile(file, bytes);
      const read = await readIfPresent(file);
      assert.ok(read instanceof Uint8Array);
      assert.deepEqual(Array.from(read), Array.from(bytes));
    });
  });

  test("reads what the writer wrote", async () => {
    await withTempFolder("build-file", async (folder) => {
      const file = fileIn(folder, "dist/index.html");
      await writeBuilt(file, "<!doctype html>\n");
      const read = await readIfPresent(file);
      assert.ok(read !== null);
      assert.equal(new TextDecoder().decode(read), "<!doctype html>\n");
    });
  });

  test("reads an empty file as no bytes, not as a missing file", async () => {
    await withTempFolder("build-file", async (folder) => {
      const file = fileIn(folder, "empty.bin");
      await writeFile(file, "");
      const read = await readIfPresent(file);
      assert.ok(read !== null);
      assert.equal(read.length, 0);
    });
  });

  test("answers null for a file that is not there, and for one whose folder is not there", async () => {
    await withTempFolder("build-file", async (folder) => {
      assert.equal(await readIfPresent(fileIn(folder, "no-such.png")), null);
      assert.equal(
        await readIfPresent(fileIn(folder, "no-such-folder/logo.png")),
        null,
      );
    });
  });

  test("throws when what is there cannot be read as a file", async () => {
    await withTempFolder("build-file", async (folder) => {
      await assert.rejects(
        () => readIfPresent(pathToFileURL(folder)),
        (error) => codeOf(error) === "EISDIR",
      );
    });
  });
});

describe("isMissing", () => {
  test("is true for what a read of a missing file throws", async () => {
    await withTempFolder("build-file", async (folder) => {
      await assert.rejects(
        () => readFile(fileIn(folder, "no-such.txt")),
        (error) => isMissing(error),
      );
    });
  });

  test("is true for an error whose code is ENOENT", () => {
    assert.equal(isMissing(new CodedError("ENOENT")), true);
  });

  test("is false for an error with another code, or with none", () => {
    for (const code of ["EACCES", "EISDIR", "ENOTDIR", "enoent", ""]) {
      assert.equal(isMissing(new CodedError(code)), false, code);
    }
    assert.equal(isMissing(new Error("ENOENT")), false);
  });

  test("is false for anything that is no error, even with the code", () => {
    for (const thrown of ["ENOENT", { code: "ENOENT" }, null, undefined, 2]) {
      assert.equal(isMissing(thrown), false);
    }
  });
});

describe("namesIn", () => {
  test("lists what is in a folder, in order, and nothing for a folder that is not there", async () => {
    await withTempFolder("build-file", async (folder) => {
      const at = pathToFileURL(`${folder}/`);
      assert.deepEqual(await namesIn(at), []);
      for (const name of ["b.txt", "a.txt", "c/inner.txt"]) {
        await writeBuilt(fileIn(folder, name), "text");
      }
      assert.deepEqual(await namesIn(at), ["a.txt", "b.txt", "c"]);
      assert.deepEqual(await namesIn(new URL("no-such-folder/", at)), []);
    });
  });

  test("throws for what is there and is no folder", async () => {
    await withTempFolder("build-file", async (folder) => {
      const file = fileIn(folder, "a.txt");
      await writeBuilt(file, "text");
      await assert.rejects(
        () => namesIn(file),
        (error) => codeOf(error) === "ENOTDIR",
      );
    });
  });
});

describe("a file under its name with a fingerprint", () => {
  /** What an earlier build put into the file. */
  const older = new TextEncoder().encode("the older");

  /** What the last build puts into it. */
  const newer = new TextEncoder().encode("the newer");

  test("is written whole, and its name is told", async () => {
    await withTempFolder("build-file", async (folder) => {
      const at = pathToFileURL(`${folder}/`);
      const name = await writeFingerprinted(at, "styles.css", newer);
      assert.equal(name, fingerprintedName("styles.css", newer));
      assert.deepEqual(await readdir(folder), [name]);
      assert.equal(await readFile(fileIn(folder, name), "utf8"), "the newer");
    });
  });

  test("takes the place of what earlier builds wrote of it, and of nothing else", async () => {
    await withTempFolder("build-file", async (folder) => {
      const at = pathToFileURL(`${folder}/`);
      const others = [
        "styles.css",
        "launcher.js",
        fingerprintedName("my-styles.css", older),
        fingerprintedName("styles.js", older),
      ];
      for (const name of others) {
        await writeFile(fileIn(folder, name), "not the stylesheet");
      }
      await writeFingerprinted(at, "styles.css", older);
      await writeFingerprinted(at, "styles.css", new Uint8Array());
      const name = await writeFingerprinted(at, "styles.css", newer);
      await removeEarlier(at, "styles.css", name);
      assert.deepEqual(await namesIn(at), [...others, name].sort());
      await removeEarlier(at, "styles.css", name);
      assert.deepEqual(await namesIn(at), [...others, name].sort());
    });
  });
});
