/**
 * The ways to install the app, each from a new computer to an app that
 * was started, and, where the README has a command for it, updated and
 * removed again. Every command is the README's own (`readme.ts`).
 *
 * | Step                                 | From npm  | From a release | From source |
 * | ------------------------------------ | --------- | -------------- | ----------- |
 * | The computer has no Node.js yet      | yes       | yes            | yes         |
 * | Node.js and npm are installed        | yes       | yes            | yes         |
 * | git is installed                     | no        | no             | where the system lacks it |
 * | The download is verified             | no        | yes            | no          |
 * | The app is installed                 | yes       | yes            | yes         |
 * | npm took the tested packages         | yes       | no             | no          |
 * | The icon is there                    | by itself | by its command | by its command |
 * | The app runs, started by its command | yes       | yes            | yes         |
 * | The app runs, started by its icon    | yes       | yes            | yes         |
 * | A start while it runs ends by itself | yes       | yes            | yes         |
 * | The app is updated                   | yes       | no             | yes         |
 * | The app is removed                   | yes       | no             | no          |
 *
 * `npm ci` installs a release's packages. It takes the versions that
 * `package-lock.json` has, or fails, so the test does not look at them.
 *
 * @module
 */
import { satisfies } from "semver";
import { APP_PACKAGE } from "../../lib/app-name.ts";
import { CHECKOUT_NAME } from "../../lib/desktop-icon/starts.ts";
import { InstallFault } from "./computer.ts";
import {
  checkIcon,
  checkNoIcon,
  deleteIcon,
  makeDesktop,
  tryIcon,
} from "./icon.ts";
import { HOME, type HowRun } from "./person.ts";
import type { FolderCommands, ReadmeCommands } from "./readme.ts";
import { startAgain, tryApp } from "./running-app.ts";
import type { Trial } from "./trial.ts";

/**
 * Puts this copy of the app in the place of the one that npm or GitHub
 * hands out. `null` leaves theirs in place.
 */
export type StandIn = (() => Promise<void>) | null;

/** The new folder that a release's two files are downloaded to. */
export const DOWNLOADS = `${HOME}/gofurs-download`;

/** What `sha256sum` says of a tarball that is as its hash says. */
const VERIFIED = /^\S+\.tar\.gz: OK$/;

/** What starts the app on another port than its own. */
const ELSEWHERE = "--port 5050";

/**
 * Gets Node.js and npm onto the new computer, as the README says.
 *
 * @param trial - The test's parts.
 * @param commands - What the README says.
 * @throws {InstallFault} When the computer had them before, or has too
 *   old a Node.js afterward.
 */
async function getNode(
  { computer, system, expected, begin, found }: Trial,
  { prerequisites, check }: ReadmeCommands,
): Promise<void> {
  begin("looking at the new computer");
  const before = await computer.ask("command -v node npm");
  if (before.stdout !== "") {
    throw new InstallFault(
      "the new computer must have no Node.js yet, and has one",
      before.stdout,
    );
  }
  const said = await computer.ask('. /etc/os-release && echo "$PRETTY_NAME"');
  found(`it has ${said.stdout.trim()}, and no Node.js`);
  await computer.type(
    "typing the README's steps for Node.js and npm",
    prerequisites[system.family],
  );
  const versions = await computer.type(
    "typing the README's check of them",
    check,
  );
  const [node = "", npm = ""] = versions.trim().split("\n");
  if (!satisfies(node, expected.node) || npm === "") {
    throw new InstallFault(
      `the app runs on Node.js ${expected.node}, and the computer has ` +
        `Node.js "${node}" and npm "${npm}"`,
    );
  }
  found(`it has Node.js ${node} and npm ${npm}`);
}

/**
 * Gets git onto the new computer, as the README says, where the system
 * comes without it.
 *
 * @param trial - The test's parts.
 * @param commands - What the README says.
 */
async function getGit(
  { computer, system, found }: Trial,
  { git }: ReadmeCommands,
): Promise<void> {
  if ((await computer.ask("git --version")).status === 0) {
    return;
  }
  await computer.type(
    "typing the README's step for git",
    git.itself[system.family],
  );
  found("it had no git, and has it now");
}

/**
 * Starts the app twice more while it runs: by the same command, and on
 * another port.
 *
 * @param trial - The test's parts.
 * @param same - The command that started the app.
 * @param elsewhere - That command, with another port.
 * @param how - Where both are typed.
 * @returns The line that each of the two said, for the app's log.
 * @throws {InstallFault} When either does not end by itself, saying why.
 */
async function startTwiceMore(
  trial: Trial,
  same: string,
  elsewhere: string,
  how?: HowRun,
): Promise<ReadonlyArray<string>> {
  const lines = [
    await startAgain(
      trial,
      "typing the same command once more, while the app runs",
      same,
      how,
    ),
    await startAgain(trial, "typing it with another port", elsewhere, how),
  ];
  trial.found("each ended by itself, and said where the app runs");
  return lines;
}

/**
 * Reads which packages the installed app brought along.
 *
 * @param listed - What `npm ls` wrote of every global package: on each
 *   line a folder, a colon, and the package with its version.
 * @returns Each package, such as `ajv@8.20.0`.
 */
function packagesOfApp(listed: string): ReadonlyArray<string> {
  return listed.split("\n").flatMap((line) => {
    const [folder = "", taken] = line.split(":");
    return taken !== undefined && folder.includes(`/${APP_PACKAGE}/`)
      ? [taken]
      : [];
  });
}

/**
 * Checks that npm took the packages that the app was tested with, and
 * no newer one.
 *
 * @param trial - The test's parts.
 * @throws {InstallFault} When it took another, naming each.
 */
async function checkPackages({
  computer,
  expected: { packages },
  begin,
  found,
}: Trial): Promise<void> {
  if (packages === null) {
    return;
  }
  begin("looking at the packages that npm took");
  const { stdout, output } = await computer.ask(
    "npm ls --global --all --parseable --long",
  );
  const taken = packagesOfApp(stdout);
  if (taken.length === 0) {
    throw new InstallFault("npm must name the app's packages", output);
  }
  const others = taken.filter((one) => !packages.has(one));
  if (others.length > 0) {
    throw new InstallFault(
      "npm must take the versions that package-lock.json has, and took others",
      others.join("\n"),
    );
  }
  found(`npm took ${taken.length} packages, each in the tested version`);
}

/**
 * Installs the app from npm, and tries all of it.
 *
 * @param trial - The test's parts.
 * @param commands - What the README says.
 * @param standIn - Puts this copy in the place of npm's.
 * @throws {InstallFault} For the first thing that is not as it must be.
 */
export async function npmWay(
  trial: Trial,
  commands: ReadmeCommands,
  standIn: StandIn,
): Promise<void> {
  const { computer, expected, found } = trial;
  const { install, start, update, uninstall, logs } = commands.npm;
  await getNode(trial, commands);
  await standIn?.();
  await makeDesktop(trial);
  await computer.type("typing the README's install from npm", install);
  await checkPackages(trial);
  await checkIcon(trial, expected.name);
  await tryApp(trial, {
    what: `typing the README's command that starts the app: ${start}`,
    text: start,
    logs,
    meanwhile: () => startTwiceMore(trial, start, `${start} ${ELSEWHERE}`),
  });
  await tryIcon(trial, expected.name, logs);
  await deleteIcon(trial, expected.name);
  await computer.type("typing the README's update", update);
  await checkIcon(trial, expected.name);
  await computer.type("typing the README's uninstall", uninstall);
  const left = await computer.ask(`command -v ${APP_PACKAGE}`);
  if (left.stdout !== "") {
    throw new InstallFault(
      `the command must be gone, and is still at ${left.stdout.trim()}`,
    );
  }
  found("the app is removed");
}

/**
 * Tries an app that is in a folder of the person's own: by its command,
 * and by the icon that another command makes.
 *
 * @param trial - The test's parts.
 * @param commands - What the README says of its way.
 * @param folder - The app's folder, as a path.
 * @throws {InstallFault} For the first thing that is not as it must be.
 */
async function tryInFolder(
  trial: Trial,
  { start, icon, logs }: FolderCommands,
  folder: string,
): Promise<void> {
  const there = { folder };
  const logsThere = {
    regular: `${folder}/${logs.regular}`,
    errors: `${folder}/${logs.errors}`,
  };
  await checkNoIcon(trial);
  await tryApp(trial, {
    what: `typing the README's command that starts the app: ${start}`,
    text: start,
    how: there,
    logs: logsThere,
    /*- npm hands on what stands after the two hyphens. */
    meanwhile: () =>
      startTwiceMore(trial, start, `${start} -- ${ELSEWHERE}`, there),
  });
  await trial.computer.type(
    "typing the README's command for an icon",
    icon,
    there,
  );
  await checkIcon(trial, CHECKOUT_NAME);
  await tryIcon(trial, CHECKOUT_NAME, logsThere);
}

/**
 * Installs the app from the download of a release, and tries all of it.
 *
 * @param trial - The test's parts.
 * @param commands - What the README says.
 * @param download - Brings the release's two files into {@link DOWNLOADS}.
 * @throws {InstallFault} For the first thing that is not as it must be.
 */
export async function releaseWay(
  trial: Trial,
  commands: ReadmeCommands,
  download: () => Promise<void>,
): Promise<void> {
  const { computer, found } = trial;
  const { verify, install, folder } = commands.release;
  const there = { folder: DOWNLOADS };
  await getNode(trial, commands);
  await computer.type("making a new folder", `mkdir ${DOWNLOADS}`);
  await download();
  await makeDesktop(trial);
  const said = await computer.type(
    "typing the README's check of the download",
    verify,
    there,
  );
  if (!VERIFIED.test(said.trim())) {
    throw new InstallFault("the check of the download must say OK", said);
  }
  found(said.trim());
  await computer.type("typing the README's install from it", install, there);
  const entered = await computer.ask(`cd ${folder} && pwd`, there);
  await tryInFolder(trial, commands.release, entered.stdout.trim());
}

/**
 * Installs the app from source, and tries all of it.
 *
 * @param trial - The test's parts.
 * @param commands - What the README says.
 * @param standIn - Puts this copy in the place of GitHub's.
 * @throws {InstallFault} For the first thing that is not as it must be.
 */
export async function gitWay(
  trial: Trial,
  commands: ReadmeCommands,
  standIn: StandIn,
): Promise<void> {
  const { computer } = trial;
  const { install, folder, update } = commands.git;
  const app = `${HOME}/${folder}`;
  await getNode(trial, commands);
  await getGit(trial, commands);
  await standIn?.();
  await makeDesktop(trial);
  await computer.type("typing the README's install from source", install);
  await tryInFolder(trial, commands.git, app);
  await computer.type("typing the README's update", update, { folder: app });
}
