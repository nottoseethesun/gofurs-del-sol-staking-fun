/**
 * The install test from one end to the other. Each install, one way on
 * one system, gets a brand-new container of that system, which is
 * deleted at the end, whatever came of the test. An install that fails
 * does not keep the others from being tried.
 *
 * What the README's commands install is this copy of the app. A
 * stand-in for each way sees to it, and the commands stay as they are:
 *
 * | The way        | The stand-in                                           |
 * | -------------- | ------------------------------------------------------ |
 * | From npm       | A registry on this computer that has the app's         |
 * |                | package, and sends npm on to the real one for all else |
 * |                | (`registry.ts`). A device of LXD's leads to it.        |
 * | From a release | The two files that a release of this copy would have,  |
 * |                | in the folder that a person downloads them to.         |
 * | From source    | A git repository in the container that holds this      |
 * |                | copy. git is told to clone it in the place of GitHub's. |
 *
 * Everything the test reaches is handed in: `lxc`, the files, the clock,
 * the log. So the gate's tests hand in their own, and need no LXD.
 *
 * @module
 */
import type { ProgramEnd } from "crypto-price-fetchers/lib/lxd-system-test";
import { messageOf } from "../../lib/error-message.ts";
import type { Log } from "../../lib/log/log.ts";
import {
  containerFor,
  titleOf,
  type Install,
  type TestInstallOptions,
} from "./cli.ts";
import {
  computerIn,
  InstallFault,
  type Computer,
  type ContainerTools,
} from "./computer.ts";
import { downloadLatest } from "./download.ts";
import { clonedAddress, type ReadmeCommands } from "./readme.ts";
import { SYSTEMS, type LinuxSystem } from "./systems.ts";
import type { ExpectedApp, Trial } from "./trial.ts";
import { DOWNLOADS, gitWay, npmWay, releaseWay } from "./ways.ts";

/** This copy's package, while it is served to npm. */
export interface ServedPackage {
  /** The port of this computer it is served at. */
  readonly port: number;
  /** Ends the serving. */
  readonly close: () => Promise<void>;
}

/** What the test reaches. */
export interface InstallTools extends ContainerTools {
  /** Launches a new container of a system, and waits until it has booted. */
  readonly launch: (container: string, system: LinuxSystem) => Promise<void>;
  /** Deletes a container, running or not. */
  readonly remove: (container: string) => Promise<ProgramEnd>;
  /** Copies this copy of the app into a git repository there. */
  readonly copyRepository: (container: string, folder: string) => Promise<void>;
  /** Makes the two files of a release of this copy, and puts them there. */
  readonly handRelease: (container: string, folder: string) => Promise<void>;
  /**
   * Packs this copy, and serves it as npm's registry would, to an npm
   * that knows the registry by an address.
   */
  readonly servePackage: (address: string) => Promise<ServedPackage>;
  /** Waits. */
  readonly pause: (ms: number) => Promise<void>;
  /** The time, in ms. */
  readonly now: () => number;
  /** Whether a stop was asked for. */
  readonly stopAsked: () => boolean;
  /** Where the test tells what it does. */
  readonly log: Log;
}

/** What is tested. */
export interface Subject {
  /** What the README says. */
  readonly commands: ReadmeCommands;
  /** What the installed app must be. */
  readonly expected: ExpectedApp;
  /** Where GitHub tells of the project's latest release. */
  readonly latestRelease: string;
}

/** The port in the container at which npm finds the stand-in. */
const REGISTRY_PORT = 4873;

/** The folder in the container of the repository that git clones. */
const REPOSITORY = "/var/tmp/gofurs-del-sol-staking-fun";

/**
 * Does a piece of the test's own preparation.
 *
 * @param what - What it does.
 * @param work - The work.
 * @returns What the work gives.
 * @throws {InstallFault} When it fails.
 */
async function prepared<T>(what: string, work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (error) {
    /*- A step of the LXD helper's puts what a program wrote below its
        own words, after a colon. */
    const [words = "", ...wrote] = messageOf(error).split("\n");
    throw new InstallFault(
      `${what} failed: ${words.replace(/:$/, "")}`,
      wrote.join("\n"),
      { cause: error },
    );
  }
}

/**
 * Has npm in the container find this copy of the app under its name.
 *
 * @param computer - The new computer.
 * @param tools - What the test reaches.
 * @param serving - Takes the package as soon as it is served, so that
 *   the serving ends whatever comes of the steps after it.
 */
async function serveToNpm(
  computer: Computer,
  tools: InstallTools,
  serving: (served: ServedPackage) => void,
): Promise<void> {
  const address = `http://127.0.0.1:${REGISTRY_PORT}`;
  const what = "handing this copy to npm";
  const served = await prepared(what, tools.servePackage(address));
  serving(served);
  await computer.addDevice(what, [
    "registry",
    "proxy",
    `listen=tcp:127.0.0.1:${REGISTRY_PORT}`,
    `connect=tcp:127.0.0.1:${served.port}`,
    "bind=instance",
  ]);
  await computer.setUp(what, [
    "npm",
    "config",
    "set",
    "registry",
    `${address}/`,
    "--location=global",
  ]);
}

/**
 * Has git in the container clone this copy of the app in the place of
 * GitHub's.
 *
 * @param container - The container's name.
 * @param computer - The new computer.
 * @param tools - What the test reaches.
 * @param install - The README's steps from source.
 */
async function handToGit(
  container: string,
  computer: Computer,
  tools: InstallTools,
  install: string,
): Promise<void> {
  const what = "handing this copy to git";
  await prepared(what, tools.copyRepository(container, REPOSITORY));
  await computer.type(
    what,
    `git config --global url.${REPOSITORY}.insteadOf ${clonedAddress(install)}`,
  );
}

/**
 * Deletes an install's container, or says how to, when it is kept.
 *
 * @param install - The install.
 * @param keep - Whether it is kept.
 * @param tools - What the test reaches.
 * @returns Whether all is left as asked: `false` when the container
 *   could not be deleted.
 */
async function leave(
  install: Install,
  keep: boolean,
  { remove, log }: InstallTools,
): Promise<boolean> {
  const container = containerFor(install);
  const byHand = `lxc delete --force ${container}`;
  if (keep) {
    log.info(
      `[test-install] ${titleOf(install)}: the container is kept. "lxc exec ` +
        `${container} -- su --login ubuntu" opens it, and "${byHand}" ` +
        "deletes it.",
    );
    return true;
  }
  const { status, output } = await remove(container);
  if (status !== 0) {
    log.error(
      `[test-install] ${titleOf(install)}: the container could not be ` +
        `deleted, so delete it by "${byHand}": ${output.trim()}`,
    );
  }
  return status === 0;
}

/**
 * Tells why an install was not tested to its end. Below a fault comes
 * what the program wrote, line by line. A mistake of the test's own
 * comes with its stack.
 *
 * @param install - The install.
 * @param error - What was thrown.
 * @param tools - What the test reaches.
 */
function tell(
  install: Install,
  error: unknown,
  { log, stopAsked }: InstallTools,
): void {
  const from = `[test-install] ${titleOf(install)}: `;
  if (stopAsked()) {
    log.info(`${from}stopped before its end`);
    return;
  }
  if (!(error instanceof InstallFault)) {
    log.error(`${from}${messageOf(error)}`, error);
    return;
  }
  log.error(`${from}${error.message}`);
  for (const line of error.wrote) {
    log.info(`${from}  | ${line}`);
  }
}

/** How the checks of an install ended. */
interface Checked {
  /** Whether every check held. */
  readonly held: boolean;
  /** Whether its container was made. */
  readonly made: boolean;
}

/**
 * Takes one install through its checks, in a container of its own, and
 * ends the serving of the package. The container stays.
 *
 * @param install - The install.
 * @param published - Whether what npm and GitHub hand out is installed.
 * @param subject - What is tested.
 * @param tools - What the test reaches.
 * @returns How they ended.
 */
async function checkInstall(
  install: Install,
  published: boolean,
  { commands, expected, latestRelease }: Subject,
  tools: InstallTools,
): Promise<Checked> {
  const { log, now, pause, stopAsked } = tools;
  const from = `[test-install] ${titleOf(install)}:`;
  const system = SYSTEMS[install.system];
  const container = containerFor(install);
  const began = now();
  const goOn = (): void => {
    if (stopAsked()) {
      throw new InstallFault("a stop was asked for");
    }
  };
  const begin = (what: string): void => {
    goOn();
    log.info(`${from} ${what}`);
  };
  const found = (what: string): void => {
    log.info(`${from}   ${what}`);
  };
  const served: Array<ServedPackage> = [];
  let made = false;
  try {
    begin(`creating a new container, ${container}`);
    /*- There is one of this name after a run with --keep, and after one
        that was killed. A deletion that fails means there was none. */
    if ((await tools.remove(container)).status === 0) {
      found("one of that name was there from another run, and is deleted");
    }
    goOn();
    await prepared("creating it", tools.launch(container, system));
    made = true;
    const computer = computerIn(container, tools, begin, goOn);
    const trial: Trial = {
      computer,
      system,
      expected,
      begin,
      found,
      pause,
      now,
    };
    if (install.way === "npm") {
      const standIn = async (): Promise<void> => {
        begin("handing this copy to npm");
        await serveToNpm(computer, tools, (one) => {
          served.push(one);
        });
      };
      await npmWay(trial, commands, published ? null : standIn);
    } else if (install.way === "release") {
      await releaseWay(trial, commands, async () => {
        if (published) {
          await downloadLatest(trial, latestRelease, DOWNLOADS);
          return;
        }
        const what = "handing over this copy's release files";
        begin(what);
        await prepared(what, tools.handRelease(container, DOWNLOADS));
      });
    } else {
      const standIn = async (): Promise<void> =>
        handToGit(container, computer, tools, commands.git.install);
      await gitWay(trial, commands, published ? null : standIn);
    }
    const seconds = Math.round((now() - began) / 1000);
    log.info(`${from} every check held, in ${seconds} s`);
    return { held: true, made };
  } catch (error) {
    tell(install, error, tools);
    return { held: false, made };
  } finally {
    for (const { close } of served) {
      await close();
    }
  }
}

/**
 * Tests one install in a container of its own, and deletes the
 * container.
 *
 * @param install - The install.
 * @param options - What the command was given.
 * @param subject - What is tested.
 * @param tools - What the test reaches.
 * @returns Whether every check held, and the container is gone or kept
 *   as asked.
 */
async function testInstall(
  install: Install,
  { keep = false, published = false }: TestInstallOptions,
  subject: Subject,
  tools: InstallTools,
): Promise<boolean> {
  const { held, made } = await checkInstall(install, published, subject, tools);
  if (!made) {
    /*- A launch that failed can leave a container all the same. Mostly
        there is none, and a deletion that fails then is no news. */
    await tools.remove(containerFor(install));
    return false;
  }
  return (await leave(install, keep, tools)) && held;
}

/**
 * Tests each install in turn.
 *
 * @param installs - The installs.
 * @param options - What the command was given.
 * @param subject - What is tested.
 * @param tools - What the test reaches.
 * @returns Whether every check of every install held.
 */
export async function testInstalls(
  installs: ReadonlyArray<Install>,
  options: TestInstallOptions,
  subject: Subject,
  tools: InstallTools,
): Promise<boolean> {
  const failed: Array<string> = [];
  for (const install of installs) {
    if (tools.stopAsked()) {
      return false;
    }
    if (!(await testInstall(install, options, subject, tools))) {
      failed.push(titleOf(install));
    }
  }
  if (tools.stopAsked()) {
    return false;
  }
  if (failed.length === 0) {
    tools.log.info(
      "[test-install] the app installs and works: " +
        installs.map(titleOf).join(", "),
    );
  } else {
    tools.log.error(`[test-install] FAILED: ${failed.join(", ")}`);
  }
  return failed.length === 0;
}
