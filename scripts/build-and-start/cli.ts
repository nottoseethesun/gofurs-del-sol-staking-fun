/**
 * The command behind `npm run build-and-start`: it builds the app, and
 * then starts it.
 *
 * It takes every option of the build (`scripts/build-page/cli.ts`) and of
 * the app's start (`app/staking/server/cli.ts`). Each program declares its
 * own options, and this command takes them from there. So it always knows
 * the options that the two have. It hands each one on to the program that
 * has it, as it was typed, and to both when both have it.
 *
 * - **A wrong option stops it before anything is built.** Each value is
 *   checked here by the check of the program it is for.
 * - **The app starts only once the build went well.**
 * - **A copy of the app that runs already is found first**, and then
 *   nothing is built. That copy would serve the new client with its old
 *   server, and the two may not understand each other.
 *
 * `buildCommand` declares the command inside a function. So tests can
 * parse several argument lists, with steps of their own. `index.ts`
 * attaches the real build and the real start.
 *
 * @module
 */
import { Command, type Option } from "commander";
import { startOptions } from "../../app/staking/server/cli.ts";
import { APP_NAME } from "../../lib/app-name.ts";
import { runsAlready, type RunningCopy } from "../../lib/launcher/one-copy.ts";
import { UserError } from "../../lib/user-error.ts";
import { buildOptions } from "../build-page/cli.ts";

/** Why the app was not started, and the exit code that tells of it. */
export class NotStartedError extends UserError {
  override readonly name: string = "NotStartedError";

  /**
   * @param message - What stopped it, for the person.
   * @param exitCode - The command's exit code.
   */
  constructor(
    message: string,
    readonly exitCode: number,
  ) {
    super(message);
  }
}

/** What the command runs. */
export interface BuildAndStartSteps {
  /**
   * Finds the copy of the app that runs; `null` for none. It is given the
   * folder that `--data` names, and nothing for the usual ones.
   */
  readonly findCopy: (data: string | undefined) => Promise<RunningCopy | null>;
  /** Runs the build with these options, and gives its exit code. */
  readonly build: (options: ReadonlyArray<string>) => Promise<number>;
  /** Starts the app with these options. It runs until it is stopped. */
  readonly start: (options: ReadonlyArray<string>) => void;
}

/** One of the two programs. */
interface Program {
  /** The options it has. */
  readonly options: ReadonlyArray<Option>;
  /** The options it is handed, as they were typed. */
  readonly handed: Array<string>;
}

/** The exit code when a copy of the app runs already. */
const RUNS_ALREADY = 1;

/** Text shown after the generated help. */
const HELP_AFTER = `
Run it through npm, in a checkout, with the options after --:
  npm run build-and-start
  npm run build-and-start -- --no-logo --port 5050
  npm run build-and-start -- --overrides ~/gofurs-settings --verbose

It takes every option of the build and of the app, and hands each one to
the program that has it. The two say more of their own options:
  npm run -s build -- --help
  npm run -s start -- --help

The app starts only once the build went well. When a copy of the app runs
already, nothing is built: that copy would serve the new build with its
old server. Stop it first.

Ctrl+C, or closing the window, stops the app, as it does with npm start.

Exit codes: those of npm start. Also 1 when a copy of the app runs
already, and when the build failed.`;

/**
 * Writes an option as a person would type it.
 *
 * @param option - The option.
 * @param value - Its value, as it was typed. An option that takes none
 *   has none, and `null` stands for one that was left out.
 * @returns Such as `--no-logo` or `--port=5050`.
 */
function written(option: Option, value: string | null | undefined): string {
  const flag = option.long ?? option.flags;
  return typeof value === "string" ? `${flag}=${value}` : flag;
}

/**
 * Has the command take the options of both programs, and hand each one to
 * every program that has it.
 *
 * @param command - The command.
 * @param build - The build.
 * @param app - The app's server.
 */
function takeOptions(command: Command, build: Program, app: Program): void {
  const names = (program: Program): ReadonlySet<string> =>
    new Set(program.options.map((option) => option.name()));
  const [ofBuild, ofApp] = [names(build), names(app)];
  const take = (
    heading: string,
    options: ReadonlyArray<Option>,
    programs: ReadonlyArray<Program>,
  ): void => {
    for (const option of options) {
      command.addOption(option.helpGroup(heading));
      /*- Heard after the command's own listener, which checks the value. */
      command.on(
        `option:${option.name()}`,
        (value: string | null | undefined) => {
          for (const { handed } of programs) {
            handed.push(written(option, value));
          }
        },
      );
    }
  };
  take(
    "For the build:",
    build.options.filter((option) => !ofApp.has(option.name())),
    [build],
  );
  take(
    "For the app:",
    app.options.filter((option) => !ofBuild.has(option.name())),
    [app],
  );
  take(
    "For both:",
    app.options.filter((option) => ofBuild.has(option.name())),
    [build, app],
  );
}

/**
 * Declares the command.
 *
 * @param version - The app's version, for `--version`.
 * @param steps - The search for a running copy, the build and the start.
 * @returns A fresh command. Its run throws {@link NotStartedError} when
 *   the app is not started.
 */
export function buildCommand(
  version: string,
  steps: BuildAndStartSteps,
): Command {
  const build: Program = { options: buildOptions(), handed: [] };
  const app: Program = { options: startOptions(), handed: [] };
  const command = new Command("build-and-start").description(
    "Build the app, and then start it.",
  );
  takeOptions(command, build, app);
  return command
    .version(version)
    .addHelpText("after", HELP_AFTER)
    .action(async ({ data }: { readonly data?: string }) => {
      const copy = await steps.findCopy(data);
      if (copy !== null) {
        throw new NotStartedError(
          `${runsAlready(copy, APP_NAME)} Nothing was built. Stop that copy ` +
            "first, with Ctrl+C in its window or by closing it. Then run " +
            "this command again.",
          RUNS_ALREADY,
        );
      }
      const code = await steps.build(build.handed);
      if (code !== 0) {
        throw new NotStartedError(
          "the build failed, and the lines above say why. The app was not " +
            "started.",
          code,
        );
      }
      steps.start(app.handed);
    });
}
