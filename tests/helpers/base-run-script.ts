/**
 * Test helper: a few lines of TypeScript, or one of the project's own
 * programs, run in a Node process of its own. What it writes to
 * standard output and to standard error comes back as text.
 *
 * The test waits for the program without doing anything else, but for
 * `runProgramBeside` and `runScriptInGroup`: such a program can ask a
 * server that the test itself has.
 *
 * Some of the project's code writes straight to the console, and takes
 * no writer a test could pass in its place: `writeLine` in
 * `lib/log/log-line.ts` and `terminal` in `lib/log/places.ts` are such
 * code. A test reads what that code really writes from a process of its
 * own. So no test replaces `console.log` or `process.stdout`.
 *
 * @module
 */
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/** What a program wrote, and how it ended. */
export interface ScriptRun {
  /** What it wrote to standard output. */
  readonly stdout: string;
  /** What it wrote to standard error. */
  readonly stderr: string;
  /** Its exit code; `null` when a signal ended it. */
  readonly status: number | null;
}

/** The longest a program may run, in milliseconds. */
const TIMEOUT_MS = 30_000;

/**
 * A color code, as `lib/log/ansi.ts` writes one. Its first character is
 * a control character, named by its Unicode category.
 */
const COLORS = /\p{Cc}\[[0-9;]*m/gu;

/** The time a log line begins with: ISO 8601, in UTC. */
const LOG_TIME = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z/g;

/** Where a program runs, and with what settings. */
interface Surroundings {
  readonly cwd: string;
  readonly env: NodeJS.ProcessEnv;
  readonly timeout: number;
}

/**
 * Says where a program runs: at the repository's root.
 *
 * @returns Its folder, its environment, and how long it may run.
 */
function surroundings(): Surroundings {
  /*- The test runner marks its own child processes through this
      variable. The program is no test file, so it goes without. */
  const { NODE_TEST_CONTEXT: _runner, ...env } = process.env;
  return {
    cwd: fileURLToPath(new URL("../../", import.meta.url)),
    env,
    timeout: TIMEOUT_MS,
  };
}

/**
 * Runs Node with tsx loaded first, from the repository's root.
 *
 * @param args - What follows on the command line.
 * @returns What it wrote, and its exit code.
 * @throws {Error} When the process could not start, or ran too long.
 */
function runNode(args: ReadonlyArray<string>): ScriptRun {
  const run = spawnSync(process.execPath, ["--import", "tsx", ...args], {
    ...surroundings(),
    encoding: "utf8",
  });
  if (run.error !== undefined) {
    throw run.error;
  }
  return { stdout: run.stdout, stderr: run.stderr, status: run.status };
}

/**
 * Runs a script from the repository's root, as `node --import tsx`
 * runs the project's own entry points. So the script imports a module
 * by its path from the root, such as `./lib/log/log-line.ts`.
 *
 * @param script - The script's lines.
 * @param flags - Options for Node itself, such as `--expose-gc`.
 * @returns What it wrote, and its exit code.
 * @throws {Error} When the process could not start, or ran too long.
 */
export function runScript(
  script: ReadonlyArray<string>,
  flags: ReadonlyArray<string> = [],
): ScriptRun {
  return runNode([
    ...flags,
    "--input-type=module",
    "--eval",
    script.join("\n"),
  ]);
}

/**
 * Runs one of the project's own programs to its end.
 *
 * @param entry - Its entry point, from the repository's root.
 * @param args - Its options.
 * @returns What it wrote, and its exit code.
 * @throws {Error} When the process could not start, or ran too long.
 */
export function runProgram(
  entry: string,
  args: ReadonlyArray<string>,
): ScriptRun {
  return runNode([entry, ...args]);
}

/**
 * Runs Node with tsx loaded first, from the repository's root, while the
 * test itself goes on.
 *
 * @param args - What follows on the command line.
 * @param detached - Whether it gets a process group of its own.
 * @returns What it wrote, and its exit code; `null` for the code when it
 *   ran too long.
 */
async function runNodeBeside(
  args: ReadonlyArray<string>,
  detached: boolean,
): Promise<ScriptRun> {
  const program = spawn(process.execPath, ["--import", "tsx", ...args], {
    ...surroundings(),
    detached,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let [stdout, stderr] = ["", ""];
  program.stdout.setEncoding("utf8").on("data", (text: string) => {
    stdout += text;
  });
  program.stderr.setEncoding("utf8").on("data", (text: string) => {
    stderr += text;
  });
  const status = await new Promise<number | null>((resolve, reject) => {
    program.once("error", reject);
    program.once("close", resolve);
  });
  return { stdout, stderr, status };
}

/**
 * Runs one of the project's own programs to its end, while the test
 * itself goes on. So a server of the test's can answer the program.
 *
 * @param entry - Its entry point, from the repository's root.
 * @param args - Its options.
 * @returns What it wrote, and its exit code; `null` for the code when it
 *   ran too long.
 */
export async function runProgramBeside(
  entry: string,
  args: ReadonlyArray<string>,
): Promise<ScriptRun> {
  return runNodeBeside([entry, ...args], false);
}

/**
 * Runs a script as {@link runScript} does, in a process group of its own, as
 * a terminal runs a command. So the script can send itself and every program
 * that it started one signal, as Ctrl+C in a terminal does:
 * `process.kill(0, "SIGINT")`.
 *
 * @param script - The script's lines.
 * @returns What it wrote, and its exit code; `null` for the code when a
 *   signal ended it.
 */
export async function runScriptInGroup(
  script: ReadonlyArray<string>,
): Promise<ScriptRun> {
  return runNodeBeside(
    ["--input-type=module", "--eval", script.join("\n")],
    true,
  );
}

/**
 * Puts `<time>` where a log line holds the time it was written. A
 * program writes its lines at the real time, which no test knows ahead.
 * With the times out, a test compares the rest whole.
 *
 * @param text - What a program wrote.
 * @returns The text, with `<time>` for each time.
 */
export function withoutTimes(text: string): string {
  return text.replaceAll(LOG_TIME, "<time>");
}

/**
 * What a program showed in its terminal: what it wrote to standard
 * output, then what it wrote to standard error, without the times and
 * the colors.
 *
 * @param run - The program's run.
 * @returns The text.
 */
export function shownBy(run: ScriptRun): string {
  return withoutTimes(`${run.stdout}${run.stderr}`).replaceAll(COLORS, "");
}
