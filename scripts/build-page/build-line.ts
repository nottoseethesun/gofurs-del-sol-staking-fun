/**
 * How the log shows a file that the build wrote.
 *
 * @module
 */
import { relative } from "node:path";
import { fileURLToPath } from "node:url";
import { BUILT_FOLDER } from "../../app/staking/server/app-files.ts";

/** The project's folder. */
const PROJECT = new URL("../../", import.meta.url);

/**
 * Tells of a built file.
 *
 * @param name - Its name in the folder of the built files.
 * @param bytes - How many bytes it has.
 * @returns The line, with its path from the project's folder, such as
 *   `[build] app/staking/dist/index.html 200.4 kB`.
 */
export function buildLine(name: string, bytes: number): string {
  const file = fileURLToPath(new URL(name, BUILT_FOLDER));
  const path = relative(fileURLToPath(PROJECT), file);
  return `[build] ${path} ${(bytes / 1024).toFixed(1)} kB`;
}
