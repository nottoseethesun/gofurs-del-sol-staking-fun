/**
 * A person at a container's keyboard, as arguments of LXD's `lxc`.
 *
 * The person is `ubuntu`, the ordinary account of Ubuntu's image, which
 * may use `sudo`. On another system the test has one made that is the
 * same (`launch.ts`). What the person types runs in a new terminal: a
 * login shell, in the home folder unless another is named. So a step
 * stands only on what the steps before it left on the computer.
 *
 * A text is typed whole, as one argument, and is never built here. It is
 * the README's own block. The shell stops at the first command of it
 * that fails, also inside a pipe. A person would see that failure too.
 *
 * @module
 */
import { GUEST_USER } from "crypto-price-fetchers/lib/lxd-system-test";

/** The person's account. */
export const ACCOUNT = "ubuntu";

/** The person's home folder. */
export const HOME = GUEST_USER.home;

/** How a command is run. */
export interface HowRun {
  /** The folder it runs in; the person's home when left out. */
  readonly folder?: string;
  /** What is set for it alone, each as `NAME=value`. */
  readonly settings?: ReadonlyArray<string>;
  /** Whether it has a keyboard and a screen of its own. */
  readonly terminal?: boolean;
}

/**
 * Has the person run a command.
 *
 * @param container - The container.
 * @param command - The program and its arguments.
 * @param how - Where it runs, and with what.
 * @returns The arguments of `lxc`.
 */
export function asPerson(
  container: string,
  command: ReadonlyArray<string>,
  how: HowRun = {},
): Array<string> {
  const { folder = HOME, settings = [], terminal = false } = how;
  const environment = [
    `HOME=${HOME}`,
    `USER=${ACCOUNT}`,
    `LOGNAME=${ACCOUNT}`,
    ...settings,
  ];
  return [
    "exec",
    container,
    terminal ? "--force-interactive" : "--force-noninteractive",
    "--user",
    GUEST_USER.id,
    "--group",
    GUEST_USER.id,
    "--cwd",
    folder,
    ...environment.flatMap((setting) => ["--env", setting]),
    "--",
    ...command,
  ];
}

/**
 * Has the person type a text in a new terminal.
 *
 * @param container - The container.
 * @param text - What is typed: one command, or several lines of them.
 * @param how - Where it is typed, and with what.
 * @returns The arguments of `lxc`.
 */
export function typing(
  container: string,
  text: string,
  how: HowRun = {},
): Array<string> {
  return asPerson(
    container,
    ["bash", "--login", "-c", `set -e -o pipefail\n${text}`],
    how,
  );
}
