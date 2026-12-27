/**
 * What the README tells a person on Linux to type, and where it says
 * the app's logs are. The install test reads both from the README
 * itself. So it types what a person is told to type, looks where a
 * person is told to look, and keeps neither in a second place.
 *
 * A command is found by the headings it stands under, and by how its
 * block begins. Install, Update and Uninstall each have a part for every
 * way to install, under the same headings. So such a part is named with
 * its section. A README without the command, or with two like it, stops
 * the test with a sentence that says which. A test of the gate reads the
 * real README the same way. So a change there that the install test
 * cannot follow fails the gate first.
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

/** What the README says of each way to install the app. */
export interface WayCommands {
  /** Installs it. */
  readonly install: string;
  /** Starts it. */
  readonly start: string;
  /** Where its logs are. */
  readonly logs: LogPlaces;
}

/** What it says of a way whose app is in a folder of the person's own. */
export interface FolderCommands extends WayCommands {
  /** The folder that the install goes into, as its `cd` names it. */
  readonly folder: string;
  /** Makes the icon, which such an install does not. */
  readonly icon: string;
}

/** What the README says to a person on Linux. */
export interface ReadmeCommands {
  /** Gets Node.js and npm, on a system of each family. */
  readonly prerequisites: Readonly<Record<Family, string>>;
  /** Asks Node.js for its version, then npm. */
  readonly check: string;
  /** From npm, which can also update the app, and remove it. */
  readonly npm: WayCommands & {
    readonly update: string;
    readonly uninstall: string;
  };
  /** From the download of a GitHub release. */
  readonly release: FolderCommands & {
    /** Verifies the download. */
    readonly verify: string;
  };
  /** From source, with git, which can also update the app. */
  readonly git: FolderCommands & {
    /** Gets git itself, on a system of each family that lacks it. */
    readonly itself: Readonly<Record<Family, string>>;
    readonly update: string;
  };
}

/** The headings of the ways to install, the same in each section. */
const FROM_NPM = "### From npm (Recommended)";
const FROM_RELEASE = "### From a GitHub Release";
const FROM_SOURCE = "### From Source (e.g. `git clone ...`)";

/** Where the test reads: each a heading, or a section's and one in it. */
const PLACES = {
  debian: ["#### Linux: Debian and Ubuntu"],
  redhat: ["#### Linux: Fedora and Red Hat"],
  check: ["#### Check"],
  installNpm: ["## Install", FROM_NPM],
  installRelease: ["## Install", FROM_RELEASE],
  verify: ["#### Verify the Download"],
  installSource: ["## Install", FROM_SOURCE],
  run: ["## Run"],
  updateNpm: ["## Update", FROM_NPM],
  updateSource: ["## Update", FROM_SOURCE],
  uninstallNpm: ["## Uninstall", FROM_NPM],
  logs: ["### Where the Logs Are"],
} as const;

/** One of those places. */
type Place = keyof typeof PLACES;

/** The command for git itself, in the sentence before the steps from source. */
const GET_GIT: Readonly<Record<Family, RegExp>> = {
  debian: /`([^`]+)` on Debian and Ubuntu/,
  redhat: /`([^`]+)` on Fedora and Red Hat/,
};

/** What starts the app from its own folder. */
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

/** The logs of an app in a folder of its own, each named in the text. */
const SOURCE_LOG = /`(logs\/[^`]+)`/g;

/**
 * Names a place as an error does.
 *
 * @param place - The place.
 * @returns Its headings, each in quotes.
 */
function named(place: Place): string {
  return PLACES[place].map((heading) => `"${heading}"`).join(", ");
}

/**
 * Reads what stands under a heading, and under the smaller headings
 * within it.
 *
 * @param lines - The lines to look through.
 * @param heading - The heading's line, whole.
 * @returns Those lines of them.
 */
function linesUnder(
  lines: ReadonlyArray<string>,
  heading: string,
): ReadonlyArray<string> {
  const level = heading.indexOf(" ");
  const found: Array<string> = [];
  let fenced = false;
  let under = false;
  for (const line of lines) {
    if (line.trimStart().startsWith(FENCE)) {
      fenced = !fenced;
    }
    /*- In a block, a number sign begins a comment. */
    const depth = fenced ? undefined : HEADING.exec(line)?.[1]?.length;
    if (depth !== undefined && depth <= level) {
      under = line === heading;
    } else if (under) {
      found.push(line);
    }
  }
  return found;
}

/**
 * Reads what stands at a place.
 *
 * @param readme - The README's text.
 * @param place - The place.
 * @returns The lines.
 */
function linesAt(readme: string, place: Place): ReadonlyArray<string> {
  let lines: ReadonlyArray<string> = readme.split("\n");
  for (const heading of PLACES[place]) {
    lines = linesUnder(lines, heading);
  }
  return lines;
}

/**
 * Finds the one block of commands at a place that begins a certain way.
 *
 * @param readme - The README's text.
 * @param place - The place.
 * @param begins - How the block begins.
 * @returns The block, as typed.
 * @throws {Error} When there is none, or more than one.
 */
function blockOf(readme: string, place: Place, begins: string): string {
  const blocks: Array<string> = [];
  let block: Array<string> | null = null;
  for (const line of linesAt(readme, place)) {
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
        `${named(place)} that begin with "${begins}", and the install test ` +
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
  const text = linesAt(readme, "installSource").join(" ");
  const command = GET_GIT[family].exec(text)?.[1];
  if (command === undefined) {
    throw new Error(
      `the README does not say under ${named("installSource")} how a system ` +
        `under ${named(family)} gets git`,
    );
  }
  return command;
}

/**
 * Reads the steps that install the app into a folder. The last of them
 * starts the app, and is taken off: the test starts it in a terminal of
 * its own.
 *
 * @param block - The steps, as typed.
 * @param place - Where they stand.
 * @returns The steps before the last, and the folder that they go into.
 * @throws {Error} When the last command is another, or they go into no
 *   folder.
 */
function intoFolder(
  block: string,
  place: Place,
): Pick<FolderCommands, "install" | "folder"> {
  const lines = block.split("\n");
  const last = lines.pop()?.replace(COMMENT, "");
  if (last !== NPM_START || lines.length === 0) {
    throw new Error(
      `the README's steps under ${named(place)} must end with ` +
        `"${NPM_START}": the install test starts the app in a terminal of ` +
        "its own",
    );
  }
  const install = lines.join("\n");
  const folder = /^cd ([\w.*/-]+)$/m.exec(install)?.[1];
  if (folder === undefined) {
    throw new Error(
      `the README's steps under ${named(place)} go into no folder`,
    );
  }
  return { install, folder };
}

/**
 * Reads where the README says the logs are.
 *
 * @param readme - The README's text.
 * @returns The places for an app from npm, and for one that is in a
 *   folder of the person's own.
 * @throws {Error} When either is not told, or not as the test reads it.
 */
function logPlaces(readme: string): {
  readonly npm: LogPlaces;
  readonly own: LogPlaces;
} {
  const lines = linesAt(readme, "logs");
  const [, regular, errors] =
    lines.map((line) => LINUX_LOGS.exec(line)).find((row) => row !== null) ??
    [];
  const [first, second, ...more] = [
    ...lines.join("\n").matchAll(SOURCE_LOG),
  ].map((found) => found[1]);
  if (regular === undefined || errors === undefined) {
    throw new Error(
      `the README has no row for Linux under ${named("logs")} that names ` +
        "both logs",
    );
  }
  if (first === undefined || second === undefined || more.length > 0) {
    throw new Error(
      `the README must name two logs in logs/ under ${named("logs")}, for ` +
        "an app in a folder of its own: the regular one, then the error log",
    );
  }
  return {
    npm: { regular, errors },
    own: { regular: first, errors: second },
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
  const block = (place: Place, begins: string): string =>
    blockOf(readme, place, begins);
  const steps = (place: Place, begins: string) =>
    intoFolder(block(place, begins), place);
  const logs = logPlaces(readme);
  /*- What is the same for each app in a folder of its own. */
  const own = { start: block("run", NPM_START), logs: logs.own };
  return {
    prerequisites: {
      debian: block("debian", "sudo apt "),
      redhat: block("redhat", "sudo dnf "),
    },
    check: block("check", "node "),
    npm: {
      install: block("installNpm", "sudo npm install "),
      start: block("run", APP_PACKAGE),
      update: block("updateNpm", "sudo npm install "),
      uninstall: block("uninstallNpm", "sudo npm uninstall "),
      logs: logs.npm,
    },
    release: {
      ...own,
      ...steps("installRelease", "tar "),
      verify: block("verify", "sha256sum "),
      icon: block("installSource", "npm run desktop-icon"),
    },
    git: {
      ...own,
      ...steps("installSource", "git clone "),
      itself: {
        debian: gitItself(readme, "debian"),
        redhat: gitItself(readme, "redhat"),
      },
      icon: block("installSource", "npm run desktop-icon"),
      update: block("updateSource", "git pull"),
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
