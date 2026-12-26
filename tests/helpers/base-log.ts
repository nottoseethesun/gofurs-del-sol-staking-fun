/**
 * Logs for the tests. A module logs through the {@link Log} it is given.
 * A test gives it one that keeps the lines, or one that drops them, so
 * nothing is printed and no file is written.
 *
 * @module
 */
import type { Log, LogLevel } from "../../lib/log/log.ts";

/** A line, as a test's log keeps it. */
export interface KeptLine {
  readonly level: LogLevel;
  readonly line: string;
  /** What was thrown, for an `error` that was given it. */
  readonly thrown?: unknown;
}

/**
 * Makes a log that keeps each line with its level, the `verbose` lines
 * among them.
 *
 * @param kept - Where the lines go.
 * @returns The log.
 */
export function levelsInto(kept: Array<KeptLine>): Log {
  return {
    info: (line) => {
      kept.push({ level: "info", line });
    },
    warn: (line) => {
      kept.push({ level: "warn", line });
    },
    error: (line, thrown) => {
      kept.push(
        thrown === undefined
          ? { level: "error", line }
          : { level: "error", line, thrown },
      );
    },
    verbose: (line) => {
      kept.push({ level: "verbose", line });
    },
  };
}

/**
 * Makes a log that keeps the text of each line, as the app writes it
 * unless it is asked for every small step: the `verbose` lines are
 * dropped.
 *
 * @param lines - Where the lines go.
 * @param trouble - Where the lines that tell of trouble go as well,
 *   those of `warn` and `error`.
 * @returns The log.
 */
export function logInto(
  lines: Array<string>,
  trouble: Array<string> = [],
): Log {
  const told = (line: string): void => {
    lines.push(line);
    trouble.push(line);
  };
  return {
    info: (line) => {
      lines.push(line);
    },
    warn: told,
    error: told,
    verbose: () => undefined,
  };
}

/**
 * Makes a log that drops every line.
 *
 * @returns The log.
 */
export function noLog(): Log {
  return logInto([]);
}
