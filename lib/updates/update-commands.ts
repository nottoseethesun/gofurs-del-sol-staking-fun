/**
 * The two ways to install the app, and what a person types in a terminal
 * to put its latest version in the place of a copy.
 *
 * The app installs nothing by itself. Its Check for Updates dialog shows
 * these commands, and the README's "Update" and the User Manual have the
 * same.
 *
 * @module
 */
import { APP_PACKAGE } from "../app-name.ts";

/** A way to install the app: with npm, or from source, with git. */
export type InstallWay = "npm" | "git";

/**
 * Lists what a person types to update a copy of the app.
 *
 * @param way - How the copy was installed.
 * @param system - The system it runs on, as Node.js names it. On Linux,
 *   the folder npm installs a program in is the system's, so npm needs
 *   `sudo` there.
 * @returns The commands, in order.
 */
export function updateCommands(
  way: InstallWay,
  system: NodeJS.Platform,
): ReadonlyArray<string> {
  if (way === "git") {
    return ["git pull", "npm install"];
  }
  const install =
    `npm install --global --allow-scripts=${APP_PACKAGE} ` +
    `${APP_PACKAGE}@latest`;
  return [system === "linux" ? `sudo ${install}` : install];
}
