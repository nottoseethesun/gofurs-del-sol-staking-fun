/**
 * The installed app, started, looked at and stopped.
 *
 * It is started in a terminal, and asked what a person's browser would
 * ask it, by `curl` on the same computer: the app answers no other. So
 * the app's HTML is asked for, with each file it names, the User Manual
 * and the Disclosure, and the pool's figures, which come from the chain.
 * Then Ctrl+C stops it, as a person would. It must end in order, answer
 * no more, and leave its log where the README says.
 *
 * While it runs, it is started again. One copy runs at a time, so each
 * such start must end by itself, and say where the app runs, both where
 * it was typed and in the app's log.
 *
 * The tokens' logos are not required. The host of one may refuse a
 * computer, and the app does without it. The test says of each logo
 * whether it was fetched.
 *
 * @module
 */
import { ACTION_HEADER } from "../../lib/http/guard.ts";
import { API_PATHS } from "../../lib/staking/api-paths.ts";
import { InstallFault, type Terminal } from "./computer.ts";
import type { HowRun } from "./person.ts";
import type { LogPlaces } from "./readme.ts";
import type { Trial } from "./trial.ts";

/** One start of the app. */
export interface AppStart {
  /** The step's name, as the test's log tells it. */
  readonly what: string;
  /** What is typed. */
  readonly text: string;
  /** Where it is typed, and with what. */
  readonly how?: HowRun;
  /** Where the README says the app's logs are, from any folder. */
  readonly logs: LogPlaces;
  /**
   * What else is done while the app runs. Resolves with each line that
   * the app's log must then have.
   */
  readonly meanwhile: () => Promise<ReadonlyArray<string>>;
}

/** What the app answered. */
interface Answer {
  /** The HTTP status. */
  readonly status: number;
  /** How many bytes came. */
  readonly bytes: number;
  /** What came, as text. */
  readonly text: string;
}

/** A program that runs in a terminal. */
interface Running {
  /** The terminal. */
  readonly terminal: Terminal;
  /** The program's exit code; `undefined` while it runs. */
  readonly exit: () => number | null | undefined;
}

/** Ctrl+C, as a keyboard sends it. */
const CTRL_C = "\x03";

/** What a program that Ctrl+C stopped exits with. */
const STOPPED = 130;

/** How long the app may take until it is ready, in ms. */
const READY_MS = 3 * 60_000;

/** How long it may take to stop, in ms. */
const STOP_MS = 30_000;

/** How long to wait before the app is asked again, in ms. */
const AGAIN_MS = 500;

/** How long one answer may take, in seconds. */
const ANSWER_SECONDS = 90;

/** What a start says when it finds the app running, down to its end. */
const RUNS_ALREADY = /\[staking\] .* runs already, at .* ends here\./;

/** A file of the app's own that a page names. */
const OWN_FILE = /(?:href|src)="(\/[^"#?]+)/g;

/**
 * What `curl` is told, to ask as the app's own page does for what goes by
 * the settings in a person's browser: with a POST that brings them along.
 * Nothing is set in this one.
 *
 * @param trial - The test's parts.
 * @returns The options, with a space at their end.
 */
function asThePage({ expected }: Trial): string {
  return (
    `--header 'origin: ${expected.address}' --header '${ACTION_HEADER}: 1' ` +
    `--header 'content-type: application/json' --data '{}' `
  );
}

/**
 * Asks the app for an address, as a browser on the same computer does.
 *
 * @param trial - The test's parts.
 * @param path - The address's path.
 * @param options - What `curl` is told besides.
 * @returns The answer; `null` when nothing answers there.
 */
async function ask(
  trial: Trial,
  path: string,
  options = "",
): Promise<Answer | null> {
  const { status, stdout } = await trial.computer.ask(
    `curl --silent --max-time ${ANSWER_SECONDS} ` +
      `--write-out '\\n%{http_code} %{size_download}' ` +
      `${options}'${trial.expected.address}${path}'`,
  );
  if (status !== 0) {
    return null;
  }
  const at = stdout.lastIndexOf("\n");
  const [code = "", size = ""] = stdout.slice(at + 1).split(" ");
  return {
    status: Number(code),
    bytes: Number(size),
    text: stdout.slice(0, at),
  };
}

/**
 * Asks the app for an address that must answer, and with something.
 *
 * @param trial - The test's parts.
 * @param path - The address's path.
 * @param options - What `curl` is told besides.
 * @returns What came, as text.
 * @throws {InstallFault} When it does not.
 */
async function mustAnswer(
  trial: Trial,
  path: string,
  options = "",
): Promise<string> {
  const answer = await ask(trial, path, options);
  if (answer?.status !== 200 || answer.bytes === 0) {
    const what =
      answer === null
        ? "nothing"
        : `${answer.status}, with ${answer.bytes} bytes`;
    throw new InstallFault(
      `${path} must answer 200, and answered ${what}`,
      answer?.text,
    );
  }
  return answer.text;
}

/**
 * Watches the program in a terminal.
 *
 * @param terminal - The terminal.
 * @returns The program.
 */
function watched(terminal: Terminal): Running {
  const end: { exit?: number | null } = {};
  void terminal.ended.then((exit) => {
    end.exit = exit;
  });
  return { terminal, exit: () => end.exit };
}

/**
 * Waits until the app is ready.
 *
 * @param trial - The test's parts.
 * @param app - The app.
 * @returns What the app says of itself.
 * @throws {InstallFault} When it ends by itself, or takes too long.
 */
async function ready(trial: Trial, app: Running): Promise<string> {
  const until = trial.now() + READY_MS;
  for (;;) {
    const answer = await ask(trial, API_PATHS.app);
    if (answer?.status === 200) {
      return answer.text;
    }
    const exit = app.exit();
    if (exit !== undefined || trial.now() > until) {
      const what =
        exit === undefined
          ? `was not ready within ${READY_MS / 1000} seconds`
          : `ended by itself with exit code ${String(exit)}`;
      throw new InstallFault(`the app ${what}`, app.terminal.screen());
    }
    await trial.pause(AGAIN_MS);
  }
}

/**
 * Checks what the app says of itself.
 *
 * @param trial - The test's parts.
 * @param said - Its answer, as JSON.
 * @returns Each logo's name, and the address of the saved one; `null`
 *   where the build saved none.
 * @throws {InstallFault} When it is another app, or another version.
 */
function checkIdentity(
  trial: Trial,
  said: string,
): ReadonlyMap<string, unknown> {
  const { name, version } = trial.expected;
  const app: unknown = JSON.parse(said);
  if (
    typeof app !== "object" ||
    app === null ||
    !("name" in app && "version" in app) ||
    !("coinLogo" in app && "stakingLogo" in app) ||
    app.name !== name ||
    (version !== null && app.version !== version)
  ) {
    throw new InstallFault(
      `the app must be ${name} ${version ?? ""} and says: ${said}`,
    );
  }
  trial.found(`${name} ${String(app.version)} answers`);
  return new Map([
    ["the coin's logo", app.coinLogo],
    ["the staking token's logo", app.stakingLogo],
  ]);
}

/**
 * Checks the page, each file it names, and the pool's figures.
 *
 * @param trial - The test's parts.
 * @param logos - Each logo's name, and its address or `null`.
 * @throws {InstallFault} When one of them is not served.
 */
async function checkPages(
  trial: Trial,
  logos: ReadonlyMap<string, unknown>,
): Promise<void> {
  const { name } = trial.expected;
  const page = await mustAnswer(trial, "/");
  if (!page.includes(`<title>${name}</title>`)) {
    throw new InstallFault(`the page's title is not "${name}"`);
  }
  const files = new Set(
    [...page.matchAll(OWN_FILE)].map(([, file = "/"]) => file),
  );
  for (const file of files) {
    await mustAnswer(trial, file);
  }
  trial.found(
    `the page is served, and so is each of the ${files.size} files it names`,
  );
  for (const [logo, address] of logos) {
    if (address === null) {
      trial.found(`${logo} was not fetched`);
    } else {
      await mustAnswer(trial, String(address));
      trial.found(`${logo} was fetched, and is served`);
    }
  }
  await mustAnswer(trial, API_PATHS.overview, asThePage(trial));
  trial.found("the pool's figures came from the chain");
}

/**
 * Starts the app while it runs. That start must end by itself, without
 * a problem, and say where the app runs.
 *
 * @param trial - The test's parts.
 * @param what - The step's name, as the test's log tells it.
 * @param text - What is typed.
 * @param how - Where it is typed, and with what.
 * @returns The line that says so, as the app's log must have it too.
 * @throws {InstallFault} When it goes on, fails, or says nothing of it.
 */
export async function startAgain(
  trial: Trial,
  what: string,
  text: string,
  how?: HowRun,
): Promise<string> {
  const { name, address } = trial.expected;
  const said = await trial.computer.type(what, text, how);
  const line = RUNS_ALREADY.exec(said)?.[0];
  if (line?.includes(` ${name} runs already, at ${address}`) !== true) {
    throw new InstallFault(
      `a start while the app runs must say that it runs at ${address}, and ` +
        "did not",
      said,
    );
  }
  return line;
}

/**
 * Stops the app by Ctrl+C, and checks that it ended in order.
 *
 * @param trial - The test's parts.
 * @param app - The app.
 * @throws {InstallFault} When it did not end, or not in order.
 */
async function stop(trial: Trial, app: Running): Promise<void> {
  const { terminal, exit } = app;
  terminal.press(CTRL_C);
  const until = trial.now() + STOP_MS;
  /*- The icon's window can end a moment before the app in it does. */
  while (exit() === undefined || (await ask(trial, "/")) !== null) {
    if (trial.now() > until) {
      throw new InstallFault(
        `Ctrl+C did not stop the app within ${STOP_MS / 1000} seconds`,
        terminal.screen(),
      );
    }
    await trial.pause(AGAIN_MS);
  }
  if (exit() !== STOPPED) {
    throw new InstallFault(
      `after Ctrl+C the exit code must be ${STOPPED}, and is ${String(exit())}`,
      terminal.screen(),
    );
  }
}

/**
 * Checks the logs of a run that has ended.
 *
 * @param trial - The test's parts.
 * @param logs - Where the README says they are.
 * @param told - Each line the regular one must have, besides.
 * @throws {InstallFault} When a log is not as the README says.
 */
async function checkLogs(
  { computer, expected, found }: Trial,
  logs: LogPlaces,
  told: ReadonlyArray<string>,
): Promise<void> {
  const log = await computer.ask(`cat ${logs.regular}`);
  if (
    log.status !== 0 ||
    !log.stdout.includes(`${expected.name} `) ||
    !log.stdout.trimEnd().endsWith("[staking] shut down")
  ) {
    throw new InstallFault(
      `${logs.regular} must hold the run, down to its orderly end, and ` +
        "does not",
      log.output,
    );
  }
  const untold = told.find((line) => !log.stdout.includes(line));
  if (untold !== undefined) {
    throw new InstallFault(
      `${logs.regular} must tell of each start that was made while the app ` +
        "ran, and lacks one",
      untold,
    );
  }
  const errors = await computer.ask(
    `if [ -e ${logs.errors} ]; then cat ${logs.errors}; fi`,
  );
  if (errors.output !== "") {
    throw new InstallFault(
      `${logs.errors} must not be there, since nothing may go wrong, and is`,
      errors.output,
    );
  }
  found(
    `its log is ${logs.regular}, which tells of the other starts too; there ` +
      `is no ${logs.errors}`,
  );
}

/**
 * Starts the app, looks at all of it, and stops it.
 *
 * @param trial - The test's parts.
 * @param start - How it is started.
 * @throws {InstallFault} For the first thing that is not as it must be.
 */
export async function tryApp(trial: Trial, start: AppStart): Promise<void> {
  const app = watched(trial.computer.open(start.what, start.text, start.how));
  let told: ReadonlyArray<string>;
  try {
    const logos = checkIdentity(trial, await ready(trial, app));
    await checkPages(trial, logos);
    told = await start.meanwhile();
    await stop(trial, app);
    trial.found("Ctrl+C stopped it in order");
  } finally {
    app.terminal.close();
  }
  await checkLogs(trial, start.logs, told);
}
