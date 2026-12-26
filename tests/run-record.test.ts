/**
 * Tests of the record of the copy of the app that runs
 * (`lib/storage/run-record.ts`): what reads as a record and what does
 * not, that it is made only where there is none, and that it is removed
 * only while it still says what it said.
 *
 * Each test works in a folder of its own
 * (`tests/helpers/base-temp-folder.ts`).
 *
 * @module
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, test } from "node:test";
import {
  RUN_RECORD_FILE,
  recordOf,
  runRecordFile,
  type RunRecord,
} from "../lib/storage/run-record.ts";
import {
  modeOf,
  namesIn,
  putFolder,
  putText,
  textAt,
} from "./helpers/base-disk.ts";
import { withTempFolder } from "./helpers/base-temp-folder.ts";

/** A copy that runs. */
const RECORD: RunRecord = {
  pid: 1234,
  host: "127.0.0.1",
  port: 4747,
  since: "2026-12-26T08:00:00.000Z",
};

/** The record's text, as its file has it. */
const TEXT =
  '{"pid":1234,"host":"127.0.0.1","port":4747,' +
  '"since":"2026-12-26T08:00:00.000Z"}\n';

describe("the text of a record", () => {
  test("reads as the copy it names", () => {
    assert.deepEqual(recordOf(TEXT), RECORD);
    for (const host of ["127.0.0.1", "::1", "localhost"]) {
      assert.equal(recordOf(JSON.stringify({ ...RECORD, host }))?.host, host);
    }
  });

  test("is no record when it is cut short, or is no object", () => {
    for (const text of ["", "\n", TEXT.slice(0, 30), "null", "[]", "4747"]) {
      assert.equal(recordOf(text), null, text);
    }
  });

  test("is no record with a key more or a key less", () => {
    assert.equal(recordOf(JSON.stringify({ ...RECORD, version: "1" })), null);
    for (const key of Object.keys(RECORD)) {
      const less = Object.entries(RECORD).filter(([name]) => name !== key);
      assert.equal(
        recordOf(JSON.stringify(Object.fromEntries(less))),
        null,
        key,
      );
    }
  });

  test("is no record with a value that no copy of the app would write", () => {
    const wrong: ReadonlyArray<Readonly<Record<string, unknown>>> = [
      { pid: 0 },
      { pid: -7 },
      { pid: 1.5 },
      { pid: "1234" },
      { port: 0 },
      { port: 65_536 },
      { port: "4747" },
      { since: "today" },
      { since: "2026-12-26" },
      { since: 1_798_272_000_000 },
    ];
    for (const change of wrong) {
      const text = JSON.stringify({ ...RECORD, ...change });
      assert.equal(recordOf(text), null, text);
    }
  });

  test("is no record when it names another computer: a browser is sent there", () => {
    for (const host of ["192.168.0.7", "gofurs.example", "0.0.0.0", "", 7]) {
      const text = JSON.stringify({ ...RECORD, host });
      assert.equal(recordOf(text), null, text);
    }
  });
});

describe("the file of a record", () => {
  test("is not there until a copy is recorded", async () => {
    await withTempFolder("run-record", async (folder) => {
      const file = runRecordFile(join(folder, "data", RUN_RECORD_FILE));
      assert.equal(file.read(), null);
      file.remove(TEXT);
      assert.deepEqual(await namesIn(folder), []);
    });
  });

  test("holds the copy that was recorded, for its owner's eyes only", async () => {
    await withTempFolder("run-record", async (folder) => {
      const data = join(folder, "data");
      const path = join(data, RUN_RECORD_FILE);
      const file = runRecordFile(path);
      assert.equal(file.path, path);
      assert.equal(file.create(RECORD), TEXT);
      assert.equal(await textAt(path), TEXT);
      assert.deepEqual(file.read(), { text: TEXT, record: RECORD });
      assert.equal(await modeOf(path), 0o600);
      assert.equal(await modeOf(data), 0o700);
    });
  });

  test("is made only where there is none: the second of two copies gets nothing", async () => {
    await withTempFolder("run-record", async (folder) => {
      const path = join(folder, RUN_RECORD_FILE);
      const [first, second] = [runRecordFile(path), runRecordFile(path)];
      assert.equal(first.create(RECORD), TEXT);
      assert.equal(second.create({ ...RECORD, pid: 5678 }), null);
      assert.deepEqual(second.read()?.record, RECORD);
    });
  });

  test("is removed only while it still says what it said", async () => {
    await withTempFolder("run-record", async (folder) => {
      const file = runRecordFile(join(folder, RUN_RECORD_FILE));
      const other = file.create({ ...RECORD, pid: 5678 });
      file.remove(TEXT);
      assert.equal(file.read()?.record?.pid, 5678);
      file.remove(other ?? "");
      assert.deepEqual(await namesIn(folder), []);
    });
  });

  test("that was damaged gives its text, and no record", async () => {
    await withTempFolder("run-record", async (folder) => {
      const path = join(folder, RUN_RECORD_FILE);
      await putText(path, '{"pid":12');
      const file = runRecordFile(path);
      assert.deepEqual(file.read(), { text: '{"pid":12', record: null });
      file.remove('{"pid":12');
      assert.deepEqual(await namesIn(folder), []);
    });
  });

  test("that cannot be used throws what the system says", async () => {
    await withTempFolder("run-record", async (folder) => {
      const inTheWay = join(folder, RUN_RECORD_FILE);
      await putFolder(inTheWay);
      assert.throws(() => runRecordFile(inTheWay).read(), /EISDIR/);
      const below = runRecordFile(join(folder, "a-file", RUN_RECORD_FILE));
      await putText(join(folder, "a-file"), "in the way");
      assert.throws(() => below.create(RECORD), /ENOTDIR|EEXIST/);
    });
  });
});
