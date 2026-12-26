/**
 * Test helper: runs a `commander` command that a test built, and keeps
 * what it wrote and the exit it asked for. The tests of the tools under
 * `scripts/` share it.
 *
 * A command that prints its help, or refuses an argument, ends the
 * program. That would end the test run too. So the command is told to
 * throw where it would exit, and to write into a text the test reads.
 * Its help is wrapped at a fixed width and without colors. So what a
 * test reads is the same in a terminal as in a pipe.
 *
 * @module
 */
import { CommanderError, type Command } from "commander";

/** How one run of a command ended. */
export interface CommandRun {
  /** What it wrote to stdout: its help. */
  readonly stdout: string;
  /** What it wrote to stderr: what is wrong with its arguments. */
  readonly stderr: string;
  /** The exit code it asked for; `null` when it ran to its end. */
  readonly exitCode: number | null;
}

/** The width a command's help is wrapped at, in columns. */
const HELP_WIDTH = 80;

/**
 * Runs a command on an argument list.
 *
 * @param command - A fresh command, as its `buildCommand` declares it.
 * @param args - The arguments, after the command's name.
 * @returns What it wrote, and the exit code it asked for.
 * @throws Whatever the command's own action throws.
 */
export async function runCommand(
  command: Command,
  args: ReadonlyArray<string>,
): Promise<CommandRun> {
  const written = { stdout: "", stderr: "" };
  command.exitOverride().configureOutput({
    writeOut: (text) => {
      written.stdout += text;
    },
    writeErr: (text) => {
      written.stderr += text;
    },
    getOutHelpWidth: () => HELP_WIDTH,
    getErrHelpWidth: () => HELP_WIDTH,
    getOutHasColors: () => false,
    getErrHasColors: () => false,
  });
  try {
    await command.parseAsync(["node", command.name(), ...args]);
  } catch (error) {
    if (!(error instanceof CommanderError)) {
      throw error;
    }
    return { ...written, exitCode: error.exitCode };
  }
  return { ...written, exitCode: null };
}

/**
 * Reads a text with each run of spaces and line breaks as one space. A
 * command's help is wrapped, so a phrase can stand across two lines.
 *
 * @param text - The text.
 * @returns The text on one line.
 */
export function onOneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}
