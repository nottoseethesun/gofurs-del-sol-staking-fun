/**
 * The repository's own files, as the gate's checks read them. They read
 * the files git tracks or would track, and each one's bytes. They also
 * read what a path under the repository holds.
 * `npm run lint:unused-modules`, `npm run audit:keys` and
 * `npm run test:folders-kept` read the disk through this module alone.
 * So their own modules, and their tests, read none.
 *
 * Those checks need this one module exempt from the security lint's
 * `detect-non-literal-fs-filename` (`docs/claude/CLAUDE-SECURITY.md`,
 * "Exempt files"). Every path it opens is one git lists, or one
 * under a named path. A check names that path in its code. No path
 * comes from a request or the command line. A path is given from the
 * repository's root, with forward slashes, as git lists it.
 *
 * @module
 */
import { spawnSync } from "node:child_process";
import { lstatSync, readdirSync, readFileSync, type Stats } from "node:fs";
import { join } from "node:path";

/** The longest listing git may print, in bytes. */
const MAX_LISTING_BYTES = 64 * 1024 * 1024;

/** What a check reads of the repository's files. */
export interface RepositoryFiles {
  /**
   * Lists the files git tracks or would track. Those are the files in
   * its index and those not yet added. It leaves out any git ignores,
   * and any deleted from the folder. Given paths, only the files under
   * them.
   *
   * @throws {Error} When git cannot list them.
   */
  readonly list: (paths?: ReadonlyArray<string>) => ReadonlyArray<string>;
  /** Reads a file's bytes. */
  readonly read: (file: string) => Uint8Array;
  /** Says whether a path names a file, a link not followed. */
  readonly isFile: (file: string) => boolean;
}

/** One path's state, as a snapshot compares it. */
export interface PathState {
  /** What the path names; a link is read as itself, never followed. */
  readonly kind: "file" | "folder" | "link" | "other";
  /** Its size, in bytes. */
  readonly size: number;
  /**
   * When it last changed. That means a file's content, or a folder's
   * entries. A folder's entries change when one is made, removed or
   * renamed in it.
   */
  readonly mtimeMs: number;
}

/** What a snapshot reads of a path and the folders under it. */
export interface FolderReader {
  /** A path's state; `null` when nothing is there. */
  readonly state: (path: string) => PathState | null;
  /** A folder's entries, by name. */
  readonly names: (folder: string) => ReadonlyArray<string>;
}

/**
 * Turns a path from the repository's root into one on the disk.
 *
 * @param root - The repository's root folder.
 * @param path - The path, with forward slashes.
 * @returns The path on the disk.
 */
function onDisk(root: string, path: string): string {
  return join(root, ...path.split("/"));
}

/**
 * Names what a path holds.
 *
 * @param stats - Its stats, a link not followed.
 * @returns Its kind.
 */
function kindOf(stats: Stats): PathState["kind"] {
  if (stats.isFile()) {
    return "file";
  }
  if (stats.isDirectory()) {
    return "folder";
  }
  return stats.isSymbolicLink() ? "link" : "other";
}

/** The code of the error for a path that runs through a file. */
const NOT_A_FOLDER = "ENOTDIR";

/**
 * Reads a path's state, a link not followed.
 *
 * @param location - The path on the disk.
 * @returns Its state; `null` when nothing is there.
 */
function stateOf(location: string): PathState | null {
  let stats: Stats | undefined;
  try {
    stats = lstatSync(location, { throwIfNoEntry: false });
  } catch (error) {
    /*- A path below a file names nothing: a file holds no entries. */
    if (
      error instanceof Error &&
      "code" in error &&
      error.code === NOT_A_FOLDER
    ) {
      return null;
    }
    throw error;
  }
  if (stats === undefined) {
    return null;
  }
  return { kind: kindOf(stats), size: stats.size, mtimeMs: stats.mtimeMs };
}

/**
 * Opens the repository's files.
 *
 * @param root - The repository's root folder, a git working tree.
 * @returns Its files.
 */
export function repositoryFiles(root: string): RepositoryFiles {
  const isFile = (file: string): boolean =>
    stateOf(onDisk(root, file))?.kind === "file";
  return {
    list: (paths = []) => {
      const git = spawnSync(
        "git",
        [
          "ls-files",
          "--cached",
          "--others",
          "--exclude-standard",
          "-z",
          "--",
          ...paths,
        ],
        { cwd: root, encoding: "utf8", maxBuffer: MAX_LISTING_BYTES },
      );
      if (git.error !== undefined) {
        throw git.error;
      }
      if (git.status !== 0) {
        throw new Error(`git ls-files failed: ${git.stderr.trim()}`);
      }
      return [...new Set(git.stdout.split("\0"))]
        .filter((file) => file !== "" && isFile(file))
        .sort();
    },
    read: (file) => readFileSync(onDisk(root, file)),
    isFile,
  };
}

/**
 * Opens a reader of what the paths under the repository hold.
 *
 * @param root - The repository's root folder.
 * @returns The reader.
 */
export function folderReader(root: string): FolderReader {
  return {
    state: (path) => stateOf(onDisk(root, path)),
    names: (folder) => readdirSync(onDisk(root, folder)),
  };
}
