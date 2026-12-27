/**
 * The ways to install the app, and what a person types in a terminal to
 * put its latest version in the place of a copy.
 *
 * The app installs nothing by itself. Its Check for Updates dialog shows
 * these commands, and the README's "Update" and the User Manual have the
 * same.
 *
 * @module
 */
import { constants } from "node:fs";
import { dirname, join } from "node:path";
import { APP_PACKAGE } from "../app-name.ts";
import { isInstalled } from "../storage/app-folders.ts";

/**
 * A way to install the app: with npm, from source with git, or from the
 * download of a GitHub release.
 */
export type InstallWay = "npm" | "git" | "release";

/**
 * The packages whose install script the command lets npm run. The app's
 * own fetches the tokens' logos and makes the icon. The other is that of
 * esbuild, which the app needs: tsx uses it to run the server. npm warns
 * of each script that is not allowed, so the command names this one too.
 */
export const SCRIPTS_ALLOWED: ReadonlyArray<string> = [APP_PACKAGE, "esbuild"];

/**
 * Tells how a copy of the app was installed. A clone has git's own
 * folder, and an unpacked download has none.
 *
 * @param app - The app's own folder, as a path.
 * @param exists - Tells whether a path exists.
 * @returns The way.
 */
export function installWayOf(
  app: string,
  exists: (path: string) => boolean,
): InstallWay {
  if (isInstalled(app)) {
    return "npm";
  }
  return exists(join(app, ".git")) ? "git" : "release";
}

/**
 * Tells whether npm needs `sudo` to put another version in the place of
 * a copy that it installed. It does where its folder for programs is
 * the system's. With Homebrew or nvm that folder is the person's own,
 * and `sudo` would not even find npm. Windows has no `sudo`.
 *
 * @param app - The app's own folder, as a path.
 * @param system - The system it runs on, as Node.js names it.
 * @param access - Throws when this account may not use a path so, as
 *   Node's `accessSync` does.
 * @returns Whether it does.
 */
export function needsSudo(
  app: string,
  system: NodeJS.Platform,
  access: (path: string, mode: number) => void,
): boolean {
  if (system === "win32") {
    return false;
  }
  try {
    access(dirname(app), constants.W_OK);
    return false;
  } catch {
    return true;
  }
}

/**
 * Lists what a person types to update a copy of the app.
 *
 * @param way - How the copy was installed.
 * @param sudo - Whether npm needs `sudo` to replace it.
 * @returns The commands, in order. There are none for a release's
 *   download: the new one is downloaded by hand, and installed beside
 *   the old one.
 */
export function updateCommands(
  way: InstallWay,
  sudo: boolean,
): ReadonlyArray<string> {
  if (way === "release") {
    return [];
  }
  if (way === "git") {
    return ["git pull", "npm install"];
  }
  const install =
    `npm install --global --allow-scripts=${SCRIPTS_ALLOWED.join(",")} ` +
    `${APP_PACKAGE}@latest`;
  return [sudo ? `sudo ${install}` : install];
}
