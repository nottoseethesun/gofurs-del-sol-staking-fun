/**
 * Test helper: a folder of a test's own, under the system's temp
 * directory, with a few files in it. A test of a tool that reads the
 * disk points the tool at such a folder, never at the repository.
 *
 * A file is written through `lib/storage/build-file.ts`, the project's
 * own writer, which makes the file's folders. The folder is listed
 * through `lib/storage/repository-files.ts`, the project's own reader.
 * So this helper opens no file itself. The test removes the folder when
 * it is done, whether it passed or failed.
 *
 * @module
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { writeBuilt } from "../../lib/storage/build-file.ts";
import {
  folderReader,
  type FolderReader,
} from "../../lib/storage/repository-files.ts";

/** A folder of a test's own. */
export interface TempFolder {
  /** Where it is on the disk. */
  readonly path: string;
  /**
   * Writes a file in it, over any file already there. The path is from
   * the folder, with forward slashes.
   */
  readonly write: (file: string, text: string) => Promise<void>;
  /** Removes a file, or a folder and everything in it. */
  readonly remove: (file: string) => Promise<void>;
  /** Lists every file in it, each from the folder, sorted. */
  readonly files: () => ReadonlyArray<string>;
  /** Removes the folder itself, and everything in it. */
  readonly dispose: () => Promise<void>;
}

/**
 * Lists the files under a folder, at any depth.
 *
 * @param reader - Reads the disk under a root folder.
 * @param folder - The folder, from that root; `.` for the root itself.
 * @returns Each file, from the root, with forward slashes.
 */
function filesUnder(reader: FolderReader, folder: string): Array<string> {
  return reader.names(folder).flatMap((name) => {
    const path = folder === "." ? name : `${folder}/${name}`;
    return reader.state(path)?.kind === "folder"
      ? filesUnder(reader, path)
      : [path];
  });
}

/**
 * Makes a new, empty folder under the system's temp directory.
 *
 * @param purpose - What the folder is for, which names it:
 *   `gofurs-<purpose>-`, then letters the system picks.
 * @returns The folder.
 */
export async function tempFolder(purpose: string): Promise<TempFolder> {
  const path = await mkdtemp(join(tmpdir(), `gofurs-${purpose}-`));
  const within = (file: string): string => join(path, ...file.split("/"));
  return {
    path,
    write: (file, text) => writeBuilt(pathToFileURL(within(file)), text),
    remove: (file) => rm(within(file), { recursive: true, force: true }),
    files: () => filesUnder(folderReader(path), ".").sort(),
    dispose: () => rm(path, { recursive: true, force: true }),
  };
}
