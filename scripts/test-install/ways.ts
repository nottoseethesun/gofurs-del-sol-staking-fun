/**
 * The two ways to install the app, each from a new computer to an app
 * that was started, updated, and, from npm, removed again. Every
 * command is the README's own (`readme.ts`).
 *
 * | Step                                | From npm | From source |
 * | ----------------------------------- | -------- | ----------- |
 * | The computer has no Node.js yet     | yes      | yes         |
 * | Node.js and npm are installed       | yes      | yes         |
 * | git is installed                    | no       | where the system lacks it |
 * | The app is installed                | yes      | yes         |
 * | The icon is there                   | by itself | by its command |
 * | The app runs, started by its command | yes     | yes         |
 * | The app runs, started by its icon   | yes      | yes         |
 * | A start while it runs ends by itself | yes     | yes         |
 * | The app is updated                  | yes      | yes         |
 * | The app is removed                  | yes      | by deleting its folder |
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
import type { ReadmeCommands } from "./readme.ts";
import { startAgain, tryApp } from "./running-app.ts";
import type { Trial } from "./trial.ts";

/**
 * Puts this copy of the app in the place of the one that npm or GitHub
 * hands out. `null` leaves theirs in place.
 */
export type StandIn = (() => Promise<void>) | null;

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
  const { install, folder, icon, start, update, logs } = commands.git;
  const there = { folder: `${HOME}/${folder}` };
  const logsThere = {
    regular: `~/${folder}/${logs.regular}`,
    errors: `~/${folder}/${logs.errors}`,
  };
  await getNode(trial, commands);
  await getGit(trial, commands);
  await standIn?.();
  await makeDesktop(trial);
  await computer.type("typing the README's install from source", install);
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
  await computer.type("typing the README's command for an icon", icon, there);
  await checkIcon(trial, CHECKOUT_NAME);
  await tryIcon(trial, CHECKOUT_NAME, logsThere);
  await computer.type("typing the README's update", update, there);
}
