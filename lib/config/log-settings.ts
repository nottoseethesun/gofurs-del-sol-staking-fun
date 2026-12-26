/**
 * The settings of the app's two logs: `config/defaults/logging.json`,
 * with this machine's override merged, checked and typed.
 *
 * The file names the logs, and says how large each may grow. The folder
 * they are in depends on how the app came to the computer
 * (`lib/storage/app-folders.ts`). So a name in the file is a name alone,
 * without a folder.
 *
 * @module
 */
import type { SchemaObject } from "ajv/dist/2020.js";
import type { ReadConfigText } from "./load.ts";
import {
  BOOLEAN,
  invalidValue,
  loadChecked,
  strictObject,
  whole,
} from "./schema.ts";

/** The settings of the app's logs. */
export interface LogSettings {
  /** Whether every line is also kept in a file. */
  readonly enabled: boolean;
  /** The name of that file. */
  readonly file: string;
  /** The name of the file that holds the errors alone. */
  readonly errorFile: string;
  /** The most bytes either file may take. */
  readonly maxBytes: number;
}

/** A file's name, without a folder. */
const FILE_NAME: SchemaObject = {
  type: "string",
  maxLength: 100,
  pattern: "^[A-Za-z0-9][A-Za-z0-9._-]*$",
  description:
    "a file's name, of letters, digits, dots, dashes and underscores, " +
    "without a folder",
};

/**
 * `logging.json`'s schema.
 *
 * @returns The schema.
 */
export function loggingFileSchema(): SchemaObject {
  return strictObject({
    enabled: BOOLEAN,
    file: FILE_NAME,
    errorFile: FILE_NAME,
    maxMegabytes: whole(1, 1_024),
  });
}

/**
 * Loads the settings of the app's logs.
 *
 * @param read - Reads a config file's text.
 * @returns The settings.
 * @throws {ConfigError} When `logging.json` breaks its schema, or gives
 *   both logs one name.
 */
export function loadLogSettings(read: ReadConfigText): LogSettings {
  const file = loadChecked<{
    readonly enabled: boolean;
    readonly file: string;
    readonly errorFile: string;
    readonly maxMegabytes: number;
  }>("logging.json", loggingFileSchema(), read);
  if (file.file.toLowerCase() === file.errorFile.toLowerCase()) {
    throw invalidValue(
      "logging.json",
      "errorFile",
      `must differ from "file": both are ${JSON.stringify(file.errorFile)}`,
    );
  }
  return {
    enabled: file.enabled,
    file: file.file,
    errorFile: file.errorFile,
    maxBytes: file.maxMegabytes * 1_048_576,
  };
}
