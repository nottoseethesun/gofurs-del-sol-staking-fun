/**
 * Entry point for `npm run desktop-icon`, and for the last step of the
 * app's install. It wires the command (`cli.ts`) to this computer: its
 * files, its tools, and `create-desktop-shortcuts`.
 *
 * An install through `sudo` runs as root, and the icon belongs on the
 * desktop of the person who typed it. This process then starts itself
 * once more as that person, and the second one makes the icon
 * (`lib/desktop-icon/owner.ts`).
 *
 * It runs to completion, and a rerun makes each file again. So Ctrl+C
 * keeps Node's default.
 *
 * @module
 */
import { execFile, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { access, mkdir, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import createDesktopShortcut from "create-desktop-shortcuts";
import {
  IconError,
  dataHomeOf,
  makeIcon,
  type IconHost,
  type MadeIcon,
} from "../../lib/desktop-icon/make-icon.ts";
import { iconOwner, personsEnvironment } from "../../lib/desktop-icon/owner.ts";
import {
  checkoutStart,
  installedStart,
  lastingNode,
} from "../../lib/desktop-icon/starts.ts";
import { writeLine } from "../../lib/log/log-line.ts";
import { appFolders } from "../../lib/storage/app-folders.ts";
import { writeBuilt } from "../../lib/storage/build-file.ts";
import { buildCommand } from "./cli.ts";

/** The app's folder: the installed package's, or the checkout's. */
const APP = fileURLToPath(new URL("../../", import.meta.url));

/** The folder the icon's pictures are in. */
const PICTURES = join(APP, "app", "staking", "ui");

/** How long a tool of the system may take, in ms. */
const TOOL_MS = 10_000;

/** Where Linux and macOS keep their own tools. */
const SYSTEM_TOOLS = "/usr/bin:/bin";

/** What the command gives when another process makes the icon. */
const MADE_ELSEWHERE: MadeIcon = { files: [], noMenu: null };

/**
 * Asks the disk something about a path.
 *
 * @param asked - The question; it fails when there is no such path.
 * @returns The answer; `null` when there is none.
 */
async function answered<T>(asked: Promise<T>): Promise<T | null> {
  try {
    return await asked;
  } catch {
    return null;
  }
}

/**
 * Runs a tool of the system. The system's own come before any other of
 * the same name, such as Homebrew's, which knows nothing of the desktop.
 *
 * @param tool - The tool.
 * @param args - Its arguments.
 * @returns What it wrote, or `null` when it failed or is not there.
 */
async function run(
  tool: string,
  args: ReadonlyArray<string>,
): Promise<string | null> {
  const { PATH = "" } = process.env;
  const env =
    process.platform === "win32"
      ? process.env
      : { ...process.env, HOME: homedir(), PATH: `${SYSTEM_TOOLS}:${PATH}` };
  return new Promise((resolve) => {
    execFile(tool, [...args], { env, timeout: TOOL_MS }, (error, output) => {
      resolve(error === null ? output.trim() : null);
    });
  });
}

/**
 * Describes this computer to the module that makes the icon.
 *
 * @param programs - The folder that every copy of the app shares.
 * @returns The computer.
 */
function thisComputer(programs: string): IconHost {
  const home = homedir();
  return {
    system: process.platform,
    home,
    dataHome: dataHomeOf(process.env["XDG_DATA_HOME"], home),
    programs,
    run,
    folderAt: async (path) => {
      const found = await answered(stat(path));
      return found?.isDirectory() === true ? answered(realpath(path)) : null;
    },
    isThere: async (path) => (await answered(access(path))) !== null,
    makeFolder: async (path) => {
      await mkdir(path, { recursive: true });
    },
    writeProgram: async (path, text) =>
      writeBuilt(pathToFileURL(path), text, "program"),
    create: createDesktopShortcut,
  };
}

/**
 * Makes the icon on the desktop of the account this process runs as.
 *
 * @param installed - Whether the app is installed, or a checkout.
 * @returns What was made.
 */
async function makeOwnIcon(installed: boolean): Promise<MadeIcon> {
  const node = await lastingNode(
    process.execPath,
    process.env["npm_config_global_prefix"],
    async (path) => answered(realpath(path)),
  );
  const start = installed
    ? installedStart(node, APP)
    : checkoutStart(node, APP, import.meta.resolve("tsx"));
  const picture = process.platform === "win32" ? "favicon.ico" : "desktop.png";
  return makeIcon(
    { ...start, picture: join(PICTURES, picture) },
    thisComputer(appFolders(APP).shared),
  );
}

/**
 * Starts this process once more, as the person who ran `sudo`. The
 * second one makes the icon, and writes its own lines.
 *
 * @param uid - The person's account number.
 * @param gid - The number of the person's group.
 * @throws {IconError} When it could not be started, or failed.
 */
function makeAsPerson(uid: number, gid: number): void {
  const { status, error } = spawnSync(
    process.execPath,
    [...process.execArgv, ...process.argv.slice(1)],
    {
      cwd: APP,
      env: personsEnvironment(uid, process.env, existsSync),
      uid,
      gid,
      stdio: "inherit",
    },
  );
  if (status !== 0) {
    throw new IconError(
      "root could not have it made by the person who ran sudo" +
        `${error === undefined ? "" : ` (${error.message})`}.`,
    );
  }
}

try {
  await buildCommand({
    globalInstall: process.env["npm_config_global"] === "true",
    makeIcon: async (installed) => {
      const owner = iconOwner(process.getuid?.(), process.env);
      if (owner.kind === "nobody") {
        throw new IconError(
          "root runs this, and not through sudo, so nobody's desktop is " +
            "known.",
        );
      }
      if (owner.kind === "person") {
        makeAsPerson(owner.uid, owner.gid);
        return MADE_ELSEWHERE;
      }
      return makeOwnIcon(installed);
    },
    log: writeLine,
  }).parseAsync(process.argv);
} catch (error) {
  if (!(error instanceof IconError)) {
    throw error;
  }
  writeLine(`[icon] no desktop icon was made: ${error.message}`);
  process.exitCode = 1;
}
