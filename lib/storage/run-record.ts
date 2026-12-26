/**
 * The record of the copy of an app that runs: a small file that says
 * which process it is, where it listens, and since when.
 *
 * An app that runs once at a time makes the file as it begins, and
 * removes it as its process ends. So a later start of the app finds the
 * copy that runs, whatever port that one has
 * (`lib/launcher/one-copy.ts`).
 *
 * - **A record alone proves nothing.** A process that is killed
 *   outright runs no code at its end, and leaves its record behind. So
 *   whoever reads a record asks the address it names.
 * - **Made in one step, and only where there is none.** Of two starts
 *   at one moment, one makes the file, and the other finds it.
 * - **Removed by what it says.** A copy removes a record only while the
 *   file still says what it said. So it never removes the record of a
 *   copy that took its place.
 * - **Read with care.** What does not read as a record is none. The
 *   address is always one of this computer's own, since a person's
 *   browser is sent there.
 *
 * Every call is done when it returns. A process that ends can wait for
 * nothing more.
 *
 * @module
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { BIND_HOSTS } from "../config/schema.ts";
import type { ServerSettings } from "../config/settings.ts";
import { hasCode } from "../error-message.ts";
import { OWNER_FILE, OWNER_FOLDER } from "./owner-only.ts";

/** The copy of an app that runs, and where it listens. */
export interface RunRecord extends ServerSettings {
  /** Its process, by the system's number for it. */
  readonly pid: number;
  /** When it began: ISO 8601, in UTC. */
  readonly since: string;
}

/** What a record's file holds. */
export interface FoundRecord {
  /** The file's text, by which one record is told from another. */
  readonly text: string;
  /** What it says; `null` when it does not read as a record. */
  readonly record: RunRecord | null;
}

/** The file of a record. */
export interface RunRecordFile {
  /** Where it is. */
  readonly path: string;
  /** Reads it; `null` when there is none. */
  readonly read: () => FoundRecord | null;
  /**
   * Makes it, unless there is one. Returns the text it then has, or
   * `null` when there was one.
   */
  readonly create: (record: RunRecord) => string | null;
  /** Removes it, while it still has this text. */
  readonly remove: (text: string) => void;
}

/** The name of the record's file. */
export const RUN_RECORD_FILE = "running.json";

/** The keys of a record. Text with any other key is none. */
const KEYS = "host,pid,port,since";

/** The highest port there is. */
const LAST_PORT = 65_535;

/**
 * Tells whether a value is a whole number from 1 to a highest one.
 *
 * @param value - Any value.
 * @param highest - The highest number it may be.
 * @returns Whether it is.
 */
function isCount(value: unknown, highest: number): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= highest
  );
}

/**
 * Tells whether a value is a time as a record writes one.
 *
 * @param value - Any value.
 * @returns Whether it is ISO 8601 text, in UTC, to the millisecond.
 */
function isTime(value: unknown): value is string {
  if (typeof value !== "string") {
    return false;
  }
  const time = new Date(value);
  return !Number.isNaN(time.getTime()) && time.toISOString() === value;
}

/**
 * Reads the text of a record's file.
 *
 * @param text - The text.
 * @returns The record; `null` when the text is none.
 */
export function recordOf(text: string): RunRecord | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (
    typeof value !== "object" ||
    value === null ||
    Object.keys(value).sort().join(",") !== KEYS
  ) {
    return null;
  }
  const { pid, host, port, since } = value as Readonly<Record<string, unknown>>;
  return isCount(pid, Number.MAX_SAFE_INTEGER) &&
    typeof host === "string" &&
    BIND_HOSTS.has(host) &&
    isCount(port, LAST_PORT) &&
    isTime(since)
    ? { pid, host, port, since }
    : null;
}

/**
 * Opens the file of a record. Nothing is made until a copy of the app
 * is recorded.
 *
 * @param path - Where it is, as a whole path. Its folder is made when
 *   it is needed.
 * @returns The file. Each of its calls throws what the system says when
 *   the file cannot be used.
 */
export function runRecordFile(path: string): RunRecordFile {
  const read = (): FoundRecord | null => {
    try {
      const text = readFileSync(path, "utf8");
      return { text, record: recordOf(text) };
    } catch (error) {
      if (hasCode(error, "ENOENT")) {
        return null;
      }
      throw error;
    }
  };
  return {
    path,
    read,
    create: (record) => {
      const text = `${JSON.stringify(record)}\n`;
      mkdirSync(dirname(path), { recursive: true, mode: OWNER_FOLDER });
      try {
        /*- The flag has the system refuse where there is a file. */
        writeFileSync(path, text, { flag: "wx", mode: OWNER_FILE });
        return text;
      } catch (error) {
        if (hasCode(error, "EEXIST")) {
          return null;
        }
        throw error;
      }
    },
    remove: (text) => {
      if (read()?.text === text) {
        rmSync(path, { force: true });
      }
    },
  };
}
