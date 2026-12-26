/**
 * Entry point for `npm run test:coverage`, which
 * `npm run test:folders-kept` runs, and so `npm run check`. It runs the
 * tests through `npm run test`, the one place that says how, and
 * measures how much of the project's code they ran.
 *
 * V8, the engine in Node.js, notes that by itself once
 * `NODE_V8_COVERAGE` names a folder: each program the tests start
 * writes its note there. `measure.ts` works the lines out, `report.ts`
 * words them, and `cli.ts` has the floor, the help and the exit codes.
 *
 * The notes are some hundreds of megabytes. They go into `coverage/`,
 * which git ignores, and are removed at the end. A run that was
 * interrupted leaves them, and the next one removes them first.
 *
 * @module
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { writeLine } from "../../lib/log/log-line.ts";
import {
  folderReader,
  repositoryFiles,
} from "../../lib/storage/repository-files.ts";
import { COUNTED, EXIT, FLOOR, buildCommand, isCounted } from "./cli.ts";
import { measure } from "./measure.ts";
import { figuresOf, reaches, reportText, wholeText } from "./report.ts";

/** The repository's root directory: three steps up from this file. */
const ROOT = resolve(fileURLToPath(import.meta.url), "../../..");

/** Where the notes go, and the report, from the root. */
const NOTES = "coverage/raw";
const REPORT = "coverage/report.txt";

/**
 * Runs the tests, each program they start writing its note.
 *
 * @returns Whether they all passed.
 */
function testsPass(): boolean {
  const { error, status } = spawnSync("npm", ["run", "test"], {
    cwd: ROOT,
    stdio: "inherit",
    env: { ...process.env, NODE_V8_COVERAGE: join(ROOT, NOTES) },
  });
  return error === undefined && status === 0;
}

/**
 * Reads a file's text.
 *
 * @param file - Its path from the root.
 * @returns The text.
 */
function read(file: string): string {
  return Buffer.from(repositoryFiles(ROOT).read(file)).toString("utf8");
}

/**
 * Reads the notes, one at a time.
 *
 * @yields What each program noted, as V8 wrote it.
 */
function* notes(): Generator<string> {
  for (const name of folderReader(ROOT).names(NOTES)) {
    yield read(`${NOTES}/${name}`);
  }
}

/**
 * Measures what the tests ran, and writes the report.
 *
 * @returns An {@link EXIT} code.
 */
async function measured(): Promise<number> {
  const { map, cutShort } = await measure(notes(), {
    root: ROOT,
    files: repositoryFiles(ROOT).list(COUNTED).filter(isCounted),
    read,
  });
  const figures = figuresOf(map, ROOT);
  writeFileSync(join(ROOT, REPORT), reportText(figures, FLOOR));
  if (cutShort > 0) {
    writeLine(
      `[coverage] ${cutShort} programs were ended while they noted what ` +
        "they ran, so that is not counted",
    );
  }
  writeLine(`[coverage] ${wholeText(figures, FLOOR)}`);
  writeLine(`[coverage] ${REPORT} names the lines that never ran, by file`);
  return reaches(figures.lines, FLOOR) ? EXIT.ok : EXIT.low;
}

/**
 * Runs the tests and measures them, in an empty folder of notes that is
 * removed at the end.
 *
 * @returns An {@link EXIT} code.
 */
async function run(): Promise<number> {
  const folder = join(ROOT, NOTES);
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  try {
    return testsPass() ? await measured() : EXIT.failed;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

await buildCommand()
  .action(async () => {
    process.exitCode = await run();
  })
  .parseAsync(process.argv);
