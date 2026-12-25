/**
 * Loads an app's or a tool's settings at startup. It reports a bad
 * config file as one plain line instead of a stack trace.
 *
 * A {@link ConfigError} is the operator's to fix, in a file the message
 * names. So the trace would only hide the message. Any other error is a
 * bug, and propagates with its trace.
 *
 * @module
 */
import { formatLine } from "../log/log-line.ts";
import { ConfigError } from "./load.ts";

/**
 * Runs a settings loader, reporting a config error plainly.
 *
 * @param tag - The app's or tool's log prefix, such as `staking`.
 * @param load - Loads and validates the app's or tool's settings.
 * @param report - Prints one line; by default, to standard error,
 *   after the time, in the tag's colors.
 * @returns The settings, or `null` after the error was reported.
 * @throws Whatever `load` throws, other than a {@link ConfigError}.
 */
export function loadSettingsOrReport<T>(
  tag: string,
  load: () => T,
  report: (line: string) => void = (line) =>
    console.error(formatLine(line, new Date())),
): T | null {
  try {
    return load();
  } catch (error) {
    if (error instanceof ConfigError) {
      report(`[${tag}] ${error.message}`);
      return null;
    }
    throw error;
  }
}
