/**
 * What the README tells a person on Linux to type, and where it says
 * the app's logs are. The install test reads both from the README
 * itself. So it types what a person is told to type, looks where a
 * person is told to look, and keeps neither in a second place.
 *
 * A command is found by the heading it stands under, and by how its
 * block begins. A README without it, or with two like it, stops the test
 * with a sentence that says which. A test of the gate reads the real
 * README the same way. So a change there that the install test cannot
 * follow fails the gate first.
 *
 * @module
 */
import { APP_PACKAGE } from "../../lib/app-name.ts";
import type { Family } from "./systems.ts";

/** Where the README says that the app keeps its two logs. */
export interface LogPlaces {
  /** The regular log. */
  readonly regular: string;
  /** The error log. */
  readonly errors: string;
}

/** What the README says of one of the two ways to install the app. */
export interface WayCommands {
  /** Installs it. */
  readonly install: string;
  /** Starts it. */
  readonly start: string;
  /** Replaces it with the newest version. */
  readonly update: string;
  /** Where its logs are. */
  readonly logs: LogPlaces;
}

/** What the README says to a person on Linux. */
export interface ReadmeCommands {
  /** Gets Node.js and npm, on a system of each family. */
  readonly prerequisites: Readonly<Record<Family, string>>;
  /** Asks Node.js for its version, then npm. */
  readonly check: string;
  /** From npm, which can also remove the app. */
  readonly npm: WayCommands & { readonly uninstall: string };
  /** From source, with git. */
  readonly git: WayCommands & {
    /** Gets git itself, on a system of each family that lacks it. */
    readonly itself: Readonly<Record<Family, string>>;
    /** The folder the app is cloned into, from where git is run. */
    readonly folder: string;
    /** Makes the icon, which an install from source does not. */
    readonly icon: string;
  };
}

/** The headings the test reads under. */
const HEADINGS = {
  debian: "#### Linux: Debian and Ubuntu",
  redhat: "#### Linux: Fedora and Red Hat",
  check: "#### Check",
  fromNpm: "### From npm (Recommended)",
  fromSource: "### From Source",
  run: "## Run",
  update: "## Update",
  uninstall: "## Uninstall",
  logs: "### Where the Logs Are",
} as const;

/** The command for git itself, in the sentence before the steps from source. */
const GET_GIT: Readonly<Record<Family, RegExp>> = {
  debian: /`([^`]+)` on Debian and Ubuntu/,
  redhat: /`([^`]+)` on Fedora and Red Hat/,
};

/** What starts the app from source. */
const NPM_START = "npm start";

/** The mark that opens and closes a block, and a block of commands. */
const FENCE = "```";
const COMMANDS = "```bash";

/** A heading: its number signs, then its text. */
const HEADING = /^(#{1,6}) /;

/** A comment after a command. */
const COMMENT = /\s+#.*$/;

/** The table's row on the logs of an app installed on Linux. */
const LINUX_LOGS = /^\| Linux +\| `([^`]+)` +\| `([^`]+)` +\|$/;

/** The logs of an app that runs from source, each named in the text. */
const SOURCE_LOG = /`(logs\/[^`]+)`/g;

/**
 * Reads what stands under a heading, and under the smaller headings
 * within it.
 *
 * @param readme - The README's text.
 * @param heading - The heading's line, whole.
 * @returns The lines.
 */
function linesUnder(readme: string, heading: string): Array<string> {
  const level = heading.indexOf(" ");
  const lines: Array<string> = [];
  let fenced = false;
  let under = false;
  for (const line of readme.split("\n")) {
    if (line.trimStart().startsWith(FENCE)) {
      fenced = !fenced;
    }
    /*- In a block, a number sign begins a comment. */
    const depth = fenced ? undefined : HEADING.exec(line)?.[1]?.length;
    if (depth !== undefined && depth <= level) {
      under = line === heading;
    } else if (under) {
      lines.push(line);
    }
  }
  return lines;
}

/**
 * Finds the one block of commands under a heading that begins a certain
 * way.
 *
 * @param readme - The README's text.
 * @param heading - The heading's line, whole.
 * @param begins - How the block begins.
 * @returns The block, as typed.
 * @throws {Error} When there is none, or more than one.
 */
function blockOf(readme: string, heading: string, begins: string): string {
  const blocks: Array<string> = [];
  let block: Array<string> | null = null;
  for (const line of linesUnder(readme, heading)) {
    if (block === null) {
      block = line === COMMANDS ? [] : null;
    } else if (line === FENCE) {
      blocks.push(block.join("\n"));
      block = null;
    } else {
      block.push(line);
    }
  }
  const found = blocks.filter((text) => text.startsWith(begins));
  const [only] = found;
  if (only === undefined || found.length !== 1) {
    throw new Error(
      `the README has ${found.length} blocks of commands under ` +
        `"${heading}" that begin with "${begins}", and the install test ` +
        "types exactly one",
    );
  }
  return only;
}

/**
 * Finds the command that gets git itself, which stands in a sentence.
 *
 * @param readme - The README's text.
 * @param family - Whose command.
 * @returns The command.
 * @throws {Error} When the sentence does not name one.
 */
function gitItself(readme: string, family: Family): string {
  const text = linesUnder(readme, HEADINGS.fromSource).join(" ");
  const command = GET_GIT[family].exec(text)?.[1];
  if (command === undefined) {
    throw new Error(
      `the README does not say under "${HEADINGS.fromSource}" how a system ` +
        `under "${HEADINGS[family]}" gets git`,
    );
  }
  return command;
}

/**
 * Takes the last command off the steps from source: the one that starts
 * the app. The test starts it in a terminal of its own.
 *
 * @param block - The steps, as typed.
 * @returns The steps before it.
 * @throws {Error} When the last command is another.
 */
function withoutStart(block: string): string {
  const lines = block.split("\n");
  const last = lines.pop()?.replace(COMMENT, "");
  if (last !== NPM_START || lines.length === 0) {
    throw new Error(
      `the README's steps from source must end with "${NPM_START}": the ` +
        "install test starts the app in a terminal of its own",
    );
  }
  return lines.join("\n");
}

/**
 * Reads the folder that the steps from source go into.
 *
 * @param install - The steps, as typed.
 * @returns The folder's name.
 * @throws {Error} When they go into none.
 */
function enteredFolder(install: string): string {
  const folder = /^cd ([\w.-]+)$/m.exec(install)?.[1];
  if (folder === undefined) {
    throw new Error("the README's steps from source go into no folder");
  }
  return folder;
}

/**
 * Reads where the README says the logs are.
 *
 * @param readme - The README's text.
 * @returns The places for an app from npm, and for one from source.
 * @throws {Error} When either is not told, or not as the test reads it.
 */
function logPlaces(readme: string): {
  readonly npm: LogPlaces;
  readonly git: LogPlaces;
} {
  const lines = linesUnder(readme, HEADINGS.logs);
  const [, regular, errors] =
    lines.map((line) => LINUX_LOGS.exec(line)).find((row) => row !== null) ??
    [];
  const [first, second, ...more] = [
    ...lines.join("\n").matchAll(SOURCE_LOG),
  ].map((found) => found[1]);
  if (regular === undefined || errors === undefined) {
    throw new Error(
      `the README has no row for Linux under "${HEADINGS.logs}" that names ` +
        "both logs",
    );
  }
  if (first === undefined || second === undefined || more.length > 0) {
    throw new Error(
      `the README must name two logs in logs/ under "${HEADINGS.logs}", for ` +
        "an app that runs from source: the regular one, then the error log",
    );
  }
  return {
    npm: { regular, errors },
    git: { regular: first, errors: second },
  };
}

/**
 * Reads what the README says to a person on Linux.
 *
 * @param readme - The README's text.
 * @returns The commands, and the places of the logs.
 * @throws {Error} For the first that is not there, or not once.
 */
export function readmeCommands(readme: string): ReadmeCommands {
  const block = (heading: keyof typeof HEADINGS, begins: string): string =>
    blockOf(readme, HEADINGS[heading], begins);
  const fromSource = withoutStart(block("fromSource", "git clone "));
  const logs = logPlaces(readme);
  return {
    prerequisites: {
      debian: block("debian", "sudo apt "),
      redhat: block("redhat", "sudo dnf "),
    },
    check: block("check", "node "),
    npm: {
      install: block("fromNpm", "sudo npm install "),
      start: block("run", APP_PACKAGE),
      update: block("update", "sudo npm install "),
      uninstall: block("uninstall", "sudo npm uninstall "),
      logs: logs.npm,
    },
    git: {
      itself: {
        debian: gitItself(readme, "debian"),
        redhat: gitItself(readme, "redhat"),
      },
      install: fromSource,
      folder: enteredFolder(fromSource),
      icon: block("fromSource", "npm run desktop-icon"),
      start: block("run", NPM_START),
      update: block("update", "git pull"),
      logs: logs.git,
    },
  };
}

/**
 * Reads the address that the steps from source clone.
 *
 * @param install - The steps, as typed.
 * @returns The address.
 * @throws {Error} When they clone none.
 */
export function clonedAddress(install: string): string {
  const address = /^git clone (\S+)$/m.exec(install)?.[1];
  if (address === undefined) {
    throw new Error("the README's steps from source clone no address");
  }
  return address;
}
