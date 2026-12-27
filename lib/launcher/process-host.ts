/**
 * The process that a launcher runs in, as `launch.ts` uses it. It starts
 * Node beside itself, in the same terminal. It hears the signals that
 * ask it to stop, and waits for a key in its window.
 *
 * Two entry points start the app's server so: the installed command
 * (`app/staking/launcher/index.ts`), and `npm run build-and-start`
 * (`scripts/build-and-start/index.ts`).
 *
 * @module
 */
import { spawn } from "node:child_process";
import { terminalLog } from "../log/places.ts";
import { waitForEnter } from "./enter-key.ts";
import type { LaunchHost } from "./launch.ts";

/**
 * Takes this process for a launcher's.
 *
 * @returns The process, as `launch.ts` uses it.
 */
export function processHost(): LaunchHost {
  return {
    start: (args) => {
      const started = spawn(process.execPath, [...args], { stdio: "inherit" });
      return {
        kill: (signal) => {
          started.kill(signal);
        },
        onExit: (listener) => {
          started.on("exit", listener);
        },
        onError: (listener) => {
          started.on("error", listener);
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
  };
}
