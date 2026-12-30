/**
 * The process that a launcher runs in, as `launch.ts` uses it. It starts
 * Node beside itself, in the same terminal. It hears the signals that
 * ask it to stop, and waits for a key in its window.
 *
 * The installed command starts the app's server so
 * (`app/staking/launcher/index.ts`). In a checkout,
 * `npm run build-and-start` runs the build so. It then starts the server
 * with a channel, by which it can tell the server something
 * ({@link startWithChannel}).
 *
 * @module
 */
import { spawn, type ChildProcess } from "node:child_process";
import { terminalLog } from "../log/places.ts";
import type { Hearer } from "./client-built.ts";
import { waitForEnter } from "./enter-key.ts";
import type { LaunchHost, Started } from "./launch.ts";

/**
 * Takes a process that Node.js started for one that a launcher did.
 *
 * @param started - The process.
 * @returns The process, as `launch.ts` uses it.
 */
function asStarted(started: ChildProcess): Started {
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
}

/**
 * Starts Node with these arguments, sharing the terminal, and with a
 * channel to it.
 *
 * @param args - The arguments.
 * @returns The process, which can be told something.
 */
export function startWithChannel(
  args: ReadonlyArray<string>,
): Started & Hearer {
  const started = spawn(process.execPath, [...args], {
    stdio: ["inherit", "inherit", "inherit", "ipc"],
  });
  return {
    ...asStarted(started),
    send: (word) => {
      /*- The process may be ending. Then no one is left to tell. */
      if (started.connected) {
        started.send(word, () => undefined);
      }
    },
  };
}

/**
 * Takes this process for a launcher's.
 *
 * @returns The process, as `launch.ts` uses it.
 */
export function processHost(): LaunchHost {
  return {
    start: (args) =>
      asStarted(spawn(process.execPath, [...args], { stdio: "inherit" })),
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
