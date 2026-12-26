/**
 * Tests of the check for a newer release of the app
 * (`lib/updates/release-check.ts`): what it asks for and when, how it
 * compares two versions, and what it says when GitHub gives no answer
 * it can use.
 *
 * GitHub is a fake here. Each test writes the answer it gives, in the
 * form GitHub's API has.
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
import { UserError } from "../lib/user-error.ts";
import { logInto } from "./helpers/base-log.ts";

/** Where the check asks, and what it links to. */
const SETTINGS = {
  latestRelease: "https://releases.example/latest",
  releasePage: "https://pages.example/latest",
  cacheMs: 1_000,
  timeoutMs: 5_000,
};

/** The check over a fake GitHub, and what a test reads and changes. */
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
 * Builds the check.
 *
 * @param answer - What GitHub answers.
 * @param options - The version that runs, and any other setting.
 * @returns The check, and what a test reads and changes.
 */
function bench(
  answer: Asker,
  options: { readonly running?: string; readonly timeoutMs?: number } = {},
): Bench {
  const asked: Array<string> = [];
  const lines: Array<string> = [];
  const clock = { now: 0 };
  const stopping = new AbortController();
  const releases = createReleaseCheck({
    settings: { ...SETTINGS, timeoutMs: options.timeoutMs ?? 5_000 },
    running: options.running ?? "1.2.0",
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
 * Answers as GitHub does for a project's latest release.
 *
 * @param tag - The release's tag.
 * @returns The answer's maker.
 */
function released(tag: unknown): Asker {
  return async () =>
    Response.json({ tag_name: tag, html_url: "https://elsewhere.example" });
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

describe("a check for a newer release", () => {
  test("asks nothing until it is first made, and then asks for the latest release and names nothing else", async () => {
    let sent: HeadersInit = {};
    const { releases, asked } = bench(async (url, { headers }) => {
      sent = headers;
      return released("1.2.0")(url, {
        signal: new AbortController().signal,
        headers,
      });
    });
    assert.deepEqual(asked, []);
    await releases.check();
    assert.deepEqual(asked, [SETTINGS.latestRelease]);
    assert.deepEqual(sent, { accept: "application/vnd.github+json" });
  });

  test("tells a newer release from the one that runs, and from an older one", async () => {
    for (const [tag, latest, newer] of [
      ["1.2.1", "1.2.1", true],
      ["v1.3.0", "1.3.0", true],
      ["1.10.0", "1.10.0", true],
      ["1.2.0", "1.2.0", false],
      ["1.1.9", "1.1.9", false],
      ["1.2.0-beta.1", "1.2.0-beta.1", false],
    ] as const) {
      const { releases, lines } = bench(released(tag));
      assert.deepEqual(
        await releases.check(),
        { running: "1.2.0", latest, newer, page: SETTINGS.releasePage },
        tag,
      );
      assert.deepEqual(lines, [
        `[updates] running 1.2.0; the latest release is ${latest}`,
      ]);
    }
  });

  test("a project with no release yet has none to tell of, which is no failure", async () => {
    const { releases, lines } = bench(
      async () => new Response("{}", { status: 404 }),
    );
    assert.deepEqual(await releases.check(), {
      running: "1.2.0",
      latest: null,
      newer: false,
      page: SETTINGS.releasePage,
    });
    assert.deepEqual(lines, [
      "[updates] running 1.2.0; the latest release is none yet",
    ]);
  });

  test("an answer is kept for the configured time, and then GitHub is asked again", async () => {
    const { releases, asked, clock } = bench(released("1.2.0"));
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
    const { releases, asked } = bench(async (url, init) => {
      if (!up) {
        throw new TypeError("fetch failed");
      }
      return released("1.2.0")(url, init);
    });
    await assert.rejects(releases.check());
    up = true;
    assert.equal((await releases.check()).newer, false);
    assert.equal(asked.length, 2);
  });
});

describe("a check with no answer it can use", () => {
  test("says why GitHub could not be asked, in the words of the failure's cause", async () => {
    await assertFails(
      bench(async () => {
        throw new TypeError("fetch failed", {
          cause: new Error("getaddrinfo ENOTFOUND releases.example"),
        });
      }),
      "GitHub could not be asked for the latest release: getaddrinfo " +
        "ENOTFOUND releases.example. The app works as before. Check your " +
        "internet connection, and try again.",
    );
  });

  test("says it too where each of GitHub's addresses refused, which leaves the cause with no words of its own", async () => {
    await assertFails(
      bench(async () => {
        throw new TypeError("fetch failed", {
          cause: new AggregateError([
            new Error("connect ENETUNREACH 192.0.2.1:443"),
            new Error("connect ETIMEDOUT 192.0.2.2:443"),
          ]),
        });
      }),
      "GitHub could not be asked for the latest release: connect " +
        "ENETUNREACH 192.0.2.1:443; connect ETIMEDOUT 192.0.2.2:443. The " +
        "app works as before. Check your internet connection, and try again.",
    );
  });

  test("says that GitHub took too long", async () => {
    await assertFails(
      bench(
        (_url, { signal }) =>
          new Promise((_resolve, reject) => {
            signal.addEventListener("abort", () => {
              reject(signal.reason);
            });
          }),
        { timeoutMs: 2 },
      ),
      "GitHub could not be asked for the latest release: it did not answer " +
        "within 0.002 seconds. The app works as before. Check your internet " +
        "connection, and try again.",
    );
  });

  test("says that the app is stopping, which ends a question under way", async () => {
    const from = bench(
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
      "GitHub could not be asked for the latest release: the app is " +
        "stopping. The app works as before. Check your internet connection, " +
        "and try again.",
    );
  });

  test("says that GitHub takes no more questions for now", async () => {
    for (const status of [403, 429]) {
      await assertFails(
        bench(async () => new Response("{}", { status })),
        "GitHub takes no more questions from your internet address for now. " +
          "The app works as before. Try again in an hour.",
      );
    }
  });

  test("says that the answer could not be read, whatever it is", async () => {
    const unread = (status: number): string =>
      `GitHub's answer could not be read (status ${status}). The app works ` +
      "as before. Try again later.";
    for (const text of ["", "<html>", "null", "[]", '{"tag_name":5}']) {
      await assertFails(
        bench(async () => new Response(text)),
        unread(200),
      );
    }
    await assertFails(bench(released("the newest one")), unread(200));
    await assertFails(
      bench(async () => new Response("", { status: 500 })),
      unread(500),
    );
  });
});
