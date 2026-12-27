/**
 * Entry point for `npm run test-install`. It installs the app as the
 * README says, from npm and from source, each time in a brand-new LXD
 * container of a stock Linux system, and checks that it works there. An
 * optional test: it needs LXD, the internet and a few minutes, and is no
 * part of the gate.
 *
 * What is tested, and in which order, is in `scenario.ts` and `ways.ts`.
 * The systems are in `systems.ts`. The command, its help and its exit
 * codes are in `cli.ts`. This file supplies what those modules reach:
 * LXD, through the steps that `crypto-price-fetchers` offers for such a
 * test, this copy's package, the README, and the clock.
 *
 * The package is made by `npm pack`, in a folder of its own under the
 * system's temp directory. For it, npm first builds this copy anew, as
 * for a release, into its `app/staking/dist/`. The package is served to
 * the container from this computer's own address, and the folder is
 * deleted.
 *
 * Ctrl+C begins no new step, and deletes the container as usual. A
 * second Ctrl+C quits at once, and leaves the container.
 *
 * @module
 */
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import {
  copyRepo,
  launch,
  lxdNotice,
  lxdUnavailable,
  mustRun,
  remove,
  run,
} from "crypto-price-fetchers/lib/lxd-system-test";
import manifest from "../../package.json" with { type: "json" };
import { APP_NAME } from "../../lib/app-name.ts";
import { readConfigText } from "../../lib/config/read-config.ts";
import { loadServerSettings } from "../../lib/config/settings.ts";
import { authorityOf } from "../../lib/http/authority.ts";
import { terminalLog } from "../../lib/log/places.ts";
import { exitCodeFor, watchForShutdown } from "../../lib/shutdown.ts";
import {
  buildCommand,
  EXIT,
  installsOf,
  type TestInstallOptions,
  type Way,
} from "./cli.ts";
import type { Terminal } from "./computer.ts";
import { launchSystem } from "./launch.ts";
import { readmeCommands } from "./readme.ts";
import { standInRegistry } from "./registry.ts";
import { testInstalls, type ServedPackage, type Subject } from "./scenario.ts";

/** The repository's root folder. */
const ROOT = fileURLToPath(new URL("../../", import.meta.url));

/** How long one step of the test's own preparation may take, in ms. */
const PREPARE_MS = 5 * 60_000;

/** The registry that npm asks as it comes. */
const NPM_REGISTRY = "https://registry.npmjs.org";

/**
 * Starts `lxc`, and holds its keyboard and its screen.
 *
 * @param args - Its arguments.
 * @returns The terminal.
 */
function openTerminal(args: ReadonlyArray<string>): Terminal {
  const lxc = spawn("lxc", [...args], { stdio: "pipe" });
  let screen = "";
  for (const stream of [lxc.stdout, lxc.stderr]) {
    stream.setEncoding("utf8").on("data", (text: string) => {
      screen += text;
    });
  }
  /*- A key pressed after the program's end has nowhere to go. */
  lxc.stdin.on("error", () => undefined);
  return {
    press: (keys) => {
      lxc.stdin.write(keys);
    },
    screen: () => screen,
    ended: new Promise((resolve) => {
      lxc.on("error", (error) => {
        screen += `lxc: ${error.message}\n`;
        resolve(null);
      });
      lxc.on("close", (status) => {
        resolve(status);
      });
    }),
    close: () => {
      lxc.kill("SIGKILL");
    },
  };
}

/**
 * Packs this copy of the app, as a release is packed.
 *
 * @returns The package.
 */
async function pack(): Promise<Uint8Array> {
  const folder = await mkdtemp(join(tmpdir(), "gofurs-del-sol-test-install-"));
  try {
    await mustRun("npm pack", "npm", ["pack", "--pack-destination", folder], {
      limitMs: PREPARE_MS,
      cwd: ROOT,
    });
    return await readFile(
      join(folder, `${manifest.name}-${manifest.version}.tgz`),
    );
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

/**
 * Packs this copy of the app, and serves it to npm.
 *
 * @param standIn - The address npm knows the registry by.
 * @returns The port it is served at, and what ends it.
 */
async function servePackage(standIn: string): Promise<ServedPackage> {
  const answer = standInRegistry(
    { manifest, bytes: await pack() },
    { standIn, real: NPM_REGISTRY },
  );
  const server = createServer((request, response) => {
    const { status, headers, body } = answer(request.url ?? "/");
    response.writeHead(status, headers).end(body);
  });
  const port = await new Promise<number>((resolve, reject) => {
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const at = server.address();
      if (at === null || typeof at === "string") {
        reject(new Error("the stand-in for npm's registry has no port"));
      } else {
        resolve(at.port);
      }
    });
  });
  return {
    port,
    close: async () =>
      new Promise((resolve) => {
        server.close(() => {
          resolve();
        });
        server.closeAllConnections();
      }),
  };
}

/**
 * Reads what is tested: the README's commands, and what the app must be
 * on a computer that has none of this one's setting overrides.
 *
 * @param published - Whether the package on npm is tested, whose version
 *   may be another than this copy's.
 * @returns The subject.
 * @throws {Error} When the README lacks a command.
 */
async function subject(published: boolean): Promise<Subject> {
  const listen = loadServerSettings((layer, file) =>
    layer === "defaults" ? readConfigText(layer, file) : null,
  );
  return {
    commands: readmeCommands(await readFile(join(ROOT, "README.md"), "utf8")),
    expected: {
      name: APP_NAME,
      version: published ? null : manifest.version,
      address: `http://${authorityOf(listen)}`,
      node: manifest.engines.node,
    },
  };
}

await buildCommand()
  .action(async (way: Way | undefined, options: TestInstallOptions) => {
    const log = terminalLog();
    const reason = lxdUnavailable();
    if (reason !== null) {
      log.error(`[test-install] ${lxdNotice("The install test", reason)}`);
      process.exitCode = EXIT.notRun;
      return;
    }
    const stop: { signal: NodeJS.Signals | null } = { signal: null };
    const watch = watchForShutdown(
      (signal) => {
        stop.signal = signal;
      },
      log,
      "test-install",
    );
    try {
      const passed = await testInstalls(
        installsOf(way, options),
        options,
        await subject(options.published === true),
        {
          lxc: async (args, limitMs) => run("lxc", args, { limitMs }),
          openTerminal,
          launch: async (container, system) =>
            launchSystem(container, system, {
              launchUbuntu: async (name) => launch(name, PREPARE_MS),
              mustLxc: async (step, args) =>
                mustRun(step, "lxc", args, { limitMs: PREPARE_MS }),
            }),
          remove,
          copyRepository: async (container, folder) =>
            copyRepo(container, {
              repoTop: ROOT,
              guestFolder: folder,
              limitMs: PREPARE_MS,
            }),
          servePackage,
          pause: async (ms) => {
            await pause(ms);
          },
          now: Date.now,
          stopAsked: watch.asked,
          log,
        },
      );
      const result = passed ? EXIT.ok : EXIT.failed;
      process.exitCode =
        stop.signal === null ? result : exitCodeFor(stop.signal);
    } finally {
      watch.dispose();
    }
  })
  .parseAsync(process.argv);
