/**
 * A file the app keeps its own data in while it runs: read whole, and
 * written whole or not at all, for its owner's eyes only.
 *
 * What a person sets in the app is kept in such a file
 * (`lib/config/saved-settings.ts`). It can hold a key to an rpc
 * service, so only the account that runs the app may read it, and a
 * folder the write makes is that account's alone too (`owner-only.ts`).
 *
 * A write goes to a temporary file beside the file's place first. That
 * file is flushed to the disk, and is then renamed into place. So a
 * crash leaves the old file or the new one, whole, and never half of
 * one or an empty one. Each write has a temporary file of its own, so
 * two writes at once never mix: the last rename stands.
 *
 * @module
 */
import { randomUUID } from "node:crypto";
import { mkdir, open, readFile, rename, rm } from "node:fs/promises";
import { sep } from "node:path";
import { pathToFileURL } from "node:url";
import { isMissing } from "./build-file.ts";
import { OWNER_FILE, OWNER_FOLDER } from "./owner-only.ts";

/** A text file, read and written whole. */
export interface TextFile {
  /** The file's text; `null` when there is no file yet. */
  readonly read: () => Promise<string | null>;
  /** Replaces the file, whole or not at all. */
  readonly write: (text: string) => Promise<void>;
}

/**
 * The address of a folder of the app's data files.
 *
 * @param folder - The folder, as a path.
 * @returns Its address, which ends with a slash.
 */
export function dataFolder(folder: string): URL {
  return pathToFileURL(`${folder}${sep}`);
}

/**
 * Opens a data file.
 *
 * @param file - Its place, chosen by the caller; never from a request.
 *   Its folder is made by the first write.
 * @returns Its reader and its writer.
 */
export function dataFile(file: URL): TextFile {
  return {
    read: async () => {
      try {
        return await readFile(file, "utf8");
      } catch (error) {
        if (isMissing(error)) {
          return null;
        }
        throw error;
      }
    },
    write: async (text) => {
      await mkdir(new URL(".", file), { recursive: true, mode: OWNER_FOLDER });
      const temporary = new URL(`${file.href}.${randomUUID()}.tmp`);
      try {
        const handle = await open(temporary, "wx", OWNER_FILE);
        try {
          await handle.writeFile(text);
          await handle.sync();
        } finally {
          await handle.close();
        }
        await rename(temporary, file);
      } catch (error) {
        await rm(temporary, { force: true });
        throw error;
      }
    },
  };
}
