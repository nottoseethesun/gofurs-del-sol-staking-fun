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
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { waitForEnter } from "../../../lib/launcher/enter-key.ts";
import { launch } from "../../../lib/launcher/launch.ts";
import { terminalLog } from "../../../lib/log/places.ts";

launch(
  {
    loader: () => import.meta.resolve("tsx"),
    entry: fileURLToPath(new URL("../server/index.ts", import.meta.url)),
    given: process.argv.slice(2),
  },
  {
    start: (args) => {
      const server = spawn(process.execPath, [...args], { stdio: "inherit" });
      return {
        kill: (signal) => {
          server.kill(signal);
        },
        onExit: (listener) => {
          server.on("exit", listener);
        },
        onError: (listener) => {
          server.on("error", listener);
        },
      };
    },
    on: (signal, listener) => {
      process.on(signal, listener);
    },
    off: (signal, listener) => {
      process.off(signal, listener);
    },
    interactive: process.stdin.isTTY === true,
    windows: process.platform === "win32",
    waitForEnter: () => {
      waitForEnter(process.stdin, () => performance.now());
    },
    setExitCode: (code) => {
      process.exitCode = code;
    },
    log: terminalLog(),
  },
);
