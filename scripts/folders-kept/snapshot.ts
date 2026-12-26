/**
 * What a path under the repository holds, for
 * `npm run test:folders-kept`. That command fails when the tests change
 * what no test may (`index.ts`). A path's snapshot holds each file's
 * size and modification time. It also holds each folder's own
 * modification time. That time moves when an entry is made, removed or
 * renamed in the folder. It moves even for an entry that came and went.
 * A file written and put back is caught by its modification time.
 *
 * A symbolic link is read as itself, never followed. An entry can be
 * left out of the comparison by name.
 *
 * @module
 */
import type { FolderReader } from "../../lib/storage/repository-files.ts";

/**
 * What a path held. Each entry's path within it maps to what was read
 * of the entry. `.` stands for the path itself.
 */
export type Snapshot = Readonly<Record<string, string>>;

/**
 * Reads what a path holds.
 *
 * @param path - A file or a folder, from the repository's root.
 * @param skip - Entries left out, by their paths within `path`.
 * @param reader - Reads the disk.
 * @returns The snapshot; empty when nothing is there.
 */
export function snapshot(
  path: string,
  skip: ReadonlyArray<string>,
  reader: FolderReader,
): Snapshot {
  const held: Record<string, string> = {};
  const walk = (at: string, within: string): void => {
    const state = reader.state(at);
    if (state === null) {
      return;
    }
    if (state.kind !== "folder") {
      held[within] = `${state.kind}, ${state.size} bytes, ${state.mtimeMs}`;
      return;
    }
    held[within] = `folder, ${state.mtimeMs}`;
    for (const name of [...reader.names(at)].sort()) {
      const inner = within === "." ? name : `${within}/${name}`;
      if (!skip.includes(inner)) {
        walk(`${at}/${name}`, inner);
      }
    }
  };
  walk(path, ".");
  return held;
}

/**
 * Says how a path changed between two snapshots, in words. It names
 * each entry made, removed or written. It also names each folder in
 * which an entry was made or removed. It names the folder even when the
 * entry came and went. The lines are sorted, since a folder lists its
 * entries in no set order.
 *
 * @param label - The path, as the words name it.
 * @param before - Its snapshot before.
 * @param after - Its snapshot after.
 * @returns One line per change; none when nothing changed.
 */
export function changes(
  label: string,
  before: Snapshot,
  after: Snapshot,
): Array<string> {
  const named = (key: string): string =>
    key === "." ? label : `${label}/${key}`;
  const found: Array<string> = [];
  for (const key of Object.keys(after)) {
    if (!Object.hasOwn(before, key)) {
      found.push(`${named(key)} was created`);
    }
  }
  for (const [key, was] of Object.entries(before)) {
    const now = Object.hasOwn(after, key) ? after[key] : undefined;
    if (now === undefined) {
      found.push(`${named(key)} was removed`);
    } else if (now !== was) {
      found.push(
        was.startsWith("folder")
          ? `${named(key)}: an entry was made or removed in it`
          : `${named(key)} was written`,
      );
    }
  }
  return found.sort();
}
