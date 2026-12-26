/**
 * Tests of a program whose lines are lost (`lib/shutdown.ts`), each in a
 * process of its own. When whatever took its lines is gone, as with a
 * closed window, it shuts down in order. When the disk that takes them
 * is full, it goes on.
 *
 * @module
 */
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { closeSync, existsSync, openSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { exitCodeFor } from "../lib/shutdown.ts";
import { textAt } from "./helpers/base-disk.ts";
import { withTempFolder } from "./helpers/base-temp-folder.ts";

/** The device whose disk is always full; Linux alone has it. */
const FULL = "/dev/full";

/**
 * Writes a line every few milliseconds, until it is asked to stop. Its
 * log goes to the file it is given.
 */
const PROGRAM = [
  'import { appendFileSync } from "node:fs";',
  'import { exitCodeFor, watchForShutdown } from "./lib/shutdown.ts";',
  "const kept = (line) => appendFileSync(process.argv[1], `${line}\\n`);",
  "const log = { info: kept, warn: kept, error: kept, verbose: kept };",
  'const timer = setInterval(() => console.log("a line"), 5);',
  "watchForShutdown((signal) => {",
  "  setTimeout(() => {",
  "    clearInterval(timer);",
  '    kept("done in order");',
  "    process.exitCode = exitCodeFor(signal);",
  "  }, 100);",
  '}, log, "trial");',
];

/** Has the program end by itself after a while. */
const ENDS = [
  "setTimeout(() => {",
  '  kept("still here");',
  "  clearInterval(timer);",
  "}, 100);",
];

/**
 * Starts a program from the repository's root.
 *
 * @param lines - The program's text.
 * @param kept - The file its log goes to.
 * @param output - Where the lines it writes go: a pipe, or an open file.
 * @returns The program.
 */
function started(
  lines: ReadonlyArray<string>,
  kept: string,
  output: "pipe" | number,
): ChildProcess {
  const { NODE_TEST_CONTEXT: _runner, ...env } = process.env;
  const script = lines.join("\n");
  return spawn(
    process.execPath,
    ["--import", "tsx", "--input-type=module", "--eval", script, kept],
    {
      cwd: fileURLToPath(new URL("../", import.meta.url)),
      env,
      stdio: ["ignore", output, output],
    },
  );
}

describe("a program whose lines are lost", () => {
  test("shuts down in order once nothing takes them any more", async () => {
    await withTempFolder("shutdown", async (folder) => {
      const kept = join(folder, "kept.txt");
      const program = started(PROGRAM, kept, "pipe");
      const { stdout, stderr } = program;
      assert.ok(stdout !== null && stderr !== null);
      let complaint = "";
      stderr.setEncoding("utf8").on("data", (text: string) => {
        complaint += text;
      });
      const ended = once(program, "exit");
      await once(stdout, "data");
      stdout.destroy();
      assert.deepEqual(await ended, [exitCodeFor("SIGHUP"), null]);
      assert.equal(complaint, "");
      assert.equal(
        await textAt(kept),
        "[trial] the window was closed: shutting down.\ndone in order\n",
      );
    });
  });

  test(
    "goes on when the disk that takes them is full, with one warning",
    { skip: !existsSync(FULL) },
    async () => {
      await withTempFolder("shutdown", async (folder) => {
        const kept = join(folder, "kept.txt");
        const full = openSync(FULL, "w");
        const program = started([...PROGRAM, ...ENDS], kept, full);
        closeSync(full);
        assert.deepEqual(await once(program, "exit"), [0, null]);
        assert.match(
          await textAt(kept),
          /^\[trial\] a line for the window was lost: ENOSPC: [^\n]*\. The program goes on\.\nstill here\n$/,
        );
      });
    },
  );
});
