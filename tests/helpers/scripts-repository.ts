/**
 * Test helper: the repository's own files, read as the gate's checks
 * read them, through `lib/storage/repository-files.ts`. A test that
 * holds the repository to a rule reads what the rule is about here:
 * `package.json`'s scripts, `knip.json`'s entry list, a model under
 * `spec/`, a page's source. Nothing is written, and no entry point is
 * loaded: a file is read as text.
 *
 * @module
 */
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import {
  folderReader,
  repositoryFiles,
} from "../../lib/storage/repository-files.ts";

/**
 * Names the repository's root folder.
 *
 * @returns Its path on the disk.
 */
export function repositoryRoot(): string {
  return fileURLToPath(new URL("../../", import.meta.url));
}

/**
 * Reads one of the repository's files as text.
 *
 * @param file - The file, from the root, with forward slashes.
 * @returns Its text.
 * @throws When the file is not there.
 */
export function repositoryText(file: string): string {
  return new TextDecoder().decode(repositoryFiles(repositoryRoot()).read(file));
}

/**
 * Lists the files git tracks or would track, as the gate's checks list
 * them.
 *
 * @returns Each file, from the root, sorted.
 */
export function repositoryList(): ReadonlyArray<string> {
  return repositoryFiles(repositoryRoot()).list();
}

/**
 * Lists a folder's entries.
 *
 * @param folder - The folder, from the root.
 * @returns Each entry's name, sorted.
 */
export function folderNames(folder: string): ReadonlyArray<string> {
  return [...folderReader(repositoryRoot()).names(folder)].sort();
}

/**
 * Reads a JSON file of the repository as an object.
 *
 * @param file - The file, from the root.
 * @returns Its keys and values.
 */
export function repositoryJson(
  file: string,
): Readonly<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(repositoryText(file));
  assert.ok(
    typeof parsed === "object" && parsed !== null && !Array.isArray(parsed),
    `${file} holds a JSON object`,
  );
  return Object.fromEntries(Object.entries(parsed));
}

/**
 * Reads one field of `package.json`.
 *
 * @param name - The field, such as `bin` or `files`.
 * @returns Its value, as parsed; `undefined` when it is not there.
 */
export function packageField(name: string): unknown {
  return repositoryJson("package.json")[name];
}

/**
 * Reads `package.json`'s scripts.
 *
 * @returns Each script's command line, by its name.
 */
export function npmScripts(): Readonly<Record<string, string>> {
  const { scripts } = repositoryJson("package.json");
  assert.ok(typeof scripts === "object" && scripts !== null);
  const found: Record<string, string> = {};
  for (const [name, script] of Object.entries(scripts)) {
    assert.ok(typeof script === "string", `the script ${name} is a text`);
    found[name] = script;
  }
  return found;
}

/**
 * Reads `knip.json`'s entry list.
 *
 * @returns Each glob.
 */
export function knipEntries(): ReadonlyArray<string> {
  const { entry } = repositoryJson("knip.json");
  assert.ok(Array.isArray(entry), "knip.json's entry is a list");
  return entry.map((glob: unknown) => {
    assert.ok(typeof glob === "string", "each entry is a glob");
    return glob;
  });
}
