/**
 * Entry point for `npm run spec`, the last step of `npm run check`. It
 * checks the app's SPIN models, under `spec/`. It reports each property
 * as holding, failing as known, failing anew, or not settled. It ends
 * with a summary in plain English. The summary is logged, and written
 * to the report file, over the last run's. That file is
 * `logs/spec-report.txt`.
 *
 * The checks are in `check.ts`. The models, their configurations and
 * the RAM rule are in `runs.ts`. The summary is in `summary.ts`. The
 * command itself, its help and its exit codes are in `cli.ts`. This
 * file supplies what those modules reach. That is the programs, the
 * files, the clock, and this machine's RAM. Each program is run with
 * its arguments as a list, and no shell. The log's first line states
 * the RAM's budget.
 *
 * With `--no-spin-run`, it checks nothing. It says so in one line, and
 * leaves the report. `npm run check` passes `--no-spin-run`, since the
 * models are an optional check. `--spin-run` after it, from
 * `npm run check -- --spin-run`, checks them after all.
 *
 * Ctrl+C starts no new search. In a terminal it reaches SPIN's search
 * too, which stops. A SIGTERM lets the one running finish. Either way
 * the folders are cleaned up as usual. The summary says the run was
 * stopped. A second signal quits at once.
 *
 * @module
 */
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir, totalmem } from "node:os";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readConfigText } from "../../lib/config/read-config.ts";
import { loadSpinSettings } from "../../lib/config/spin-settings.ts";
import { writeLine } from "../../lib/log/log-line.ts";
import { terminalLog } from "../../lib/log/places.ts";
import { exitCodeFor, watchForShutdown } from "../../lib/shutdown.ts";
import { checkModels } from "./check.ts";
import {
  buildCommand,
  EXIT,
  exitFor,
  NOT_RUN_LINE,
  nothingChecked,
  type SpecOptions,
} from "./cli.ts";
import { MEMORY_SHARE, MODELS, memoryBudgetMb } from "./runs.ts";
import type { Ran } from "./search.ts";
import { REPORT_FILE, REPORT_FOLDER, summaryOf, wrapped } from "./summary.ts";

/**
 * Runs a program in a folder, and waits for it to end.
 *
 * @param program - The program.
 * @param args - Its arguments, passed as they are, with no shell.
 * @param cwd - The folder it runs in.
 * @returns Its exit status, and what it wrote to stdout and stderr.
 */
function runProgram(
  program: string,
  args: ReadonlyArray<string>,
  cwd: string,
): Promise<Ran> {
  return new Promise((done) => {
    const chunks: Array<string> = [];
    const child = spawn(program, [...args], {
      cwd,
      stdio: ["ignore", "pipe", "pipe"],
    });
    child.stdout.setEncoding("utf8").on("data", (text: string) => {
      chunks.push(text);
    });
    child.stderr.setEncoding("utf8").on("data", (text: string) => {
      chunks.push(text);
    });
    child.on("error", (error) => {
      done({ status: null, output: `${program}: ${error.message}` });
    });
    child.on("close", (status) => {
      done({ status, output: chunks.join("") });
    });
  });
}

/**
 * Says how much RAM the searches may use here, and why.
 *
 * @param totalBytes - This machine's RAM.
 * @param capMb - The most any search may use, from `spin.json`.
 * @returns The log line.
 */
function ramLine(totalBytes: number, capMb: number): string {
  const mb = (value: number): string =>
    `${Math.floor(value).toLocaleString("en-US")} MB`;
  return (
    `[spec] RAM: one search at a time, each using at most ` +
    `${mb(memoryBudgetMb(totalBytes, capMb))} of RAM: the lesser of ` +
    `${MEMORY_SHARE * 100}% of this machine's ${mb(totalBytes / 1024 / 1024)}` +
    ` of RAM and ${mb(capMb)}, spin.json's cap`
  );
}

/**
 * Writes the summary to the report file, over the last run's. Each
 * paragraph is wrapped, with a blank line between them.
 *
 * @param root - The repository's root.
 * @param paragraphs - The summary.
 * @returns Where the report went, from the root.
 */
async function writeReport(
  root: string,
  paragraphs: ReadonlyArray<string>,
): Promise<string> {
  const folder = resolve(root, REPORT_FOLDER);
  await mkdir(folder, { recursive: true });
  const file = join(folder, REPORT_FILE);
  const text = paragraphs.map((p) => wrapped(p).join("\n")).join("\n\n");
  await writeFile(file, `${text}\n`, "utf8");
  return relative(root, file);
}

/**
 * Logs the summary, with a line holding only the tag `[spec]` between
 * paragraphs.
 *
 * @param paragraphs - The summary.
 */
function logSummary(paragraphs: ReadonlyArray<string>): void {
  writeLine("[spec] summary:");
  paragraphs.forEach((paragraph, index) => {
    if (index > 0) {
      writeLine("[spec]");
    }
    for (const line of wrapped(paragraph, 100)) {
      writeLine(`[spec]   ${line}`);
    }
  });
}

await buildCommand()
  .action(async (options: SpecOptions) => {
    if (options.spinRun === false) {
      writeLine(NOT_RUN_LINE);
      return;
    }
    const root = fileURLToPath(new URL("../../", import.meta.url));
    const stop: { signal: NodeJS.Signals | null } = { signal: null };
    const watch = watchForShutdown(
      (signal) => {
        stop.signal = signal;
      },
      terminalLog(),
      "spec",
    );
    try {
      const total = totalmem();
      const { memoryCapMb } = loadSpinSettings(readConfigText);
      const budgetMb = memoryBudgetMb(total, memoryCapMb);
      const started = Date.now();
      writeLine(ramLine(total, memoryCapMb));
      const { tally, outcomes, searches } = await checkModels(
        {
          run: runProgram,
          readModel: (path) => readFile(path, "utf8"),
          writeFile: (path, text) => writeFile(path, text, "utf8"),
          makeFolder: (prefix) => mkdtemp(join(tmpdir(), prefix)),
          makeSubfolder: async (path) => {
            await mkdir(path);
          },
          removeFolder: (path) => rm(path, { recursive: true, force: true }),
          specDir: join(root, "spec"),
          now: Date.now,
          stopAsked: watch.asked,
          log: writeLine,
        },
        MODELS,
        { ...options, budgetMb },
      );
      /*- A property no model declares was checked nowhere. The run
          fails, and the last run's report stays as it is. */
      const unchecked =
        stop.signal === null ? nothingChecked(options, outcomes.length) : null;
      if (unchecked !== null) {
        writeLine(unchecked);
        process.exitCode = EXIT.usage;
        return;
      }
      writeLine(
        `[spec] ${tally.holds} hold, ${tally.knownFails} fail as known, ` +
          `${tally.newFails} fail anew, ${tally.nowHold} known failures ` +
          `now hold, ${tally.mutantsFail} fail with their rule switched ` +
          `off, as they must, ${tally.mutantsHold} hold with it off, ` +
          `${tally.unsettled} not settled`,
      );
      const summary = summaryOf(
        outcomes,
        {
          ended: new Date(),
          seconds: (Date.now() - started) / 1000,
          budgetMb,
          stopped: stop.signal !== null,
        },
        searches,
      );
      logSummary(summary);
      writeLine(
        `[spec] this summary is in ${await writeReport(root, summary)}`,
      );
      process.exitCode =
        stop.signal === null ? exitFor(tally) : exitCodeFor(stop.signal);
    } finally {
      watch.dispose();
    }
  })
  .parseAsync(process.argv);
