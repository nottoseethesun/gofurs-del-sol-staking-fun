/**
 * Test helper: a folder of a test's own under the system's temp
 * directory, such as one that holds a small built page or a saved
 * logo. A test points the code under test at such a folder, never at
 * the repository.
 *
 * Each file is written through `lib/storage/build-file.ts`, the
 * project's own writer, which makes the file's folders. A file's place
 * is an address within the folder. So this helper opens no file
 * itself. The folder is made and removed by `base-temp-folder.ts`, when
 * the test's work ends, whether it passed or failed.
 *
 * @module
 */
import { pathToFileURL } from "node:url";
import { writeBuilt } from "../../lib/storage/build-file.ts";
import { withTempFolder as withBareFolder } from "./base-temp-folder.ts";

/** A folder of a test's own. */
export interface TempFolder {
  /**
   * Says where a file of the folder is, or would be.
   *
   * @param name - The file's path from the folder, with forward
   *   slashes.
   * @returns Its address.
   */
  readonly at: (name: string) => URL;
  /**
   * Writes a file in the folder, over any file already there.
   *
   * @param name - The file's path from the folder, with forward
   *   slashes.
   * @param content - Its text, or its bytes.
   * @returns Its address.
   */
  readonly write: (name: string, content: string | Uint8Array) => Promise<URL>;
}

/**
 * Makes a new, empty folder, hands it to a test's work, and removes it
 * with everything in it once the work ends.
 *
 * @param purpose - What the folder is for, which names it:
 *   `gofurs-<purpose>-`, then letters the system picks.
 * @param use - The test's work.
 * @returns What the work returned.
 */
export async function withTempFolder<T>(
  purpose: string,
  use: (folder: TempFolder) => Promise<T>,
): Promise<T> {
  return withBareFolder(purpose, async (path) => {
    const root = pathToFileURL(`${path}/`);
    const at = (name: string): URL => new URL(name, root);
    return use({
      at,
      write: async (name, content) => {
        const file = at(name);
        await writeBuilt(file, content);
        return file;
      },
    });
  });
}
