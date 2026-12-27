/**
 * The command behind `npm run build`, which also runs when npm
 * installs the app.
 *
 * It checks every JSON file under `config/` against its JSON Schema
 * first (`lib/config/file-schemas.ts`), and builds nothing when one
 * breaks its schema. Then it builds the client: the part of the app
 * that runs in the browser. Last, it fetches the coin's logo and saves
 * it beside the client. The logo is the one step that needs the
 * internet, and the one step that may fail without failing the build:
 * the app then writes the token's symbol as text.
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
  /** Whether the coin's logo is fetched. */
  readonly logo: boolean;
  /** Whether the installed command is bundled too. */
  readonly launcher?: boolean;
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
  /** Builds the client; `index.ts` attaches esbuild. */
  readonly buildPage: (overrides: string | null) => Promise<void>;
  /** Bundles the command that npm installs. */
  readonly buildLauncher: () => Promise<void>;
  /**
   * Fetches the coin's logo and saves it. It reports a failure through
   * the log, and never throws one.
   */
  readonly saveLogo: (overrides: string | null) => Promise<void>;
  /** Writes one line. */
  readonly log: (line: string) => void;
}

/**
 * Declares the options. `npm run build-and-start` takes them as well
 * (`scripts/build-and-start/cli.ts`).
 *
 * @returns Fresh options, in the order the help lists them.
 */
export function buildOptions(): ReadonlyArray<Option> {
  return [
    new Option("--no-logo", "do not fetch the coin's logo; needs no internet"),
    new Option("--launcher", "also build the command that npm installs"),
    new Option(
      "--overrides <folder>",
      "read setting overrides from this folder",
    ),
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
      "app/staking/dist/, and save the coin's logo beside it.",
  );
  for (const option of buildOptions()) {
    command.addOption(option);
  }
  return command
    .addHelpText(
      "after",
      `
Run it through npm:
  npm run build             the client, and the coin's logo
  npm run build:page        the client only; needs no internet
  npm run build-and-start   the build, and then the app

npm runs it with --launcher before it packs the app for publishing. That
also bundles the installed command, app/staking/dist/launcher.js, which
starts the server.

npm also runs the build when it installs the app.

First it checks every JSON file under config/, at any depth, against
its JSON Schema: each default with this machine's override merged, and
no file without a schema. A file that breaks one is named, with its key,
and nothing is built. With --overrides, the overrides come from the
folder it names, and config/overrides/ is not read. Name the folder that
the app is started with.

The client is its script, bundled with esbuild, and its HTML, with the
Disclosure and the User Manual's short explanations put in place. The
HTML also gets the settings the client starts with, as config/ says
them. The address of an rpc endpoint is never one of them.

The coin's logo is fetched from the address in
config/defaults/token-logo.json and saved as
app/staking/dist/token-logo.png. When it cannot be fetched, the build
says why and still succeeds. A logo saved earlier is kept. Without a
saved logo, the app writes the token's symbol in front of each amount.

The server reads each file from disk on every request, so a running app
serves the new client at the next reload. It reads config/, and looks
for the coin's logo, once, when it starts. It gives the client the
settings it started with, whatever the build put there.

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
      await steps.buildPage(overrides);
      if (options.launcher === true) {
        await steps.buildLauncher();
      }
      if (options.logo) {
        await steps.saveLogo(overrides);
      }
    });
}
