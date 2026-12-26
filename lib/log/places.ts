/**
 * The places a log is kept: the terminal, a file that has every line,
 * and a file that has the errors alone.
 *
 * The terminal shows each line in its category's colors. What went
 * wrong goes to standard error, and the rest to standard output. The
 * files hold the same lines without a color, so that any program can
 * read and search them.
 *
 * In the file of errors, four empty lines stand before each entry. So
 * no entry is overlooked, and the newest is easy to find.
 *
 * @module
 */
import { formatEntry, plainEntry } from "./log-line.ts";
import type { LogFile } from "./log-file.ts";
import { createLog, type Log, type LogEntry, type LogPlace } from "./log.ts";

/** What sets the entries of the file of errors apart. */
const GAP = "\n\n\n\n";

/**
 * Shows an entry in the terminal.
 *
 * @param entry - The entry.
 */
export function terminal(entry: LogEntry): void {
  const text = formatEntry(entry);
  if (entry.level === "error") {
    console.error(text);
  } else if (entry.level === "warn") {
    console.warn(text);
  } else {
    console.log(text);
  }
}

/**
 * Keeps every entry in a file.
 *
 * @param file - The file.
 * @returns The place.
 */
export function everyLineIn(file: LogFile): LogPlace {
  return (entry) => {
    file.append(`${plainEntry(entry)}\n`);
  };
}

/**
 * Keeps the errors in a file, and nothing else.
 *
 * @param file - The file.
 * @returns The place.
 */
export function errorsIn(file: LogFile): LogPlace {
  return (entry) => {
    if (entry.level === "error") {
      file.append(`${GAP}${plainEntry(entry)}\n`);
    }
  };
}

/**
 * The log of a tool that runs to its end and keeps no file: its lines
 * are for the person who started it.
 *
 * @returns A log that shows its lines in the terminal alone.
 */
export function terminalLog(): Log {
  return createLog({ places: [terminal] });
}
