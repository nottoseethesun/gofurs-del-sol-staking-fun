/**
 * Makes the app's icon on a person's desktop: finds the desktop, has
 * `create-desktop-shortcuts` make the file (`shortcut.ts`), and checks
 * that it is there.
 *
 * On Linux the same file also goes where the applications menu looks,
 * since some desktops show no icons on the desktop itself. Such a
 * system also asks a person before it runs a new desktop file, unless
 * the file is marked as trusted. So the one on the desktop is marked. An
 * icon that the menu cannot have is still one on the desktop.
 *
 * Either folder may be a link to another, as tools that keep a person's
 * settings in one place make them. The package takes no link for a
 * folder, so it is given the folder that the link leads to.
 *
 * On macOS the icon leads to a small program file, which this module
 * writes into the folder the system gives the account for the app's
 * data. The file is given the app's picture. A desktop icon that leads
 * to it shows the same.
 *
 * An account with no desktop folder gets no icon: a server, say, or a
 * Linux inside Windows. Nothing is made then, and the reason is said.
 *
 * @module
 */
import { posix, win32 } from "node:path";
import type { ShortcutOptions } from "create-desktop-shortcuts";
import { messageOf } from "../error-message.ts";
import { UserError } from "../user-error.ts";
import {
  commandFile,
  linuxShortcut,
  macShortcut,
  windowsShortcut,
  type DesktopIcon,
} from "./shortcut.ts";

/** What this module needs of the computer. */
export interface IconHost {
  /** The system, as Node names it. */
  readonly system: NodeJS.Platform;
  /** The person's home folder. */
  readonly home: string;
  /** Where a Linux account keeps its programs' data. */
  readonly dataHome: string;
  /**
   * The folder that every copy of the app in this account shares, for
   * the program file of macOS (`lib/storage/app-folders.ts`).
   */
  readonly programs: string;
  /** Runs a tool of the system; its output, or `null` when it failed. */
  readonly run: (
    tool: string,
    args: ReadonlyArray<string>,
  ) => Promise<string | null>;
  /**
   * The folder at a path: the one a link there leads to, or the path
   * itself. `null` when there is none.
   */
  readonly folderAt: (path: string) => Promise<string | null>;
  /** Whether there is a file at a path. */
  readonly isThere: (path: string) => Promise<boolean>;
  /** Makes a folder, with those it is in. */
  readonly makeFolder: (path: string) => Promise<void>;
  /** Writes a program file that everyone may run. */
  readonly writeProgram: (path: string, text: string) => Promise<void>;
  /** `create-desktop-shortcuts` itself. */
  readonly create: (options: ShortcutOptions) => boolean;
}

/** What was made. */
export interface MadeIcon {
  /** Each file, the one on the desktop first. */
  readonly files: ReadonlyArray<string>;
  /**
   * Why the applications menu has no icon, in a sentence for the
   * person; `null` when it has one, or the system has no such place.
   */
  readonly noMenu: string | null;
}

/** Why no icon was made, in a sentence for the person. */
export class IconError extends UserError {
  override readonly name: string = "IconError";
}

/**
 * How each system is asked for the desktop's folder. Windows is told to
 * answer in UTF-8, so that every letter of a person's name is kept.
 */
const ASK_FOR_DESKTOP: Readonly<
  Partial<Record<NodeJS.Platform, readonly [string, ReadonlyArray<string>]>>
> = {
  linux: ["xdg-user-dir", ["DESKTOP"]],
  win32: [
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      "[Console]::OutputEncoding = [Text.Encoding]::UTF8; " +
        "[Environment]::GetFolderPath('Desktop')",
    ],
  ],
};

/** Gives a file a picture of its own on macOS: `<picture> <file>`. */
const SET_PICTURE =
  "function run([picture, file]) { " +
  'ObjC.import("AppKit"); ' +
  "const image = $.NSImage.alloc.initWithContentsOfFile(picture); " +
  "return $.NSWorkspace.sharedWorkspace" +
  ".setIconForFileOptions(image, file, 0); }";

/**
 * Finds where a Linux account keeps its programs' data. The applications
 * menu looks there. The system's variable for it counts only when it
 * names a whole path, as the rule for such folders says.
 *
 * @param named - What `XDG_DATA_HOME` says; `undefined` when it is not
 *   set.
 * @param home - The person's home folder.
 * @returns The folder.
 */
export function dataHomeOf(named: string | undefined, home: string): string {
  return named !== undefined && posix.isAbsolute(named)
    ? named
    : posix.join(home, ".local", "share");
}

/** What a shell acts on inside double quotes. */
const LIVE_IN_QUOTES = /["$`\\]/;

/**
 * Finds the person's desktop folder. Its name can be in the person's
 * language, and Windows can keep it in OneDrive, so the system is asked.
 *
 * @param host - The computer.
 * @returns The folder, which is no link.
 * @throws {IconError} When there is none.
 */
async function desktopFolder(host: IconHost): Promise<string> {
  const { system, home, run, folderAt } = host;
  const paths = system === "win32" ? win32 : posix;
  const question = ASK_FOR_DESKTOP[system];
  const told = question === undefined ? null : await run(...question);
  const named =
    told === null || told === "" ? paths.join(home, "Desktop") : told;
  /*- A Linux account without a desktop folder is told its home. */
  const folder =
    paths.relative(home, named) === "" ? null : await folderAt(named);
  if (folder === null) {
    throw new IconError("this account has no desktop folder.");
  }
  return folder;
}

/**
 * Has the package make one file, and checks that it is there: on
 * Windows the package cannot tell.
 *
 * @param host - The computer.
 * @param options - What the package is told.
 * @param file - The file it makes.
 * @returns The file.
 * @throws {IconError} When it is not there, with what the package said.
 */
async function made(
  host: IconHost,
  options: ShortcutOptions,
  file: string,
): Promise<string> {
  const said: Array<string> = [];
  const done = host.create({
    ...options,
    customLogger: (message) => {
      said.push(message.replaceAll(/\s+/g, " ").trim());
    },
  });
  if (!done || !(await host.isThere(file))) {
    throw new IconError(
      `${file} could not be made.${said.map((text) => ` ${text}`).join("")}`,
    );
  }
  return file;
}

/**
 * Makes the desktop entry on the desktop, and in the applications menu.
 *
 * @param icon - The icon.
 * @param desktop - The desktop's folder.
 * @param host - The computer.
 * @returns The files made, and what kept the menu from its own.
 */
async function makeOnLinux(
  icon: DesktopIcon,
  desktop: string,
  host: IconHost,
): Promise<MadeIcon> {
  const entryIn = async (folder: string): Promise<string> =>
    made(
      host,
      linuxShortcut(icon, folder),
      posix.join(folder, `${icon.name}.desktop`),
    );
  const shown = await entryIn(desktop);
  /*- A desktop that cannot be told asks the person once instead. */
  await host.run("gio", ["set", shown, "metadata::trusted", "true"]);
  const menu = posix.join(host.dataHome, "applications");
  try {
    await host.makeFolder(menu);
    const listed = await entryIn((await host.folderAt(menu)) ?? menu);
    return { files: [shown, listed], noMenu: null };
  } catch (error) {
    return { files: [shown], noMenu: messageOf(error) };
  }
}

/**
 * Writes the program file, and makes the link to it on the desktop.
 *
 * @param icon - The icon.
 * @param desktop - The desktop's folder.
 * @param host - The computer.
 * @returns The files made: the link and the program file.
 * @throws {IconError} When a path cannot be handed to the package,
 *   which writes it into a command for a shell.
 */
async function makeOnMac(
  icon: DesktopIcon,
  desktop: string,
  host: IconHost,
): Promise<Array<string>> {
  const program = posix.join(host.programs, `${icon.name}.command`);
  const link = posix.join(desktop, icon.name);
  for (const path of [program, link]) {
    if (LIVE_IN_QUOTES.test(path)) {
      throw new IconError(`a link cannot be made for the path ${path}.`);
    }
  }
  await host.writeProgram(program, commandFile(icon));
  /*- Without its picture the icon works all the same. */
  await host.run("osascript", [
    "-l",
    "JavaScript",
    "-e",
    SET_PICTURE,
    icon.picture,
    program,
  ]);
  return [await made(host, macShortcut(icon, program, desktop), link), program];
}

/**
 * Makes the icon, in place of one made before.
 *
 * @param icon - The icon.
 * @param host - The computer.
 * @returns What was made.
 * @throws {IconError} When none can be made, with the reason.
 */
export async function makeIcon(
  icon: DesktopIcon,
  host: IconHost,
): Promise<MadeIcon> {
  const { system } = host;
  if (system !== "linux" && system !== "darwin" && system !== "win32") {
    throw new IconError(`no icon is known for the system ${system}.`);
  }
  const desktop = await desktopFolder(host);
  if (system === "linux") {
    return makeOnLinux(icon, desktop, host);
  }
  if (system === "darwin") {
    return { files: await makeOnMac(icon, desktop, host), noMenu: null };
  }
  const file = await made(
    host,
    windowsShortcut(icon, desktop),
    win32.join(desktop, `${icon.name}.lnk`),
  );
  return { files: [file], noMenu: null };
}
