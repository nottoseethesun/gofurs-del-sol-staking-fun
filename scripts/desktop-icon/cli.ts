/**
 * The command behind `npm run desktop-icon`, which also runs when npm
 * installs the app.
 *
 * It puts an icon on the person's desktop that starts the app and opens
 * its page (`lib/desktop-icon/`). Run by hand in a checkout, it makes
 * the checkout's icon. Run by an install, it makes the installed app's,
 * and only for a global install, the kind the README gives. An
 * `npm install` in a checkout puts nothing on a desktop.
 *
 * An install never fails for want of an icon. Whatever stops the icon
 * is said, and the install goes on.
 *
 * `buildCommand` declares the command inside a function. So tests can
 * parse several argument lists, with steps of their own. `index.ts`
 * attaches the real ones.
 *
 * @module
 */
import { Command } from "commander";
import type { MadeIcon } from "../../lib/desktop-icon/make-icon.ts";
import { messageOf } from "../../lib/error-message.ts";

/** What the command's flags say. */
export interface IconOptions {
  /** Whether an install of the app runs this. */
  readonly install?: boolean;
}

/** What the command runs. */
export interface IconSteps {
  /** Whether npm installs the app as a global package. */
  readonly globalInstall: boolean;
  /** Makes the icon: the installed app's, or the checkout's. */
  readonly makeIcon: (installed: boolean) => Promise<MadeIcon>;
  /** Writes one line. */
  readonly log: (line: string) => void;
}

/**
 * Declares the command.
 *
 * @param steps - The install's kind, the making of the icon, the log.
 * @returns A fresh command.
 */
export function buildCommand(steps: IconSteps): Command {
  return new Command("desktop-icon")
    .description(
      "Put an icon on your desktop that starts the app and opens its page.",
    )
    .option("--install", "make the icon of an app that npm installs globally")
    .addHelpText(
      "after",
      `
Run it through npm, in a checkout:
  npm run desktop-icon

npm runs it with --install when it installs the app. A global install
then has its icon with no step of its own. Any other install, such as
npm install in a checkout, makes none.

On Linux the icon is also in the applications menu. Making an icon again
replaces the one made before. An account with no desktop folder gets
none. The command says so, and exits with 1. With --install it exits
with 0 even then, so that the install goes on.`,
    )
    .action(async ({ install = false }: IconOptions) => {
      if (install && !steps.globalInstall) {
        steps.log(
          "[icon] no desktop icon is made for this copy of the app: npm run " +
            "desktop-icon makes one",
        );
        return;
      }
      try {
        const { files, noMenu } = await steps.makeIcon(install);
        for (const file of files) {
          steps.log(`[icon] ${file}`);
        }
        if (noMenu !== null) {
          steps.log(`[icon] the applications menu has none: ${noMenu}`);
        }
      } catch (error) {
        if (!install) {
          throw error;
        }
        steps.log(`[icon] no desktop icon was made: ${messageOf(error)}`);
      }
    });
}
