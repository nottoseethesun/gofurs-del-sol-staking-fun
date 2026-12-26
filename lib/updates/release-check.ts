/**
 * Whether a newer release of the app is out.
 *
 * The project's releases are on GitHub, which answers with the latest
 * one. It is asked only when a person opens the page's Check for
 * Updates dialog: the app never asks by itself. The request says
 * nothing of this computer or its user but what any request for a web
 * address does. An answer is kept for some minutes, since GitHub takes
 * only so many questions an hour from one internet address.
 *
 * A release's tag is the app's version, with or without a `v` in front:
 * the workflow that publishes a release refuses any other
 * (`.github/workflows/publish.yml`). So the two versions are compared,
 * and nothing else.
 *
 * The answer is data from the internet. Only the version is taken from
 * it, and only when it is one. The page's links are the settings' own.
 *
 * @module
 */
import { clean, gt } from "semver";
import { cached } from "../cached.ts";
import type { UpdateSettings } from "../config/feature-settings.ts";
import { messageOf } from "../error-message.ts";
import type { Log } from "../log/log.ts";
import { UserError } from "../user-error.ts";

/** What a check found. */
export interface UpdateView {
  /** The version that runs. */
  readonly running: string;
  /** The latest release's version; `null` while none is out. */
  readonly latest: string | null;
  /** Whether the latest release is newer than what runs. */
  readonly newer: boolean;
  /** The project's page of its latest release. */
  readonly page: string;
}

/** The part of `fetch` the check uses; tests pass their own. */
export type Asker = (
  url: string,
  init: { readonly signal: AbortSignal; readonly headers: HeadersInit },
) => Promise<Response>;

/** What the check is made from. */
export interface ReleaseCheckDeps {
  /** Where the latest release is asked for, and for how long. */
  readonly settings: UpdateSettings;
  /** The version that runs. */
  readonly running: string;
  /** Aborts once the app stops, and ends a question under way. */
  readonly stopping: AbortSignal;
  /** The log. */
  readonly log: Log;
  /** Sends the request; `fetch` when omitted. */
  readonly ask?: Asker;
  /** The clock, in milliseconds; tests pass their own. */
  readonly now?: () => number;
}

/** The check for a newer release. */
export interface ReleaseCheck {
  /**
   * Finds out whether a newer release is out.
   *
   * @throws {UserError} When GitHub could not be asked, or gave no
   *   answer the app can read.
   */
  readonly check: () => Promise<UpdateView>;
}

/** The status of a refusal that is another service's doing. */
const NOT_ANSWERED = 502;

/** What every failure ends with. */
const HARMLESS = "The app works as before.";

/** What GitHub answers with when it has a release to tell of. */
const FOUND = 200;

/** What GitHub answers with while a project has no release. */
const NO_RELEASE = 404;

/** The statuses GitHub answers with once it takes no more questions. */
const TOO_MANY: ReadonlySet<number> = new Set([403, 429]);

/**
 * Says why GitHub could not be asked, in words a person can use.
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
 * Finds the version in what GitHub says of a release.
 *
 * @param text - The answer, as it came.
 * @returns The version its tag names; `null` when it names none.
 */
function versionIn(text: string): string | null {
  let release: unknown;
  try {
    release = JSON.parse(text);
  } catch {
    return null;
  }
  const tag = (release as { readonly tag_name?: unknown } | null)?.tag_name;
  return typeof tag === "string" ? clean(tag) : null;
}

/**
 * Asks for the latest release.
 *
 * @param deps - Where to ask, and for how long.
 * @returns Its version; `null` while none is out.
 * @throws {UserError} When there is no answer the app can read.
 */
async function latestRelease(deps: ReleaseCheckDeps): Promise<string | null> {
  const { settings, stopping, ask = fetch } = deps;
  let status: number;
  let text = "";
  try {
    const response = await ask(settings.latestRelease, {
      signal: AbortSignal.any([
        stopping,
        AbortSignal.timeout(settings.timeoutMs),
      ]),
      headers: { accept: "application/vnd.github+json" },
    });
    status = response.status;
    if (status === FOUND) {
      text = await response.text();
    } else {
      await response.body?.cancel();
    }
  } catch (error) {
    throw new UserError(
      "GitHub could not be asked for the latest release: " +
        `${whyNot(error, deps)}. ${HARMLESS} Check your internet ` +
        "connection, and try again.",
      NOT_ANSWERED,
    );
  }
  if (status === NO_RELEASE) {
    return null;
  }
  if (TOO_MANY.has(status)) {
    throw new UserError(
      "GitHub takes no more questions from your internet address for now. " +
        `${HARMLESS} Try again in an hour.`,
      NOT_ANSWERED,
    );
  }
  const version = versionIn(text);
  if (version === null) {
    throw new UserError(
      `GitHub's answer could not be read (status ${status}). ${HARMLESS} ` +
        "Try again later.",
      NOT_ANSWERED,
    );
  }
  return version;
}

/**
 * Makes the check.
 *
 * @param deps - Where to ask, and what runs.
 * @returns It. It asks nothing until it is first called.
 */
export function createReleaseCheck(deps: ReleaseCheckDeps): ReleaseCheck {
  const { settings, running, log } = deps;
  const latest = cached(
    async () => latestRelease(deps),
    settings.cacheMs,
    deps.now,
  );
  return {
    check: async () => {
      /*- A failure is not logged here: whoever answers it logs it. */
      const version = await latest.get();
      const newer = version !== null && gt(version, running);
      log.info(
        `[updates] running ${running}; the latest release is ` +
          `${version ?? "none yet"}`,
      );
      return { running, latest: version, newer, page: settings.releasePage };
    },
  };
}
