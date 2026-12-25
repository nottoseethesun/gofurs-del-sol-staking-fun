/**
 * Test helper: a folder of a test's own under the system's temp
 * directory, removed when the test is done, whether it passed or
 * failed. A test that needs files on the disk works in such a folder,
 * never under the repository.
 *
 * @module
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Runs a test's work in a new, empty folder, then removes the folder
 * and everything in it.
 *
 * @param purpose - What the folder is for, which names it:
 *   `gofurs-<purpose>-`, then letters the system picks.
 * @param work - The work, given the folder's path.
 * @returns What the work returned.
 */
export async function withTempFolder<T>(
  purpose: string,
  work: (folder: string) => Promise<T>,
): Promise<T> {
  const folder = await mkdtemp(join(tmpdir(), `gofurs-${purpose}-`));
  try {
    return await work(folder);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
