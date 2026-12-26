/**
 * A file the build writes: the page's bundle, its assembled HTML, the
 * coin's logo, and the command that npm installs.
 *
 * A write goes to a temporary file beside the file's place first, and
 * is then renamed into it. So an app that is serving the page while a
 * build runs reads the old file or the new one, whole. It never reads
 * half of one. Each write has a temporary file of its own, so two
 * builds at once never mix: the last rename stands.
 *
 * The file is readable by everyone on the computer, as the rest of the
 * installed app is. An install by an administrator builds the app, and
 * an ordinary account then runs it.
 *
 * @module
 */
import { randomUUID } from "node:crypto";
import {
  chmod,
  mkdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { hasCode } from "../error-message.ts";

/** What a built file is: one to read, or a program to run as well. */
export type BuiltKind = "file" | "program";

/**
 * The mode of each kind of built file. Its owner writes it and
 * everyone reads it; a program is also run by everyone.
 */
const BUILT_MODES: Readonly<Record<BuiltKind, number>> = {
  file: 0o644,
  program: 0o755,
};

/**
 * Reports whether an error means "no such file".
 *
 * @param error - What a filesystem call threw.
 * @returns `true` for `ENOENT`.
 */
export function isMissing(error: unknown): boolean {
  return hasCode(error, "ENOENT");
}

/**
 * Reads a file's bytes.
 *
 * @param file - The file.
 * @returns Its bytes, or `null` when it does not exist.
 * @throws When it exists but cannot be read.
 */
export async function readIfPresent(
  file: URL,
): Promise<Uint8Array<ArrayBuffer> | null> {
  try {
    return new Uint8Array(await readFile(file));
  } catch (error) {
    if (isMissing(error)) {
      return null;
    }
    throw error;
  }
}

/**
 * Writes a built file, whole or not at all.
 *
 * @param file - Its place, chosen by the caller; never from a request.
 *   Its folder is made when it is missing.
 * @param content - Its text, or its bytes.
 * @param kind - What it is; a file to read when omitted.
 */
export async function writeBuilt(
  file: URL,
  content: string | Uint8Array,
  kind: BuiltKind = "file",
): Promise<void> {
  await mkdir(new URL(".", file), { recursive: true });
  const temporary = new URL(`${file.href}.${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, content, { flag: "wx" });
    await chmod(temporary, BUILT_MODES[kind]);
    await rename(temporary, file);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}
