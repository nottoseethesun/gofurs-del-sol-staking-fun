/**
 * Test helper: a few lines of TypeScript, run in a Node process of
 * their own. What the lines write to standard output and to standard
 * error comes back as text.
 *
 * Some of the project's code writes straight to the console, and takes
 * no writer a test could pass in its place: `writeLine` and `relayLine`
 * in `lib/log/log-line.ts` are such code. A test reads what that code
 * really writes from a process of its own. So no test replaces
 * `console.log` or `process.stdout`.
 *
 * @module
 */
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/** What a script wrote, and how it ended. */
export interface ScriptRun {
  /** What it wrote to standard output. */
  readonly stdout: string;
  /** What it wrote to standard error. */
  readonly stderr: string;
  /** Its exit code; `null` when a signal ended it. */
  readonly status: number | null;
}

/** The longest a script may run, in milliseconds. */
const SCRIPT_TIMEOUT_MS = 30_000;

/** The time a log line begins with: ISO 8601, in UTC. */
const LOG_TIME = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z/g;

/**
 * Runs a script from the repository's root, as `node --import tsx`
 * runs the project's own entry points. So the script imports a module
 * by its path from the root, such as `./lib/log/log-line.ts`.
 *
 * @param script - The script's lines.
 * @returns What it wrote, and its exit code.
 * @throws {Error} When the process could not start, or ran too long.
 */
export function runScript(script: ReadonlyArray<string>): ScriptRun {
  /*- The test runner marks its own child processes through this
      variable. The script is no test file, so it goes without. */
  const { NODE_TEST_CONTEXT: _runner, ...env } = process.env;
  const run = spawnSync(
    process.execPath,
    ["--import", "tsx", "--input-type=module", "--eval", script.join("\n")],
    {
      cwd: fileURLToPath(new URL("../../", import.meta.url)),
      encoding: "utf8",
      env,
      timeout: SCRIPT_TIMEOUT_MS,
    },
  );
  if (run.error !== undefined) {
    throw run.error;
  }
  return { stdout: run.stdout, stderr: run.stderr, status: run.status };
}

/**
 * Puts `<time>` where a log line holds the time it was written. A
 * script writes its lines at the real time, which no test knows ahead.
 * With the times out, a test compares the rest whole.
 *
 * @param text - What a script wrote.
 * @returns The text, with `<time>` for each time.
 */
export function withoutTimes(text: string): string {
  return text.replaceAll(LOG_TIME, "<time>");
}
