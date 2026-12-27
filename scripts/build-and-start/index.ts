/**
 * Entry point for `npm run build-and-start`. It wires the command
 * (`cli.ts`) to the two programs' own entry points: the build,
 * `scripts/build-page/index.ts`, and the app's server,
 * `app/staking/server/index.ts`. Each runs as a process of its own, in
 * this terminal.
 *
 * Until the app starts, Ctrl+C keeps Node's default. It ends this command
 * and the build, and a rerun writes each file again. From then on this
 * command stays until the app has ended, passes each signal that asks for
 * a stop on to it, and ends with its exit code (`lib/launcher/launch.ts`).
 *
 * @module
 */
import { fileURLToPath } from "node:url";
import { onePlace } from "../../app/staking/server/one-place.ts";
import { APP_NAME } from "../../lib/app-name.ts";
import {
  launch,
  runToEnd,
  type LaunchPlan,
} from "../../lib/launcher/launch.ts";
import { processHost } from "../../lib/launcher/process-host.ts";
import { UserError } from "../../lib/user-error.ts";
import { NotStartedError, buildCommand } from "./cli.ts";
import manifest from "../../package.json" with { type: "json" };

/** The tag of this command's own lines. */
const TAG = "build-and-start";

/** The project's folder. */
const PROJECT = new URL("../../", import.meta.url);

/**
 * Plans the start of one of the project's programs.
 *
 * @param entry - Its entry point, from the project's folder.
 * @param given - Its options.
 * @returns The plan.
 */
function planOf(entry: string, given: ReadonlyArray<string>): LaunchPlan {
  return {
    loader: () => import.meta.resolve("tsx"),
    entry: fileURLToPath(new URL(entry, PROJECT)),
    given,
  };
}

/*- A terminal of the person's own keeps its lines by itself. So nothing
    waits for a key there once the app has ended. */
const host = { ...processHost(), interactive: false };
try {
  await buildCommand(manifest.version, {
    findCopy: (data) =>
      onePlace({
        app: { name: APP_NAME, tag: TAG, pid: process.pid },
        folder: fileURLToPath(PROJECT),
        data,
        log: host.log,
      }).find(),
    build: (options) =>
      runToEnd(planOf("scripts/build-page/index.ts", options), host),
    start: (options) => {
      launch(planOf("app/staking/server/index.ts", options), host);
    },
  }).parseAsync(process.argv);
} catch (error) {
  if (!(error instanceof UserError)) {
    throw error;
  }
  host.log.error(`[${TAG}] ${error.message}`);
  process.exitCode = error instanceof NotStartedError ? error.exitCode : 1;
}
