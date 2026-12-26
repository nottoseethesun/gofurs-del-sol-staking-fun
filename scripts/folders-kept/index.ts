/**
 * Entry point for `npm run test:folders-kept`, which `npm run check`
 * runs in place of `npm run test`. It runs the tests, held to leave
 * `config/` as they found it. See docs/claude/CLAUDE-TESTING.md,
 * "Production File Protection".
 *
 * A test that writes one of the paths can fail another test reading it.
 * A moment's write is enough. Outside the gate, such a test would also
 * leave the owner's own overrides changed. A reading of the tests'
 * sources cannot see every way a test can write. So this command
 * compares what the paths hold before the tests and after them
 * (`snapshot.ts`). The tests run through `npm run test:coverage`, which
 * also fails when they run too little of the code. The paths kept, the
 * help and the exit codes are in `cli.ts`.
 *
 * @module
 */
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { writeLine } from "../../lib/log/log-line.ts";
import { folderReader } from "../../lib/storage/repository-files.ts";
import { EXIT, KEPT, TESTS, buildCommand } from "./cli.ts";
import { changes, snapshot } from "./snapshot.ts";

/** The repository's root directory. */
const ROOT = fileURLToPath(new URL("../../", import.meta.url));

/**
 * Runs the tests between two snapshots of the kept paths, naming each
 * change.
 *
 * @returns An {@link EXIT} code.
 */
function check(): number {
  const reader = folderReader(ROOT);
  const before = KEPT.map(({ path, skip }) => snapshot(path, skip, reader));
  const tests = spawnSync("npm", ["run", TESTS], {
    cwd: ROOT,
    stdio: "inherit",
  });
  const changed = KEPT.flatMap(({ path, skip }, index) =>
    changes(path, before[index] ?? {}, snapshot(path, skip, reader)),
  );
  for (const line of changed) {
    writeLine(`[folders-kept] ${line}`);
  }
  writeLine(
    changed.length === 0
      ? "[folders-kept] config/ holds what it held before the tests"
      : "[folders-kept] the tests changed what no test may: a test points " +
          "the code at a temp folder of its own instead " +
          "(docs/claude/CLAUDE-TESTING.md)",
  );
  if (tests.error !== undefined || tests.status !== 0) {
    return EXIT.failed;
  }
  return changed.length === 0 ? EXIT.ok : EXIT.changed;
}

await buildCommand()
  .action(() => {
    process.exitCode = check();
  })
  .parseAsync(process.argv);
