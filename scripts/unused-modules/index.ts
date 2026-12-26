/**
 * Entry point for `npm run lint:unused-modules`, part of
 * `npm run lint`. It fails when a module of the project's own code is
 * loaded by no part. Such a module is loaded only by its tests, or by
 * nothing (`unused.ts`). This file reads the repository through
 * `lib/storage/repository-files.ts`. It reads `knip.json`'s entry list
 * and `package.json`'s scripts from there. The help and the exit codes
 * are in `cli.ts`.
 *
 * @module
 */
import { fileURLToPath } from "node:url";
import { writeLine } from "../../lib/log/log-line.ts";
import { repositoryFiles } from "../../lib/storage/repository-files.ts";
import { EXIT, buildCommand } from "./cli.ts";
import { unusedModules } from "./unused.ts";

/** The repository's root directory. */
const ROOT = fileURLToPath(new URL("../../", import.meta.url));

/**
 * Reads a list of strings out of a parsed JSON value.
 *
 * @param value - The value.
 * @returns The strings; `null` when it is not such a list.
 */
function strings(value: unknown): ReadonlyArray<string> | null {
  return Array.isArray(value) && value.every((item) => typeof item === "string")
    ? value
    : null;
}

/**
 * Reads a map of strings out of a parsed JSON value.
 *
 * @param value - The value.
 * @returns The map; `null` when it is not one.
 */
function stringMap(value: unknown): Readonly<Record<string, string>> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  const entries = Object.entries(value);
  return entries.every(([, item]) => typeof item === "string")
    ? Object.fromEntries(entries)
    : null;
}

/**
 * Walks the project's code from its entry points, naming each module not
 * reached.
 *
 * @returns An {@link EXIT} code.
 */
function check(): number {
  const repository = repositoryFiles(ROOT);
  const decoder = new TextDecoder();
  const text = (file: string): string => decoder.decode(repository.read(file));
  const knip: unknown = JSON.parse(text("knip.json"));
  const pkg: unknown = JSON.parse(text("package.json"));
  const knipEntries = strings(
    typeof knip === "object" && knip !== null && "entry" in knip
      ? knip.entry
      : null,
  );
  const scripts = stringMap(
    typeof pkg === "object" && pkg !== null && "scripts" in pkg
      ? pkg.scripts
      : null,
  );
  if (knipEntries === null || scripts === null) {
    writeLine(
      "[unused-modules] knip.json's entry must be a list of globs, and " +
        "package.json's scripts a map of command lines",
    );
    return EXIT.usage;
  }
  const { checked, unused } = unusedModules({
    files: repository.list(),
    knipEntries,
    scripts,
    text,
    isFile: repository.isFile,
  });
  for (const file of unused) {
    writeLine(
      `[unused-modules] ${file}: no part of the app loads it, only tests ` +
        "or nothing. Wire it in, or delete it.",
    );
  }
  writeLine(
    `[unused-modules] ${checked.length} modules; ` +
      (unused.length === 0
        ? "the app's entry points reach every one"
        : `${unused.length} reached by no entry point`),
  );
  return unused.length === 0 ? EXIT.ok : EXIT.unused;
}

await buildCommand()
  .action(() => {
    process.exitCode = check();
  })
  .parseAsync(process.argv);
