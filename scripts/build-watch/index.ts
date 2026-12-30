/**
 * Entry point for `npm run build:watch`. It wires the command (`cli.ts`)
 * to the watch over the page's source (`watch-page.ts`).
 *
 * The first build runs before the stop signals are heard. Ctrl+C ends it at
 * once, as it ends `npm run build`, and a rerun writes each file again.
 * From then on the command stays until it is stopped, and shuts down in
 * order (`lib/shutdown.ts`).
 *
 * @module
 */
import { terminalLog } from "../../lib/log/places.ts";
import { exitCodeFor, watchForShutdown } from "../../lib/shutdown.ts";
import { buildCommand } from "./cli.ts";
import { watchPage } from "./watch-page.ts";

/** The tag of this command's own lines. */
const TAG = "build-watch";

const log = terminalLog();
await buildCommand({
  watch: async (overrides) => {
    const watching = await watchPage({
      overrides,
      tag: TAG,
      log,
      changed: () => undefined,
    });
    watchForShutdown(
      (signal) => {
        process.exitCode = exitCodeFor(signal);
        void watching.stop();
      },
      log,
      TAG,
    );
  },
}).parseAsync(process.argv);
