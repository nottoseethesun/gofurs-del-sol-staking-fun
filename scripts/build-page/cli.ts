/**
 * The command behind `npm run build`, which also runs when npm
 * installs the app.
 *
 * It checks every JSON file under `config/` against its JSON Schema
 * first (`lib/config/file-schemas.ts`), and builds nothing when one
 * breaks its schema. Then it builds the client: the part of the app
 * that runs in the browser. Last, it fetches the logos of the coin and
 * of the staking token, and saves them beside the client. That is the
 * one step that needs the internet, and the one step that may fail
 * without failing the build: the app also runs without a logo.
 *
 * With `--install`, as npm runs it at the end of an install, a client
 * that came built is kept (`came-built.ts`).
 *
 * With `--overrides`, each step goes by the folder that the app is
 * started with, and not by `config/overrides/`.
 *
 * `buildCommand` declares the command inside a function. So tests can
 * parse several argument lists, with steps of their own. `index.ts`
 * attaches esbuild, the real check of `config/` and the real fetch.
 *
 * @module
 */
import { Command, Option } from "commander";
import { UserError } from "../../lib/user-error.ts";

/** Why nothing was built: a file under `config/` breaks its schema. */
export class ConfigBrokenError extends UserError {
  override readonly name: string = "ConfigBrokenError";
}

/** What the command's flags say. */
export interface BuildOptions {
  /** Whether the tokens' logos are fetched. */
  readonly logo: boolean;
  /** Whether the installed command is bundled too. */
  readonly launcher?: boolean;
  /** Whether npm runs this at the end of an install. */
  readonly install?: boolean;
  /** A folder of override files, in place of `config/overrides/`. */
  readonly overrides?: string;
}

/**
 * What a build runs. Where a step reads the settings, it is given the
 * folder of the overrides; `null` for `config/overrides/`.
 */
export interface BuildSteps {
  /** Checks every JSON file under `config/`; each problem, one line. */
  readonly checkConfig: (overrides: string | null) => ReadonlyArray<string>;
  /** Tells whether this copy of the app came with its client built. */
  readonly cameBuilt: () => boolean;
  /** Builds the client; `index.ts` attaches esbuild. */
  readonly buildPage: (overrides: string | null) => Promise<void>;
  /** Bundles the command that npm installs. */
  readonly buildLauncher: () => Promise<void>;
  /**
   * Fetches the tokens' logos and saves them. It reports a failure
   * through the log, and never throws one.
   */
  readonly saveLogos: (overrides: string | null) => Promise<void>;
  /** Writes one line. */
  readonly log: (line: string) => void;
}

/**
 * Declares the option that names a folder of setting overrides.
 * `npm run build:watch` takes it as well (`scripts/build-watch/cli.ts`).
 *
 * @returns A fresh option.
 */
export function overridesOption(): Option {
  return new Option(
    "--overrides <folder>",
    "read setting overrides from this folder",
  );
}

/**
 * Declares the options. `npm run build-and-start` takes them as well
 * (`scripts/build-and-start/cli.ts`).
 *
 * @returns Fresh options, in the order the help lists them.
 */
export function buildOptions(): ReadonlyArray<Option> {
  return [
    new Option(
      "--no-logo",
      "do not fetch the tokens' logos; needs no internet",
    ),
    new Option("--launcher", "also build the command that npm installs"),
    new Option(
      "--install",
      "keep a client that came built, as an install does",
    ),
    overridesOption(),
  ];
}

/**
 * Declares the command.
 *
 * @param steps - The check of `config/`, the two builds, and the log.
 * @returns A fresh command.
 */
export function buildCommand(steps: BuildSteps): Command {
  const command = new Command("build-page").description(
    "Build the app's client, the part that runs in the web browser, into " +
      "app/staking/dist/, and save the tokens' logos beside it.",
  );
  for (const option of buildOptions()) {
    command.addOption(option);
  }
  return command
    .addHelpText(
      "after",
      `
Run it through npm:
  npm run build             the client, and the tokens' logos
  npm run build:page        the client only; needs no internet
  npm run build:watch       the client only, again at each change to it
  npm run build-and-start   the build, and then the app, with that watch

npm runs it with --launcher before it packs the app for publishing. That
also bundles the installed command, app/staking/dist/launcher.js, which
starts the server.

npm runs it with --install at the end of an install. The package on npm
and the download of a GitHub release come with the client built, so there
it only fetches the logos. In a clone it builds the client at every
install, since git may have changed the code.

First it checks every JSON file under config/, at any depth, against
its JSON Schema: each default with this machine's override merged, and
no file without a schema. A file that breaks one is named, with its key,
and nothing is built. With --overrides, the overrides come from the
folder it names, and config/overrides/ is not read. Name the folder that
the app is started with.

The client is its script, bundled with esbuild, and its HTML, with the
Disclosure and the User Manual's short explanations put in place. The
HTML also gets the settings the client starts with, as config/ says
them. The address of an rpc endpoint is never one of them. The User
Manual, the Disclosure, the stylesheet and the icon's files belong to the
client too.

Every file of the client but its pages is written under a name that has a
hash of its content, such as styles-3f2a9c1de4b5a697.css, and the pages
name it so. A changed file gets another name, so no cache takes it for the
old one. The build then removes the file that it wrote before.

The logos of the coin and of the staking token are fetched from the
addresses in config/defaults/token-logo.json, and saved in
app/staking/dist/ as token-logo.png and staking-token-logo.png. When one
cannot be fetched, the build says why and still succeeds. A logo saved
earlier is kept. The app also runs without a saved logo.

The server reads config/, the client and the logos when it starts. So a
running app goes on with what it started with: start it again after a
build. One that npm run build-and-start started takes each new client by
itself. The app gives the client the settings it started with, whatever
the build put there.

Exit codes: 0 built, 1 bad arguments, a file under config/ that breaks
its JSON Schema, or the client could not be built.`,
    )
    .action(async (options: BuildOptions) => {
      const { overrides = null } = options;
      const problems = steps.checkConfig(overrides);
      for (const problem of problems) {
        steps.log(`[build] ${problem}`);
      }
      if (problems.length > 0) {
        throw new ConfigBrokenError(
          "nothing is built: fix the config above, then build again",
        );
      }
      steps.log("[build] config/: every JSON file passes its JSON Schema");
      if (options.install === true && steps.cameBuilt()) {
        steps.log("[build] the client came built with the app, and is kept");
      } else {
        await steps.buildPage(overrides);
      }
      if (options.launcher === true) {
        await steps.buildLauncher();
      }
      if (options.logo) {
        await steps.saveLogos(overrides);
      }
    });
}
