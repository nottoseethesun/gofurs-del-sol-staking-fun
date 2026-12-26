/**
 * Test helper: a look at the disk itself. A test of a module that writes
 * files reads here what the module left there, since a module's own
 * reader cannot vouch for its writer. It also puts here what the module
 * is to find.
 *
 * Every path is one the test made up, in a folder of its own under the
 * system's temp directory (`base-temp-folder.ts`,
 * `scripts-temp-folder.ts`), or a constant place in the repository, which
 * is only read. The helper opens such a path so that no test has to: it
 * is exempt from the security lint's rule on paths
 * (`eslint-security.config.ts`), and they are not.
 *
 * @module
 */
import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";

/**
 * Reads a file's bytes.
 *
 * @param file - The file.
 * @returns Its bytes.
 */
export async function bytesAt(file: string | URL): Promise<Buffer> {
  return readFile(file);
}

/**
 * Reads a text file.
 *
 * @param file - The file.
 * @returns Its text.
 */
export async function textAt(file: string): Promise<string> {
  return readFile(file, "utf8");
}

/**
 * Lists what is in a folder.
 *
 * @param folder - The folder.
 * @returns Each name in it, sorted.
 */
export async function namesIn(folder: string): Promise<Array<string>> {
  return (await readdir(folder)).sort();
}

/**
 * Reads who may do what with a file or a folder.
 *
 * @param path - The file or the folder.
 * @returns Its mode, the last nine bits.
 */
export async function modeOf(path: string): Promise<number> {
  return (await stat(path)).mode & 0o777;
}

/**
 * Writes a text file, over any file already there.
 *
 * @param file - The file, in a folder that is there.
 * @param text - Its text.
 * @param mode - Who may do what with it, when it is new.
 */
export async function putText(
  file: string,
  text: string,
  mode = 0o644,
): Promise<void> {
  await writeFile(file, text, { mode });
}

/**
 * Makes a folder, in one that is there.
 *
 * @param folder - The folder.
 */
export async function putFolder(folder: string): Promise<void> {
  await mkdir(folder);
}
