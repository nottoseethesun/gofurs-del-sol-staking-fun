/**
 * Test helper: a new computer for the install test
 * (`scripts/test-install/`), without LXD. It takes the calls of `lxc`,
 * and answers each text that is typed as a computer does on which all is
 * as the README promises. A test breaks one thing at a time: it hands in
 * an answer of its own to some of the texts.
 *
 * Its clock moves only while the install test waits. So a wait of
 * minutes takes no time.
 *
 * @module
 */
import type { ProgramEnd } from "crypto-price-fetchers/lib/lxd-system-test";
import { APP_NAME, APP_PACKAGE } from "../../lib/app-name.ts";
import type { Install, Way } from "../../scripts/test-install/cli.ts";
import type { Terminal } from "../../scripts/test-install/computer.ts";
import { readmeCommands } from "../../scripts/test-install/readme.ts";
import type {
  InstallTools,
  Subject,
} from "../../scripts/test-install/scenario.ts";
import { levelsInto, type KeptLine } from "./base-log.ts";
import { repositoryText } from "./scripts-repository.ts";

/** A text that was typed, and where. */
export interface Typed {
  /** The container. */
  readonly container: string;
  /** The folder. */
  readonly folder: string;
  /** The text. */
  readonly text: string;
}

/** The computer, and what the install test did with it. */
export interface FakeComputer {
  /** What the install test reaches. */
  readonly tools: InstallTools;
  /** What it logged. */
  readonly lines: Array<KeptLine>;
  /** Each text a person typed, in order, those of a terminal among them. */
  readonly typed: Array<Typed>;
  /** Each program run as root, and each device given, in order. */
  readonly setUp: Array<string>;
  /** What became of the containers and of the served package, in order. */
  readonly events: Array<string>;
  /** The image that each container was launched from, in order. */
  readonly images: Array<string>;
}

/** What a test breaks. */
export interface Broken {
  /** Answers a text in the place of the computer; nothing to leave it. */
  readonly answer?: (text: string) => Partial<ProgramEnd> | undefined;
  /** What the app exits with after Ctrl+C; `undefined` when it goes on. */
  readonly exit?: () => number | undefined;
  /** Whether a start of the app ends by itself, with this exit code. */
  readonly endsWith?: number;
  /** Whether a stop was asked for. */
  readonly stopAsked?: () => boolean;
  /** What launching a container does first. */
  readonly launching?: () => void;
  /** How deleting a container that is there ends. */
  readonly removed?: ProgramEnd;
  /** What deleting a container does first. */
  readonly removing?: () => void;
  /** Whether a container of each name is there before the test. */
  readonly leftBefore?: boolean;
  /**
   * How a program that is run as root ends, or a device that is given;
   * nothing for a good end.
   */
  readonly setUpEnds?: (command: string) => ProgramEnd | undefined;
}

/** The address the app opens at. */
const ADDRESS = "http://127.0.0.1:4747";

/** The app's page: its title, and two files it names. */
const PAGE =
  `<title>${APP_NAME}</title>` +
  '<link rel="stylesheet" href="/styles.css" />' +
  '<a href="/user-manual.html#faq">FAQ</a>';

/** What the app says of itself. */
export const SAYS = {
  name: APP_NAME,
  version: "1.2.3",
  coinLogo: "/token-logo.png",
  stakingLogo: "/staking-token-logo.png",
};

/**
 * What a request must say, to be answered as the app's own page is where
 * the answer goes by the settings in a person's browser.
 */
const FROM_THE_PAGE = [
  `--header 'origin: ${ADDRESS}'`,
  "--header 'x-gofurs: 1'",
  "--data '{}'",
];

/** The folder of an app that was unpacked from a release's download. */
export const UNPACKED = `/home/ubuntu/gofurs-download/${APP_PACKAGE}-1.2.3`;

/** What each address of the running app answers with. */
const SERVED: Readonly<Record<string, string>> = {
  "/": PAGE,
  "/api/app": JSON.stringify(SAYS),
  "/api/overview": "{}",
  "/styles.css": "body {}",
  "/token-logo.png": "PNG",
  "/staking-token-logo.png": "PNG",
  "/user-manual.html": "<title>User Manual</title>",
};

/** Where GitHub tells of the latest release. */
export const LATEST_RELEASE = "https://api.example/releases/latest";

/** The packages that the app was tested with. */
export const TESTED = ["ajv@8.20.0", "@solana/kit@8.5.0"];

/** What `npm ls` writes of an install that took those. */
export const LISTED = [
  "/usr/lib:lib@",
  `/usr/lib/node_modules/${APP_PACKAGE}:${APP_PACKAGE}@1.2.3`,
  ...TESTED.map(
    (one) => `/usr/lib/node_modules/${APP_PACKAGE}/node_modules/x:${one}`,
  ),
  "/usr/lib/node_modules/npm/node_modules/ajv:ajv@6.0.0",
  "",
].join("\n");

/** The first line of a run's log. */
const STARTS = `2026-10-07T12:00:00.000Z [staking] ${APP_NAME} 1.2.3 starts`;

/** The last line of the log of a run that ended in order. */
const SHUT_DOWN = "2026-10-07T12:00:09.000Z [staking] shut down";

/** A log of one orderly run, while which no other start was made. */
export const LOG_OF_A_RUN = [STARTS, SHUT_DOWN, ""].join("\n");

/** What a small question is answered with, by how it is asked. */
const SMALL: ReadonlyArray<readonly [asked: RegExp, answer: string]> = [
  [/^node --version/, "v26.15.1\n11.21.3\n"],
  [/^npm ls /, LISTED],
  [/^sha256sum /, `${APP_PACKAGE}-1.2.3.tar.gz: OK\n`],
  [/^cd \S+-\*\/ && pwd$/, `${UNPACKED}\n`],
  [/^git --version$/, "git version 2.43.0\n"],
  [/\/etc\/os-release/, "A Linux System 1.2\n"],
  [/^stat /, "ubuntu 755\n"],
  [/^cat \/tmp\//, PAGE],
];

/** A text that starts the app. */
const START = /^(?:gofurs-del-sol-staking-fun|npm start|eval )/;

/**
 * Writes what a start says when it finds the app running.
 *
 * @param pid - That start's process.
 * @returns Its line.
 */
function runsAlready(pid: number): string {
  return (
    `2026-10-07T12:00:05.000Z [staking] ${APP_NAME} runs already, at ` +
    `${ADDRESS}, as process 7 since 2026-10-07T12:00:01.000Z. One copy runs ` +
    `at a time, so this start, process ${pid}, ends here.`
  );
}

/**
 * Names an install on Ubuntu, the system that most tests take.
 *
 * @param way - The way.
 * @returns The install.
 */
export function onUbuntu(way: Way): Install {
  return { system: "ubuntu", way };
}

/** What is tested: the real README's commands, and the app above. */
export function subject(): Subject {
  return {
    commands: readmeCommands(repositoryText("README.md")),
    expected: {
      name: SAYS.name,
      version: SAYS.version,
      address: ADDRESS,
      node: ">=26",
      packages: new Set(TESTED),
    },
    latestRelease: LATEST_RELEASE,
  };
}

/**
 * Says how a program ended.
 *
 * @param stdout - What it wrote.
 * @param status - Its exit code.
 * @returns Its end.
 */
export function ended(stdout: string, status = 0): ProgramEnd {
  return { status, stdout, output: stdout };
}

/**
 * Writes what `curl` does for the install test: what an address answers
 * with, then a line of its status and its size.
 *
 * @param text - What it answers with.
 * @param status - The HTTP status.
 * @returns What `curl` wrote.
 */
export function curled(text: string, status = 200): string {
  return `${text}\n${status} ${text.length}`;
}

/**
 * Answers a text as the computer does.
 *
 * @param text - The text.
 * @param running - Whether the app runs.
 * @param again - What each start said that was made while it ran. This
 *   text's own is added.
 * @returns What comes of it.
 */
function answered(
  text: string,
  running: boolean,
  again: Array<string>,
): ProgramEnd {
  const path = new RegExp(`'${ADDRESS}(/[^']*)'$`).exec(text)?.[1];
  if (path !== undefined) {
    const body = SERVED[path];
    if (!running) {
      return ended("", 7);
    }
    if (
      path === "/api/overview" &&
      !FROM_THE_PAGE.every((option) => text.includes(option))
    ) {
      return ended(curled("not from the page", 403));
    }
    return ended(body === undefined ? curled("", 404) : curled(body));
  }
  const small = SMALL.find(([asked]) => asked.test(text));
  if (small !== undefined) {
    return ended(small[1]);
  }
  if (text.startsWith("cat ")) {
    return ended([STARTS, ...again, SHUT_DOWN, ""].join("\n"));
  }
  if (START.test(text) && running) {
    const line = runsAlready(100 + again.length);
    again.push(line);
    /*- A terminal shows the line in color. */
    return ended(`\x1b[38;2;0;191;255m${line}\x1b[0m\n`);
  }
  return ended("");
}

/**
 * Makes the computer.
 *
 * @param broken - What is not as the README promises.
 * @returns The computer.
 */
export function fakeComputer(broken: Broken = {}): FakeComputer {
  const lines: Array<KeptLine> = [];
  const typed: Array<Typed> = [];
  const setUp: Array<string> = [];
  const events: Array<string> = [];
  const images: Array<string> = [];
  const again: Array<string> = [];
  /*- The containers that this test launched and has not deleted. */
  const there = new Set<string>();
  let running = false;
  let time = 0;

  /** Reads an `lxc exec` that types a text, or asks with one. */
  const typedIn = (args: ReadonlyArray<string>): Typed => ({
    container: args[1] ?? "",
    folder: args[args.indexOf("--cwd") + 1] ?? "",
    text: (args.at(-1) ?? "").replace("set -e -o pipefail\n", ""),
  });

  const openTerminal = (args: ReadonlyArray<string>): Terminal => {
    typed.push(typedIn(args));
    let end: (exit: number | null) => void = () => undefined;
    const program = new Promise<number | null>((resolve) => {
      end = resolve;
    });
    running = broken.endsWith === undefined;
    if (broken.endsWith !== undefined) {
      end(broken.endsWith);
    }
    return {
      press: (keys) => {
        const exit = broken.exit === undefined ? 130 : broken.exit();
        if (keys === "\x03" && exit !== undefined) {
          running = false;
          end(exit);
        }
      },
      screen: () => "the app's last line\n",
      ended: program,
      close: () => {
        running = false;
        events.push("terminal closed");
      },
    };
  };

  const tools: InstallTools = {
    lxc: async (args) => {
      if (args[0] !== "exec" || !args.includes("--user")) {
        const from = args.indexOf("--") + 1;
        const command = args.slice(args[0] === "exec" ? from : 0).join(" ");
        setUp.push(command);
        return broken.setUpEnds?.(command) ?? ended("");
      }
      const one = typedIn(args);
      if (args.includes("--login")) {
        typed.push(one);
      }
      const own = broken.answer?.(one.text);
      const usual = answered(one.text, running, again);
      return own === undefined
        ? usual
        : { ...usual, output: own.stdout ?? usual.output, ...own };
    },
    openTerminal,
    launch: async (container, { image }) => {
      broken.launching?.();
      events.push(`launched ${container}`);
      images.push(image);
      there.add(container);
    },
    remove: async (container) => {
      broken.removing?.();
      events.push(`deleted ${container}`);
      const known = there.delete(container) || broken.leftBefore === true;
      return known
        ? (broken.removed ?? ended(""))
        : ended("Error: Instance not found", 1);
    },
    copyRepository: async (container, folder) => {
      events.push(`copied to ${container}:${folder}`);
    },
    handRelease: async (container, folder) => {
      events.push(`release handed to ${container}:${folder}`);
    },
    servePackage: async (address) => {
      events.push(`served ${APP_PACKAGE} as ${address}`);
      return {
        port: 50_123,
        close: async () => {
          events.push("serving ended");
        },
      };
    },
    pause: async (ms) => {
      time += ms;
    },
    now: () => time,
    stopAsked: broken.stopAsked ?? (() => false),
    log: levelsInto(lines),
  };
  return { tools, lines, typed, setUp, events, images };
}
