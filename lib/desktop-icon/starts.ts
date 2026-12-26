/**
 * What the app's desktop icon starts: the app's own command, with the
 * option that opens the page (`lib/launcher/launch.ts`).
 *
 * | The app            | What the icon starts                                    |
 * | ------------------ | ------------------------------------------------------- |
 * | Installed by npm   | Node, with the built `app/staking/dist/launcher.js`     |
 * | A checkout         | Node, with tsx and `app/staking/launcher/index.ts`      |
 *
 * A checkout's icon says in its name that it is a checkout's. So it can
 * stand beside the installed app's.
 *
 * Every path is written whole. A program started from a desktop does
 * not know the folders that a person's terminal looks in.
 *
 * @module
 */
import { join } from "node:path";
import { APP_NAME } from "../app-name.ts";
import { OPEN_OPTION } from "../launcher/open-option.ts";

/** What the icon of a checkout is called. */
export const CHECKOUT_NAME = `${APP_NAME} (checkout)`;

/** What an icon is called, and what it starts. */
export interface IconStart {
  /** The icon's name. */
  readonly name: string;
  /** The program, as a whole path, then each of its arguments. */
  readonly command: readonly [string, ...ReadonlyArray<string>];
}

/**
 * What the installed app's icon starts.
 *
 * @param node - Node's path.
 * @param app - The installed app's folder.
 * @returns The icon's name and its command.
 */
export function installedStart(node: string, app: string): IconStart {
  return {
    name: APP_NAME,
    command: [
      node,
      join(app, "app", "staking", "dist", "launcher.js"),
      OPEN_OPTION,
    ],
  };
}

/**
 * What a checkout's icon starts.
 *
 * @param node - Node's path.
 * @param app - The checkout's folder.
 * @param loader - Where tsx's loader is, as a `file:` address.
 * @returns The icon's name and its command.
 */
export function checkoutStart(
  node: string,
  app: string,
  loader: string,
): IconStart {
  return {
    name: CHECKOUT_NAME,
    command: [
      node,
      "--import",
      loader,
      join(app, "app", "staking", "launcher", "index.ts"),
      OPEN_OPTION,
    ],
  };
}

/**
 * Finds the path to start Node by, one that a later update of Node
 * leaves in place. Homebrew keeps each version of Node in a folder of
 * its own, and removes that folder at an update. The link beside npm's
 * global commands stays. So the link is taken when it leads to the Node
 * that is running now.
 *
 * @param running - The Node that is running now.
 * @param prefix - npm's global folder; `undefined` when npm did not say.
 * @param leadsTo - Follows a path to the file it leads to; `null` when
 *   there is none.
 * @returns The path.
 */
export async function lastingNode(
  running: string,
  prefix: string | undefined,
  leadsTo: (path: string) => Promise<string | null>,
): Promise<string> {
  if (prefix === undefined) {
    return running;
  }
  const link = join(prefix, "bin", "node");
  return (await leadsTo(link)) === running ? link : running;
}
