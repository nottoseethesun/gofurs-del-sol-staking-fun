/**
 * The command behind `npm run build:watch`: it builds the app's page, and
 * builds it again each time the page's source changes, until it is stopped.
 *
 * It is `npm run build:page` over and over, for whoever changes the page.
 * It leaves the rest of `npm run build` out: the check of every setting,
 * and the tokens' logos. An install has done both.
 *
 * `buildCommand` declares the command inside a function. So tests can
 * parse several argument lists, with a watch of their own. `index.ts`
 * attaches the real one.
 *
 * @module
 */
import { Command } from "commander";
import { overridesOption } from "../build-page/cli.ts";

/** What the command runs. */
export interface BuildWatchSteps {
  /**
   * Watches the page's source. It is given the folder of the setting
   * overrides; `null` for `config/overrides/`.
   */
  readonly watch: (overrides: string | null) => Promise<void>;
}

/** Text shown after the generated help. */
const HELP_AFTER = `
Run it through npm, in a checkout:
  npm run build:watch

It watches every file that is built for the browser: the app's page, its
script and all the code that the script imports, the stylesheet, the User
Manual, the Disclosure and the icon's files. A build that fails says why,
and the one before it stays. The next change builds again.

It starts no app. An app that runs goes on with the page that it started
with. To see each change in your browser, use this instead, which starts
the app, watches too, and has the app take each new page:
  npm run build-and-start

A change to the server's code or to a setting is no part of the page. The
app takes it from its next start on.

Ctrl+C, or closing the window, stops it.

Exit codes: 130 after Ctrl+C, 143 after a SIGTERM, 129 when its window was
closed. 1 for bad arguments.`;

/**
 * Declares the command.
 *
 * @param steps - The watch.
 * @returns A fresh command.
 */
export function buildCommand(steps: BuildWatchSteps): Command {
  return new Command("build-watch")
    .description(
      "Build the app's page, and build it again at each change to its source.",
    )
    .addOption(overridesOption())
    .addHelpText("after", HELP_AFTER)
    .action(({ overrides = null }: { readonly overrides?: string | null }) =>
      steps.watch(overrides),
    );
}
