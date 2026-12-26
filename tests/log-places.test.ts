/**
 * Tests of what every part of the app logs through (`lib/log/log.ts`)
 * and of the places a log is kept (`lib/log/places.ts`): each level, the
 * lines that are written only when asked for, the terminal's two
 * outputs, and the two kinds of file.
 *
 * What the terminal is given is read from a process of its own. The
 * files are stand-ins that keep their text in memory.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { LogFile } from "../lib/log/log-file.ts";
import { createLog, throughLog, type LogEntry } from "../lib/log/log.ts";
import { errorsIn, everyLineIn } from "../lib/log/places.ts";
import { levelsInto, type KeptLine } from "./helpers/base-log.ts";
import { runScript, shownBy, withoutTimes } from "./helpers/base-run-script.ts";

/** The time each line of these tests is written at. */
const TIME = new Date("2026-12-26T06:00:00.000Z");

/** That time, as a line begins with it. */
const STAMP = "2026-12-26T06:00:00.000Z";

/**
 * Makes a log whose only place keeps the entries.
 *
 * @param verbose - Whether the small steps are written.
 * @returns The log, and what it wrote.
 */
function kept(verbose?: boolean) {
  const entries: Array<LogEntry> = [];
  const log = createLog({
    places: [(entry) => entries.push(entry)],
    now: () => TIME,
    ...(verbose === undefined ? {} : { verbose }),
  });
  return { log, entries };
}

/**
 * Makes a stand-in for a log's file.
 *
 * @returns The file, and the text it was given.
 */
function fakeFile(): {
  readonly file: LogFile;
  readonly text: () => string;
} {
  let text = "";
  return {
    file: {
      path: "/nowhere/app.log",
      append: (more) => {
        text += more;
      },
      clear: () => {
        text = "";
      },
    },
    text: () => text,
  };
}

describe("a log", () => {
  test("hands each line on with its level and its time", () => {
    const { log, entries } = kept();
    log.info("[a] done");
    log.warn("[a] slow");
    log.error("[a] ended");
    assert.deepEqual(entries, [
      { level: "info", line: "[a] done", time: TIME, trace: null },
      { level: "warn", line: "[a] slow", time: TIME, trace: null },
      { level: "error", line: "[a] ended", time: TIME, trace: null },
    ]);
  });

  test("keeps the stack of what was thrown, and of what caused it", () => {
    const { log, entries } = kept();
    const cause = new TypeError("no such field");
    const thrown = new Error("unreadable", { cause });
    log.error("[a] could not read: unreadable", thrown);
    assert.equal(
      entries[0]?.trace,
      `${thrown.stack ?? ""}\ncaused by: ${cause.stack ?? ""}`,
    );
  });

  test("cuts a web address after its host, where a person's key can stand", () => {
    const { log, entries } = kept();
    for (const [address, shown] of [
      ["https://rpc.example/?api-key=hidden", "https://rpc.example/…"],
      ["https://rpc.example/v2/hidden", "https://rpc.example/…"],
      ["https://rpc.example?key=hidden", "https://rpc.example/…"],
      ["https://rpc.example#hidden", "https://rpc.example/…"],
      ["WSS://rpc.example:8900/hidden", "WSS://rpc.example:8900/…"],
      ["https://me:hidden@rpc.example/", "https://rpc.example"],
      ["https://hidden@rpc.example", "https://rpc.example"],
      ["http://127.0.0.1:4747", "http://127.0.0.1:4747"],
      ["http://[::1]:4747/", "http://[::1]:4747"],
      ["file:///srv/app/index.ts", "file:///srv/app/index.ts"],
    ]) {
      log.info(`[a] asked ${address} twice`);
      assert.equal(entries.at(-1)?.line, `[a] asked ${shown} twice`);
    }
    log.warn(
      '[a] {"url":"https://one.example/k1","next":"http://two.example"}',
    );
    assert.equal(
      entries.at(-1)?.line,
      '[a] {"url":"https://one.example/…","next":"http://two.example"}',
    );
  });

  test("cuts the addresses in a stack too", () => {
    const { log, entries } = kept();
    const cause = new TypeError("fetch https://rpc.example/v2/hidden");
    log.error("[a] ended", new Error("no answer", { cause }));
    const trace = entries[0]?.trace ?? "";
    assert.ok(trace.includes("TypeError: fetch https://rpc.example/…"), trace);
    assert.equal(trace.includes("hidden"), false);
  });

  test("leaves an address of the page that logs whole, and no other", () => {
    const entries: Array<LogEntry> = [];
    const own = "http://127.0.0.1:4747";
    const log = createLog({ places: [(entry) => entries.push(entry)], own });
    const others = [
      "https://127.0.0.1:4747",
      "http://127.0.0.1:47470",
      "http://a@127.0.0.1:4747",
    ];
    log.error(`[a] ${own}/app.js:1:2`, `at ${own}/app.js:1:2`);
    for (const other of others) {
      log.info(`[a] ${other}/app.js:1:2`);
    }
    assert.deepEqual(
      entries.map(({ line, trace }) => [line, trace]),
      [
        [`[a] ${own}/app.js:1:2`, `at ${own}/app.js:1:2`],
        ["[a] https://127.0.0.1:4747/…", null],
        ["[a] http://127.0.0.1:47470/…", null],
        ["[a] http://127.0.0.1:4747/…", null],
      ],
    );
  });

  test("writes the small steps only for the person who asked for them", () => {
    for (const asked of [undefined, false]) {
      const { log, entries } = kept(asked);
      log.verbose("[a] one request");
      assert.deepEqual(entries, [], String(asked));
    }
    const { log, entries } = kept(true);
    log.verbose("[a] one request");
    assert.deepEqual(entries, [
      { level: "verbose", line: "[a] one request", time: TIME, trace: null },
    ]);
  });

  test("gives every place the same entry, in order", () => {
    const heard: Array<readonly [string, LogEntry]> = [];
    const log = createLog({
      places: [
        (entry) => heard.push(["first", entry]),
        (entry) => heard.push(["second", entry]),
      ],
    });
    log.info("[a] done");
    assert.deepEqual(
      heard.map(([place]) => place),
      ["first", "second"],
    );
    assert.equal(heard[0]?.[1], heard[1]?.[1]);
  });

  test("with no clock of its own, takes the computer's time for each line", () => {
    const before = Date.now();
    const times: Array<number> = [];
    createLog({ places: [({ time }) => times.push(time.getTime())] }).info("a");
    const [at = 0] = times;
    assert.ok(at >= before && at <= Date.now());
  });
});

describe("a log written through another", () => {
  test("changes each line on its way, at its own level, and keeps what was thrown", () => {
    const lines: Array<KeptLine> = [];
    const log = throughLog(levelsInto(lines), (line) => `history: ${line}`);
    const thrown = new Error("no");
    log.info("one");
    log.warn("two");
    log.error("three", thrown);
    log.verbose("four");
    assert.deepEqual(lines, [
      { level: "info", line: "history: one" },
      { level: "warn", line: "history: two" },
      { level: "error", line: "history: three", thrown },
      { level: "verbose", line: "history: four" },
    ]);
  });

  test("leaves out a line that the change says is not to be written", () => {
    const lines: Array<KeptLine> = [];
    const log = throughLog(levelsInto(lines), (line) =>
      line === "again" ? null : line,
    );
    for (const write of [log.info, log.warn, log.error, log.verbose]) {
      write("again");
    }
    log.info("new");
    assert.deepEqual(lines, [{ level: "info", line: "new" }]);
  });
});

describe("the terminal", () => {
  test("shows trouble on standard error, and the rest on standard output", () => {
    const run = runScript([
      'import { terminalLog } from "./lib/log/places.ts";',
      "const log = terminalLog();",
      'log.info("[a] done");',
      'log.warn("[a] slow");',
      'log.error("[a] ended", "no stack");',
      'log.verbose("[a] one request");',
      'log.info("[a] still here");',
    ]);
    assert.equal(run.status, 0);
    assert.equal(
      withoutTimes(run.stdout),
      "<time> [a] done\n<time> [a] still here\n",
    );
    assert.equal(
      shownBy({ ...run, stdout: "" }),
      "<time> [a] WARN slow\n<time> [a] ERROR ended\n    no stack\n",
    );
  });
});

describe("the files", () => {
  test("the one for every line has each on a line of its own, without colors", () => {
    const { file, text } = fakeFile();
    const log = createLog({ places: [everyLineIn(file)], now: () => TIME });
    log.info("[rpc] using PublicNode");
    log.warn("[rpc] PublicNode: unreachable");
    log.error("[http] an internal error: no", "no stack");
    assert.equal(
      text(),
      `${STAMP} [rpc] using PublicNode\n` +
        `${STAMP} [rpc] WARN PublicNode: unreachable\n` +
        `${STAMP} [http] ERROR an internal error: no\n    no stack\n`,
    );
  });

  test("the one for the errors has nothing else, and sets each apart", () => {
    const { file, text } = fakeFile();
    const log = createLog({ places: [errorsIn(file)], now: () => TIME });
    log.info("[rpc] using PublicNode");
    log.warn("[rpc] PublicNode: unreachable");
    assert.equal(text(), "");
    log.error("[http] one", "its stack");
    log.error("[http] another");
    assert.equal(
      text(),
      `\n\n\n\n${STAMP} [http] ERROR one\n    its stack\n` +
        `\n\n\n\n${STAMP} [http] ERROR another\n`,
    );
  });
});
