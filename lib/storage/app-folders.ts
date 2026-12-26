/**
 * The folders the app writes in while it runs: one for its data, and
 * one for its logs.
 *
 * An app that npm installed uses the folders that the computer's system
 * gives each account for a program's data and logs, which `env-paths`
 * finds. The app's own folder is no place for either: an update
 * replaces it whole, and an ordinary account may not write there. A
 * checkout uses folders of its own, both of which git ignores.
 *
 * | The app              | Its data                                                   |
 * | -------------------- | ---------------------------------------------------------- |
 * | Installed on Linux   | `~/.local/share/gofurs-del-sol-staking-fun`                |
 * | Installed on macOS   | `~/Library/Application Support/gofurs-del-sol-staking-fun` |
 * | Installed on Windows | `%LOCALAPPDATA%\gofurs-del-sol-staking-fun\Data`           |
 * | A checkout           | `app-data/`                                                |
 *
 * | The app              | Its logs                                                   |
 * | -------------------- | ---------------------------------------------------------- |
 * | Installed on Linux   | `~/.local/state/gofurs-del-sol-staking-fun`                |
 * | Installed on macOS   | `~/Library/Logs/gofurs-del-sol-staking-fun`                |
 * | Installed on Windows | `%LOCALAPPDATA%\gofurs-del-sol-staking-fun\Log`            |
 * | A checkout           | `logs/`                                                    |
 *
 * So the folders are the same however the app is started: by the icon on
 * the desktop, or by a command.
 *
 * One copy of the app runs at a time, and its record says which
 * (`lib/launcher/one-copy.ts`). An installed app and a checkout must
 * find each other's. So the record is in one folder for both: the one
 * for the data of an installed app.
 *
 * A person can give a copy a folder of its own (`--data`). All that the
 * copy writes is in there: its data, its record, and its logs in the
 * folder `logs`. So it can run beside another copy, and neither writes
 * in the other's files.
 *
 * @module
 */
import { join, resolve, sep } from "node:path";
import envPaths from "env-paths";
import { APP_PACKAGE } from "../app-name.ts";

/** The folder that npm, like every other installer, puts packages in. */
const PACKAGES = "node_modules";

/** Where the app writes. */
export interface AppFolders {
  /** The folder of what it keeps from one run to the next, as a path. */
  readonly data: string;
  /** The folder of its logs, as a path. */
  readonly logs: string;
  /**
   * The folder of what every copy of the app in this account shares, as
   * a path: the record of the one that runs. A copy with a folder of its
   * own shares nothing.
   */
  readonly shared: string;
}

/**
 * Tells whether the app is installed, or is a checkout.
 *
 * @param app - The app's own folder, as a path.
 * @returns Whether an installer put it there.
 */
export function isInstalled(app: string): boolean {
  return app.split(sep).includes(PACKAGES);
}

/**
 * Finds the app's folders.
 *
 * @param app - The app's own folder, as a path.
 * @param given - The folder a person gives this copy, as a path, which
 *   may go by where the command runs. Without one, the usual folders.
 * @returns The folders. Nothing is made: none may exist yet.
 */
export function appFolders(app: string, given?: string): AppFolders {
  if (given !== undefined) {
    const own = resolve(given);
    return { data: own, logs: join(own, "logs"), shared: own };
  }
  const { data, log } = envPaths(APP_PACKAGE, { suffix: "" });
  return isInstalled(app)
    ? { data, logs: log, shared: data }
    : {
        data: join(app, "app-data"),
        logs: join(app, "logs"),
        shared: data,
      };
}
