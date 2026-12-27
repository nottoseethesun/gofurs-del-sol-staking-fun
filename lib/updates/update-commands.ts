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
import { join } from "node:path";
import { APP_PACKAGE } from "../app-name.ts";
import { isInstalled } from "../storage/app-folders.ts";

/**
 * A way to install the app: with npm, from source with git, or from the
 * download of a GitHub release.
 */
export type InstallWay = "npm" | "git" | "release";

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
 * Lists what a person types to update a copy of the app.
 *
 * @param way - How the copy was installed.
 * @param system - The system it runs on, as Node.js names it. On Linux,
 *   the folder npm installs a program in is the system's, so npm needs
 *   `sudo` there.
 * @returns The commands, in order. There are none for a release's
 *   download: the new one is downloaded by hand, and installed beside
 *   the old one.
 */
export function updateCommands(
  way: InstallWay,
  system: NodeJS.Platform,
): ReadonlyArray<string> {
  if (way === "release") {
    return [];
  }
  if (way === "git") {
    return ["git pull", "npm install"];
  }
  const install =
    `npm install --global --allow-scripts=${APP_PACKAGE} ` +
    `${APP_PACKAGE}@latest`;
  return [system === "linux" ? `sudo ${install}` : install];
}
