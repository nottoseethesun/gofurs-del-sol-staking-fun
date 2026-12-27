/**
 * What `create-desktop-shortcuts` is told, for a program that runs in a
 * terminal window, on each system it knows.
 *
 * | System  | What the icon is                                              |
 * | ------- | ------------------------------------------------------------- |
 * | Linux   | A desktop entry, a `.desktop` file                            |
 * | macOS   | A link to a `.command` file, which macOS runs in Terminal     |
 * | Windows | A shortcut, a `.lnk` file                                     |
 *
 * The package writes what it is given into each file as it is. So this
 * module writes each word the way the file that holds it needs it.
 *
 * @module
 */
import type { ShortcutOptions } from "create-desktop-shortcuts";
import type { IconStart } from "./starts.ts";

/** An icon to make: its name, what it starts, and its picture. */
export interface DesktopIcon extends IconStart {
  /** The picture's path: a PNG file, or an ICO file on Windows. */
  readonly picture: string;
}

/**
 * The program a desktop entry names. The package writes its path with
 * nothing escaped, and `env` needs nothing. It starts what follows it.
 */
const ENV = "/usr/bin/env";

/**
 * Writes a word of a desktop entry's `Exec` line. In double quotes, a
 * backslash stands before each quote, backtick, dollar sign and
 * backslash. The line as a whole reads a backslash too, so each one is
 * written twice. A percent sign, which would begin a field, is doubled.
 *
 * @param word - The word, such as a path.
 * @returns The word, quoted.
 */
export function execWord(word: string): string {
  const escaped = word
    .replace(/["`$\\]/g, "\\$&")
    .replaceAll("\\", "\\\\")
    .replaceAll("%", "%%");
  return `"${escaped}"`;
}

/**
 * Writes a word for `sh`: in single quotes, where only a single quote
 * has a meaning.
 *
 * @param word - The word.
 * @returns The word, quoted.
 */
export function shellWord(word: string): string {
  return `'${word.replaceAll("'", "'\\''")}'`;
}

/**
 * Describes a desktop entry for Linux.
 *
 * @param icon - The icon.
 * @param folder - The folder the entry goes into.
 * @returns What the package is told.
 */
export function linuxShortcut(
  icon: DesktopIcon,
  folder: string,
): ShortcutOptions {
  return {
    linux: {
      filePath: ENV,
      arguments: icon.command.map(execWord).join(" "),
      outputPath: folder,
      name: icon.name,
      icon: icon.picture,
      terminal: true,
    },
  };
}

/**
 * Describes a shortcut for Windows. A path there holds no double quote,
 * so quotes around each word are enough.
 *
 * @param icon - The icon.
 * @param folder - The folder the shortcut goes into.
 * @returns What the package is told.
 */
export function windowsShortcut(
  icon: DesktopIcon,
  folder: string,
): ShortcutOptions {
  const [program, ...words] = icon.command;
  return {
    windows: {
      filePath: program,
      arguments: words.map((word) => `"${word}"`).join(" "),
      outputPath: folder,
      name: icon.name,
      icon: icon.picture,
    },
  };
}

/**
 * Describes a link for macOS.
 *
 * @param icon - The icon.
 * @param program - The `.command` file it leads to.
 * @param folder - The folder the link goes into.
 * @returns What the package is told.
 */
export function macShortcut(
  icon: DesktopIcon,
  program: string,
  folder: string,
): ShortcutOptions {
  return {
    osx: {
      filePath: program,
      outputPath: folder,
      name: icon.name,
      overwrite: true,
    },
  };
}

/**
 * Writes the `.command` file for macOS: a small shell script, which
 * macOS runs in a Terminal window when it is opened.
 *
 * @param icon - The icon.
 * @returns The file's text.
 */
export function commandFile(icon: DesktopIcon): string {
  return [
    "#!/bin/sh",
    `# Starts ${icon.name}, and opens it in the browser.`,
    "# The icon on the desktop leads here, and was made with this file.",
    `exec ${icon.command.map(shellWord).join(" ")}`,
    "",
  ].join("\n");
}
