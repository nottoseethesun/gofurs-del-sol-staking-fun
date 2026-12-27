/**
 * Entry point of the command `gofurs-del-sol-staking-fun`, as npm
 * installs it. It starts the app's server, `../server/index.ts`, hands
 * it the options the command was given, and ends when the server does
 * (`lib/launcher/launch.ts`).
 *
 * The desktop icon starts this file too, with `--open`: the built one
 * for the installed app, and this one, through tsx, for a checkout
 * (`lib/desktop-icon/starts.ts`).
 *
 * The build bundles this file as `app/staking/dist/launcher.js`, which
 * `package.json` names as the command. Both files are one folder below
 * `app/staking/`, so the server's place is the same from either. From a
 * checkout, `npm start` runs the server directly.
 *
 * @module
 */
import { fileURLToPath } from "node:url";
import { launch } from "../../../lib/launcher/launch.ts";
import { processHost } from "../../../lib/launcher/process-host.ts";

launch(
  {
    loader: () => import.meta.resolve("tsx"),
    entry: fileURLToPath(new URL("../server/index.ts", import.meta.url)),
    given: process.argv.slice(2),
  },
  processHost(),
);
