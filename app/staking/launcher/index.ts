/**
 * Entry point of the command `gofurs-del-sol-staking-fun`, as npm
 * installs it. It starts the app's server, `../server/index.ts`, hands
 * it the options the command was given, and ends when the server does
 * (`lib/launcher/launch.ts`).
 *
 * The build bundles this file as `app/staking/dist/launcher.js`, which
 * `package.json` names as the command. Both files are one folder below
 * `app/staking/`, so the server's place is the same from either. From a
 * checkout, `npm start` runs the server directly and this file is not
 * used.
 *
 * @module
 */
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { launch } from "../../../lib/launcher/launch.ts";
import { writeLine } from "../../../lib/log/log-line.ts";

launch(
  {
    loader: import.meta.resolve("tsx"),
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
    interactive: process.stdin.isTTY === true,
    setExitCode: (code) => {
      process.exitCode = code;
    },
    log: writeLine,
  },
);
