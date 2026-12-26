/**
 * Tests of a log kept in a file (`lib/log/log-file.ts`): what is
 * written is there at once, for its owner's eyes only; a file that
 * would grow past its size is put aside; and a file that cannot be
 * written stops nothing.
 *
 * Each test works in a folder of its own
 * (`tests/helpers/base-temp-folder.ts`), never in a log of the
 * person's.
 *
 * @module
 */
import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { describe, test } from "node:test";
import { logFile, olderPath, type LogFile } from "../lib/log/log-file.ts";
import {
  modeOf,
  namesIn,
  putFolder,
  putText,
  textAt,
} from "./helpers/base-disk.ts";
import { withTempFolder } from "./helpers/base-temp-folder.ts";

/** More than any test writes. */
const ROOMY = 10_000;

/**
 * Opens a log's file, and keeps each problem that it tells of.
 *
 * @param path - Where the file is.
 * @param maxBytes - The most it may take.
 * @returns The file, and the problems' messages.
 */
function opened(
  path: string,
  maxBytes = ROOMY,
): { readonly file: LogFile; readonly problems: Array<string> } {
  const problems: Array<string> = [];
  const file = logFile({
    path,
    maxBytes,
    onProblem: (error) => {
      problems.push(error instanceof Error ? error.message : String(error));
    },
  });
  return { file, problems };
}

describe("a log's file", () => {
  test("is made with its folder by the first text, and by nothing before", async () => {
    await withTempFolder("log-file", async (folder) => {
      const path = join(folder, "deep", "er", "app.log");
      const { file, problems } = opened(path);
      assert.equal(file.path, path);
      assert.deepEqual(await namesIn(folder), []);
      file.append("one\n");
      assert.equal(await textAt(path), "one\n");
      assert.deepEqual(problems, []);
    });
  });

  test("may be read by its owner alone, and so may the folder made for it", async () => {
    await withTempFolder("log-file", async (folder) => {
      const path = join(folder, "logs", "app.log");
      opened(path).file.append("one\n");
      if (process.platform !== "win32") {
        assert.equal(await modeOf(path), 0o600);
        assert.equal(await modeOf(join(folder, "logs")), 0o700);
      }
    });
  });

  test("is added to, also by the next run and by a second copy of the app", async () => {
    await withTempFolder("log-file", async (folder) => {
      const path = join(folder, "app.log");
      await putText(path, "from an earlier run\n");
      const first = opened(path).file;
      const second = opened(path).file;
      first.append("one\n");
      second.append("two\n");
      first.append("three\n");
      assert.equal(
        await textAt(path),
        "from an earlier run\none\ntwo\nthree\n",
      );
    });
  });

  test("that someone deletes is begun anew by the next text", async () => {
    await withTempFolder("log-file", async (folder) => {
      const path = join(folder, "logs", "app.log");
      const { file, problems } = opened(path);
      file.append("one\n");
      await rm(join(folder, "logs"), { recursive: true });
      file.append("two\n");
      assert.equal(await textAt(path), "two\n");
      assert.deepEqual(problems, []);
    });
  });
});

describe("a log's size", () => {
  test("names the older file beside the log, with old before its ending", () => {
    assert.equal(
      olderPath(join("logs", "app.log")),
      join("logs", "app.old.log"),
    );
    assert.equal(olderPath("a.b.log"), "a.b.old.log");
    assert.equal(olderPath(join("logs", "plain")), join("logs", "plain.old"));
  });

  test("may be reached, and is not passed: the file is put aside first", async () => {
    await withTempFolder("log-file", async (folder) => {
      const path = join(folder, "app.log");
      const { file } = opened(path, 8);
      file.append("1234\n");
      file.append("67\n");
      assert.equal(await textAt(path), "1234\n67\n");
      file.append("9\n");
      assert.equal(await textAt(path), "9\n");
      assert.equal(await textAt(olderPath(path)), "1234\n67\n");
    });
  });

  test("counts the bytes, not the letters", async () => {
    await withTempFolder("log-file", async (folder) => {
      const path = join(folder, "app.log");
      const { file } = opened(path, 6);
      file.append("abc\n");
      file.append("◎");
      assert.equal(await textAt(path), "◎");
    });
  });

  test("keeps one older file alone, so the log takes twice its size at most", async () => {
    await withTempFolder("log-file", async (folder) => {
      const path = join(folder, "app.log");
      const { file } = opened(path, 4);
      for (const text of ["1\n", "2\n", "3\n", "4\n", "5\n"]) {
        file.append(text);
      }
      assert.deepEqual(await namesIn(folder), ["app.log", "app.old.log"]);
      assert.equal(await textAt(olderPath(path)), "3\n4\n");
      assert.equal(await textAt(path), "5\n");
    });
  });

  test("does not cut a text that is longer than all of it", async () => {
    await withTempFolder("log-file", async (folder) => {
      const path = join(folder, "app.log");
      const { file } = opened(path, 4);
      file.append("a long stack\n");
      assert.equal(await textAt(path), "a long stack\n");
      file.append("1\n");
      assert.equal(await textAt(path), "1\n");
    });
  });
});

describe("clearing a log", () => {
  test("deletes the file and its older one, and the next text begins it", async () => {
    await withTempFolder("log-file", async (folder) => {
      const path = join(folder, "app.log");
      const { file, problems } = opened(path, 4);
      file.append("1\n2\n");
      file.append("3\n");
      file.clear();
      assert.deepEqual(await namesIn(folder), []);
      file.append("4\n");
      assert.equal(await textAt(path), "4\n");
      assert.deepEqual(problems, []);
    });
  });

  test("that was never written is no problem, and makes nothing", async () => {
    await withTempFolder("log-file", async (folder) => {
      const { file, problems } = opened(join(folder, "logs", "app.log"));
      file.clear();
      assert.deepEqual(await namesIn(folder), []);
      assert.deepEqual(problems, []);
    });
  });
});

describe("a log's file that cannot be written", () => {
  test("is told of once, and never thrown", async () => {
    await withTempFolder("log-file", async (folder) => {
      const blocked = join(folder, "a-file");
      await putText(blocked, "in the way");
      const { file, problems } = opened(join(blocked, "app.log"));
      file.append("one\n");
      file.append("two\n");
      file.clear();
      assert.equal(problems.length, 1, problems.join("\n"));
    });
  });

  test("is written again once that works, and a later problem is told anew", async () => {
    await withTempFolder("log-file", async (folder) => {
      const path = join(folder, "logs", "app.log");
      await putText(join(folder, "logs"), "in the way");
      const { file, problems } = opened(path);
      file.append("lost\n");
      assert.equal(problems.length, 1);
      await rm(join(folder, "logs"));
      file.append("kept\n");
      assert.equal(await textAt(path), "kept\n");
      await rm(path);
      await putFolder(path);
      file.append("lost too\n");
      assert.equal(problems.length, 2);
    });
  });
});
