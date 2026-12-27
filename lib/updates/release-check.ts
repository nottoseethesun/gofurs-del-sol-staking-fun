/**
 * Whether a newer version of the app is out, and how to install it.
 *
 * The one asked is the one that this copy came from. A copy that npm
 * installed asks npm's registry for the package's latest version. A copy
 * from source, or from a release's download, asks GitHub for the
 * project's latest release. A
 * release is on GitHub before npm has it: the workflow that publishes it
 * starts there, and the owner then approves it at npm
 * (`.github/workflows/publish.yml`). So an update that npm does not have
 * yet is never offered to a copy that npm would have to install.
 *
 * It is asked only when a person opens the Check for Updates dialog: the
 * app never asks by itself. The request says nothing of this computer or
 * its user but what any request for a web address does. An answer is
 * kept for some minutes, since GitHub takes only so many questions an
 * hour from one internet address.
 *
 * A release's tag is the app's version, with or without a `v` in front:
 * the same workflow refuses any other. So two versions are compared, and
 * nothing else.
 *
 * The answer is data from the internet. Only the version is taken from
 * it, and only when it is one. The link and the commands that a person
 * sees are the app's own.
 *
 * @module
 */
import { clean, gt } from "semver";
import { cached } from "../cached.ts";
import type { UpdateSettings } from "../config/feature-settings.ts";
import { messageOf } from "../error-message.ts";
import type { Log } from "../log/log.ts";
import { UserError } from "../user-error.ts";
import {
  startCommand,
  updateCommands,
  type InstallWay,
} from "./update-commands.ts";

/** What a check found. */
export interface UpdateView {
  /** The version that runs. */
  readonly running: string;
  /** The latest version; `null` while none is out. */
  readonly latest: string | null;
  /** Whether the latest version is newer than what runs. */
  readonly newer: boolean;
  /** The project's page of its latest release. */
  readonly page: string;
  /** How this copy of the app was installed. */
  readonly way: InstallWay;
  /** What to type in a terminal to install the latest version. */
  readonly commands: ReadonlyArray<string>;
  /** What to type in a terminal to start an app that npm installed. */
  readonly start: string;
}

/** The part of `fetch` the check uses; tests pass their own. */
export type Asker = (
  url: string,
  init: { readonly signal: AbortSignal; readonly headers: HeadersInit },
) => Promise<Response>;

/** What the check is made from. */
export interface ReleaseCheckDeps {
  /** Where the latest version is asked for, and for how long. */
  readonly settings: UpdateSettings;
  /** The version that runs. */
  readonly running: string;
  /** How this copy of the app was installed. */
  readonly way: InstallWay;
  /** Whether npm needs `sudo` to replace it. */
  readonly sudo: boolean;
  /** The system it runs on, as Node.js names it. */
  readonly system: NodeJS.Platform;
  /** Aborts once the app stops, and ends a question under way. */
  readonly stopping: AbortSignal;
  /** The log. */
  readonly log: Log;
  /** Sends the request; `fetch` when omitted. */
  readonly ask?: Asker;
  /** The clock, in milliseconds; tests pass their own. */
  readonly now?: () => number;
}

/** The check for a newer version. */
export interface ReleaseCheck {
  /**
   * Finds out whether a newer version is out.
   *
   * @throws {UserError} When the one asked gave no answer, or none the
   *   app can read.
   */
  readonly check: () => Promise<UpdateView>;
}

/** What the app reads of an answer: GitHub's has a tag, npm's a version. */
interface Answer {
  readonly tag_name?: unknown;
  readonly version?: unknown;
}

/** One that can be asked for the app's latest version. */
interface Source {
  /** Its name, for a message. */
  readonly name: string;
  /** Finds the address to ask at. */
  readonly address: (settings: UpdateSettings) => string;
  /** The kind of answer it is asked for. */
  readonly accept: string;
  /** Finds the version in its answer. */
  readonly version: (answer: Answer) => unknown;
}

/** The one that a copy from source or from a download asks. */
const GITHUB: Source = {
  name: "GitHub",
  address: (settings) => settings.latestRelease,
  accept: "application/vnd.github+json",
  version: (answer) => answer.tag_name,
};

/** Who is asked, by how the copy was installed. */
const SOURCES: Readonly<Record<InstallWay, Source>> = {
  npm: {
    name: "npm",
    address: (settings) => settings.latestPackage,
    accept: "application/json",
    version: (answer) => answer.version,
  },
  git: GITHUB,
  release: GITHUB,
};

/** The status of a refusal that is another service's doing. */
const NOT_ANSWERED = 502;

/** What every failure ends with. */
const HARMLESS = "The app works as before.";

/** The status of an answer that tells of a version. */
const FOUND = 200;

/** The status of an answer while no version is out. */
const NONE_YET = 404;

/** The statuses of one that takes no more questions for now. */
const TOO_MANY: ReadonlySet<number> = new Set([403, 429]);

/**
 * Says why there was no answer, in words a person can use.
 *
 * @param error - What the request threw.
 * @param deps - How long it was given, and whether the app is stopping.
 * @returns The end of a sentence, without its full stop.
 */
function whyNot(error: unknown, deps: ReleaseCheckDeps): string {
  if (deps.stopping.aborted) {
    return "the app is stopping";
  }
  if (error instanceof Error && error.name === "TimeoutError") {
    return `it did not answer within ${deps.settings.timeoutMs / 1_000} seconds`;
  }
  /*- `fetch` says only that it failed, and its cause says why. */
  const cause = error instanceof Error ? error.cause : undefined;
  return messageOf(cause instanceof Error ? cause : error);
}

/**
 * Finds the version in an answer.
 *
 * @param text - The answer, as it came.
 * @param source - Who gave it.
 * @returns The version it names; `null` when it names none.
 */
function versionIn(text: string, source: Source): string | null {
  let answer: Answer | null;
  try {
    /*- What it holds is checked below: any JSON may come. */
    answer = JSON.parse(text) as Answer | null;
  } catch {
    return null;
  }
  const named = answer === null ? undefined : source.version(answer);
  return typeof named === "string" ? clean(named) : null;
}

/**
 * Asks for the latest version.
 *
 * @param deps - Where to ask, and for how long.
 * @param source - Who is asked.
 * @returns The version; `null` while none is out.
 * @throws {UserError} When there is no answer the app can read.
 */
async function latestVersion(
  deps: ReleaseCheckDeps,
  source: Source,
): Promise<string | null> {
  const { settings, stopping, ask = fetch } = deps;
  const { name, accept } = source;
  let status: number;
  let text = "";
  try {
    const response = await ask(source.address(settings), {
      signal: AbortSignal.any([
        stopping,
        AbortSignal.timeout(settings.timeoutMs),
      ]),
      headers: { accept },
    });
    status = response.status;
    if (status === FOUND) {
      text = await response.text();
    } else {
      await response.body?.cancel();
    }
  } catch (error) {
    throw new UserError(
      `${name} could not be asked for the latest version: ` +
        `${whyNot(error, deps)}. ${HARMLESS} Try again in a while. If you ` +
        "run the app yourself, check this computer's internet connection too.",
      NOT_ANSWERED,
    );
  }
  if (status === NONE_YET) {
    return null;
  }
  if (TOO_MANY.has(status)) {
    throw new UserError(
      `${name} takes no more questions from the app's internet address for ` +
        `now. ${HARMLESS} Try again in an hour.`,
      NOT_ANSWERED,
    );
  }
  const version = versionIn(text, source);
  if (version === null) {
    throw new UserError(
      `The answer of ${name} could not be read (status ${status}). ` +
        `${HARMLESS} Try again later.`,
      NOT_ANSWERED,
    );
  }
  return version;
}

/**
 * Makes the check.
 *
 * @param deps - Where to ask, what runs, and how it was installed.
 * @returns It. It asks nothing until it is first called.
 */
export function createReleaseCheck(deps: ReleaseCheckDeps): ReleaseCheck {
  const { settings, running, way, sudo, system, log } = deps;
  const source = SOURCES[way];
  const latest = cached(
    async () => latestVersion(deps, source),
    settings.cacheMs,
    deps.now,
  );
  return {
    check: async () => {
      /*- A failure is not logged here: whoever answers it logs it. */
      const version = await latest.get();
      log.info(
        `[updates] running= ${running}, latest on ${source.name}= ` +
          `${version ?? "none yet"}`,
      );
      return {
        running,
        latest: version,
        newer: version !== null && gt(version, running),
        page: settings.releasePage,
        way,
        commands: updateCommands(way, sudo, system),
        start: startCommand(system),
      };
    },
  };
}
