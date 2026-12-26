/**
 * Types for `create-desktop-shortcuts`, which ships none: the options
 * this project gives it. `scripts/desktop-icon/index.ts` imports it.
 */

declare module "create-desktop-shortcuts" {
  /** What to make. Only the running system's part counts. */
  export interface ShortcutOptions {
    /** Hears each problem, in place of the console. */
    readonly customLogger?: (message: string, error?: unknown) => void;
    /** A desktop entry: a `.desktop` file. */
    readonly linux?: {
      /** The program to start. It must exist. */
      readonly filePath: string;
      /** What follows the program on the entry's `Exec` line, as it is. */
      readonly arguments: string;
      /** The folder the entry goes into. It must exist. */
      readonly outputPath: string;
      /** The entry's name, and its file's. */
      readonly name: string;
      /** A picture's path. */
      readonly icon: string;
      /** Whether the program runs in a terminal window. */
      readonly terminal: boolean;
    };
    /** A shortcut: a `.lnk` file. */
    readonly windows?: {
      /** The program to start. It must exist. */
      readonly filePath: string;
      /** The program's command line, after its name. */
      readonly arguments: string;
      /** The folder the shortcut goes into. It must exist. */
      readonly outputPath: string;
      /** The shortcut's name. */
      readonly name: string;
      /** The path of an `.ico` file. */
      readonly icon: string;
    };
    /** A link. */
    readonly osx?: {
      /** The file it leads to. It must exist. */
      readonly filePath: string;
      /** The folder the link goes into. It must exist. */
      readonly outputPath: string;
      /** The link's name. */
      readonly name: string;
      /** Whether it takes the place of a file of that name. */
      readonly overwrite: boolean;
    };
  }

  /**
   * Makes a shortcut. It changes the options object it is given.
   *
   * @param options - What to make.
   * @returns `false` when it could not be made. On Windows it can be
   *   `true` all the same.
   */
  export default function createDesktopShortcut(
    options: ShortcutOptions,
  ): boolean;
}
