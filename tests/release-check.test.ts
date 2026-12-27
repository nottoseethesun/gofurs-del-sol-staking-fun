/**
 * Tests of the check for a newer version of the app
 * (`lib/updates/release-check.ts`): whom it asks for each way to install
 * the app, for what and when, how it compares two versions, and what it
 * says when there is no answer it can use.
 *
 * npm and GitHub are fakes here. Each test writes the answer it gives,
 * in the form that npm's registry or GitHub's API has.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  createReleaseCheck,
  type Asker,
  type ReleaseCheck,
} from "../lib/updates/release-check.ts";
import {
  startCommand,
  updateCommands,
  type InstallWay,
} from "../lib/updates/update-commands.ts";
import { UserError } from "../lib/user-error.ts";
import { logInto } from "./helpers/base-log.ts";

/** Where the check asks, and what it links to. */
const SETTINGS = {
  latestRelease: "https://releases.example/latest",
  latestPackage: "https://packages.example/latest",
  releasePage: "https://pages.example/latest",
  cacheMs: 1_000,
  timeoutMs: 5_000,
};

/** The ways to install the app, each with whom it asks. */
const WAYS = [
  ["npm", "npm"],
  ["git", "GitHub"],
  ["release", "GitHub"],
] as const;

/** The end of a message on an answer that did not come. */
const TRY_AGAIN =
  "The app works as before. Try again in a while. If you run the app " +
  "yourself, check this computer's internet connection too.";

/** The check over a fake of the one it asks, and what a test changes. */
interface Bench {
  /** The check. */
  readonly releases: ReleaseCheck;
  /** Each address asked for, in order. */
  readonly asked: Array<string>;
  /** Every line logged, in order. */
  readonly lines: Array<string>;
  /** The time the check reads, in milliseconds. */
  readonly clock: { now: number };
  /** Stops the app. */
  readonly stop: () => void;
}

/**
 * Builds the check, for a copy that runs version 1.2.0.
 *
 * @param way - How the copy was installed.
 * @param answer - What the one asked answers.
 * @param options - How long it is given to, in milliseconds, and the
 *   system the copy runs on; Linux when omitted.
 * @returns The check, and what a test reads and changes.
 */
function bench(
  way: InstallWay,
  answer: Asker,
  options: {
    readonly timeoutMs?: number;
    readonly system?: NodeJS.Platform;
  } = {},
): Bench {
  const asked: Array<string> = [];
  const lines: Array<string> = [];
  const clock = { now: 0 };
  const stopping = new AbortController();
  const releases = createReleaseCheck({
    settings: { ...SETTINGS, timeoutMs: options.timeoutMs ?? 5_000 },
    running: "1.2.0",
    way,
    sudo: true,
    system: options.system ?? "linux",
    stopping: stopping.signal,
    log: logInto(lines),
    ask: (url, init) => {
      asked.push(url);
      return answer(url, init);
    },
    now: () => clock.now,
  });
  return {
    releases,
    asked,
    lines,
    clock,
    stop: () => {
      stopping.abort();
    },
  };
}

/**
 * Answers as GitHub does for a project's latest release, or as npm's
 * registry does for a package's latest version. Each answer names
 * something else too, in the field that the other has.
 *
 * @param way - Who is asked: the one for this way to install the app.
 * @param version - The release's tag, or the package's version.
 * @returns The answer's maker.
 */
function released(way: InstallWay, version: unknown): Asker {
  return async () =>
    Response.json(
      way === "npm"
        ? {
            version,
            tag_name: "9.9.9",
            dist: { tarball: "https://e.example" },
          }
        : {
            tag_name: version,
            version: "9.9.9",
            html_url: "https://e.example",
          },
    );
}

/**
 * Asserts that a check fails with a sentence for the page. The check
 * leaves the logging of it to the server, which logs each such failure.
 *
 * @param from - The check.
 * @param message - The sentence.
 */
async function assertFails(from: Bench, message: string): Promise<void> {
  await assert.rejects(from.releases.check(), (error: unknown) => {
    assert.ok(error instanceof UserError);
    assert.equal(error.message, message);
    assert.equal(error.status, 502);
    return true;
  });
  assert.deepEqual(from.lines, []);
}

describe("a check for a newer version", () => {
  test("asks nothing until it is first made, and then the one that the copy came from, naming nothing else", async () => {
    for (const [way, address, accept] of [
      ["npm", SETTINGS.latestPackage, "application/json"],
      ["git", SETTINGS.latestRelease, "application/vnd.github+json"],
      ["release", SETTINGS.latestRelease, "application/vnd.github+json"],
    ] as const) {
      let sent: HeadersInit = {};
      const { releases, asked } = bench(way, async (url, init) => {
        sent = init.headers;
        return released(way, "1.2.0")(url, init);
      });
      assert.deepEqual(asked, []);
      await releases.check();
      assert.deepEqual(asked, [address]);
      assert.deepEqual(sent, { accept });
    }
  });

  test("tells a newer version from the one that runs, and from an older one", async () => {
    for (const [way, name] of WAYS) {
      for (const [out, latest, newer] of [
        ["1.2.1", "1.2.1", true],
        ["v1.3.0", "1.3.0", true],
        ["1.10.0", "1.10.0", true],
        ["1.2.0", "1.2.0", false],
        ["1.1.9", "1.1.9", false],
        ["1.2.0-beta.1", "1.2.0-beta.1", false],
      ] as const) {
        const { releases, lines } = bench(way, released(way, out));
        const view = await releases.check();
        assert.deepEqual(
          [view.running, view.latest, view.newer, view.page],
          ["1.2.0", latest, newer, SETTINGS.releasePage],
          `${out} at ${name}`,
        );
        assert.deepEqual(lines, [
          `[updates] running= 1.2.0, latest on ${name}= ${latest}`,
        ]);
      }
    }
  });

  test("says how the copy was installed, and what to run on its system to update it and to start it again", async () => {
    for (const [way] of WAYS) {
      for (const system of ["linux", "win32"] as const) {
        const view = await bench(way, released(way, "1.3.0"), {
          system,
        }).releases.check();
        assert.equal(view.way, way);
        assert.deepEqual(view.commands, updateCommands(way, true, system));
        assert.equal(view.start, startCommand(system));
      }
    }
  });

  test("where no version is out yet there is none to tell of, which is no failure", async () => {
    for (const [way, name] of WAYS) {
      const { releases, lines } = bench(
        way,
        async () => new Response("{}", { status: 404 }),
      );
      const { latest, newer } = await releases.check();
      assert.deepEqual([latest, newer], [null, false]);
      assert.deepEqual(lines, [
        `[updates] running= 1.2.0, latest on ${name}= none yet`,
      ]);
    }
  });

  test("an answer is kept for the configured time, and then asked for again", async () => {
    const { releases, asked, clock } = bench("git", released("git", "1.2.0"));
    await releases.check();
    clock.now = SETTINGS.cacheMs - 1;
    await releases.check();
    assert.equal(asked.length, 1);
    clock.now = SETTINGS.cacheMs;
    await releases.check();
    assert.equal(asked.length, 2);
  });

  test("a failure is not kept: the next check asks again", async () => {
    let up = false;
    const { releases, asked } = bench("npm", async (url, init) => {
      if (!up) {
        throw new TypeError("fetch failed");
      }
      return released("npm", "1.2.0")(url, init);
    });
    await assert.rejects(releases.check());
    up = true;
    assert.equal((await releases.check()).newer, false);
    assert.equal(asked.length, 2);
  });
});

describe("a check with no answer it can use", () => {
  test("says who could not be asked and why, in the words of the failure's cause", async () => {
    for (const [way, name] of WAYS) {
      await assertFails(
        bench(way, async () => {
          throw new TypeError("fetch failed", {
            cause: new Error("getaddrinfo ENOTFOUND latest.example"),
          });
        }),
        `${name} could not be asked for the latest version: getaddrinfo ` +
          `ENOTFOUND latest.example. ${TRY_AGAIN}`,
      );
    }
  });

  test("says it too where each address of the one asked refused, which leaves the cause with no words of its own", async () => {
    await assertFails(
      bench("git", async () => {
        throw new TypeError("fetch failed", {
          cause: new AggregateError([
            new Error("connect ENETUNREACH 192.0.2.1:443"),
            new Error("connect ETIMEDOUT 192.0.2.2:443"),
          ]),
        });
      }),
      "GitHub could not be asked for the latest version: connect " +
        "ENETUNREACH 192.0.2.1:443; connect ETIMEDOUT 192.0.2.2:443. " +
        TRY_AGAIN,
    );
  });

  test("says that the one asked took too long", async () => {
    await assertFails(
      bench(
        "npm",
        (_url, { signal }) =>
          new Promise((_resolve, reject) => {
            signal.addEventListener("abort", () => {
              reject(signal.reason);
            });
          }),
        { timeoutMs: 2 },
      ),
      "npm could not be asked for the latest version: it did not answer " +
        `within 0.002 seconds. ${TRY_AGAIN}`,
    );
  });

  test("says that the app is stopping, which ends a question under way", async () => {
    const from = bench(
      "git",
      (_url, { signal }) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener("abort", () => {
            reject(signal.reason);
          });
          from.stop();
        }),
    );
    await assertFails(
      from,
      "GitHub could not be asked for the latest version: the app is " +
        `stopping. ${TRY_AGAIN}`,
    );
  });

  test("says that the one asked takes no more questions for now", async () => {
    for (const [way, name] of WAYS) {
      for (const status of [403, 429]) {
        await assertFails(
          bench(way, async () => new Response("{}", { status })),
          `${name} takes no more questions from the app's internet address ` +
            "for now. The app works as before. Try again in an hour.",
        );
      }
    }
  });

  test("says that the answer could not be read, whatever it is", async () => {
    for (const [way, name] of WAYS) {
      const unread = (status: number): string =>
        `The answer of ${name} could not be read (status ${status}). The ` +
        "app works as before. Try again later.";
      for (const text of ["", "<html>", "null", "[]", "5", '"1.3.0"']) {
        await assertFails(
          bench(way, async () => new Response(text)),
          unread(200),
        );
      }
      for (const named of [5, null, "the newest one"]) {
        await assertFails(bench(way, released(way, named)), unread(200));
      }
      await assertFails(
        bench(way, async () => new Response("", { status: 500 })),
        unread(500),
      );
    }
  });
});
