/**
 * A log kept in a file, which stays within a size of its own.
 *
 * Each piece of text is with the system before {@link LogFile.append}
 * returns. So a program that crashes a moment later has lost none of
 * it, and that is when its log is needed most. The file is opened anew
 * for each piece. A person may delete it at any time, and two copies of
 * a program may share it: the next piece still lands in the file of
 * that name. A log grows by a few lines a minute, so this costs
 * nothing.
 *
 * A file that would grow past its size is renamed first, to the same
 * name with `.old` in it. An older file of that name goes. So the log
 * never takes more than twice its size, and always holds the newest
 * lines.
 *
 * A log is no reason for a program to stop. A file that cannot be
 * written is told of once, and tried again with the next piece.
 *
 * Only the account that runs the program may read the file, since it
 * can name a person's wallets (`lib/storage/owner-only.ts`).
 *
 * @module
 */
import {
  appendFileSync,
  mkdirSync,
  renameSync,
  rmSync,
  statSync,
} from "node:fs";
import { dirname, format, parse } from "node:path";
import { OWNER_FILE, OWNER_FOLDER } from "../storage/owner-only.ts";

/** A log's file. */
export interface LogFile {
  /** Where it is. */
  readonly path: string;
  /** Adds text at its end. */
  readonly append: (text: string) => void;
  /** Deletes it, and its older file. The next text begins it anew. */
  readonly clear: () => void;
}

/** What a log's file goes by. */
export interface LogFileOptions {
  /** Where it is, as a whole path. Its folder is made when needed. */
  readonly path: string;
  /** The most bytes it may take. */
  readonly maxBytes: number;
  /**
   * Hears that the file could not be written, with the reason. It is
   * told again only after the file could be written in between.
   */
  readonly onProblem: (error: unknown) => void;
}

/**
 * Names the file that keeps a log's older lines.
 *
 * @param path - The log's path, such as `logs/app.log`.
 * @returns The path beside it, such as `logs/app.old.log`.
 */
export function olderPath(path: string): string {
  const { dir, name, ext } = parse(path);
  return format({ dir, name: `${name}.old`, ext });
}

/**
 * Opens a log's file. Nothing is made until there is something to keep.
 *
 * @param options - Its path, its size, and who hears of a problem.
 * @returns The file.
 */
export function logFile(options: LogFileOptions): LogFile {
  const { path, maxBytes, onProblem } = options;
  let failing = false;
  const attempt = (work: () => void): void => {
    try {
      work();
      failing = false;
    } catch (error) {
      if (!failing) {
        failing = true;
        onProblem(error);
      }
    }
  };
  return {
    path,
    append: (text) => {
      attempt(() => {
        const size = statSync(path, { throwIfNoEntry: false })?.size ?? null;
        if (size === null) {
          mkdirSync(dirname(path), { recursive: true, mode: OWNER_FOLDER });
        } else if (size > 0 && size + Buffer.byteLength(text) > maxBytes) {
          renameSync(path, olderPath(path));
        }
        appendFileSync(path, text, { mode: OWNER_FILE });
      });
    },
    clear: () => {
      attempt(() => {
        for (const file of [olderPath(path), path]) {
          rmSync(file, { force: true });
        }
      });
    },
  };
}
