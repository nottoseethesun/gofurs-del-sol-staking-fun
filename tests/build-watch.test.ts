/**
 * Tests of `npm run build:watch`: the watch over the client's source
 * (`watchClient` in `scripts/build-page/build-client.ts`), what the
 * terminal says of each build (`scripts/build-watch/watch-page.ts`), and
 * the command itself (`cli.ts` and `index.ts` beside it).
 *
 * The first tests have esbuild watch a temp folder of their own. It holds
 * the app's own pages, stylesheet and icon, and a small script in the place
 * of the app's. The others give the module a watch that only records what
 * it is asked. No test writes into the app's `dist/`.
 *
 * @module
 */
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { describe, test } from "node:test";
import { BUILT_FOLDER } from "../app/staking/server/app-files.ts";
import { loadClientSettings } from "../lib/config/client-settings.ts";
import { namesIn, readIfPresent } from "../lib/storage/build-file.ts";
import { repositoryFiles } from "../lib/storage/repository-files.ts";
import {
  SOURCE_FOLDER,
  watchClient,
  type BuildListener,
  type ClientWatch,
  type ClientWork,
} from "../scripts/build-page/build-client.ts";
import { plainSources } from "../scripts/build-page/client-parts.ts";
import type { WrittenFile } from "../scripts/build-page/write-client.ts";
import { buildCommand } from "../scripts/build-watch/cli.ts";
import { watchPage } from "../scripts/build-watch/watch-page.ts";
import { levelsInto, type KeptLine } from "./helpers/base-log.ts";
import {
  runProgram,
  runScript,
  runScriptInGroup,
  shownBy,
  withoutTimes,
} from "./helpers/base-run-script.ts";
import { shipped } from "./helpers/config.ts";
import { withTempFolder, type TempFolder } from "./helpers/http-temp-folder.ts";
import { PAGE_FOLDER } from "./helpers/page-built.ts";
import {
  onOneLine,
  runCommand,
  type CommandRun,
} from "./helpers/scripts-command.ts";
import {
  npmScripts,
  repositoryRoot,
  repositoryText,
} from "./helpers/scripts-repository.ts";
import { tempFolder } from "./helpers/scripts-temp-folder.ts";

/** The command's entry point. */
const ENTRY = "scripts/build-watch/index.ts";

/** What a listener heard: the names of what is new, or why it failed. */
type Heard = ReadonlyArray<string> | { readonly failed: string | null };

/** A watch over a source of a test's own. */
interface Watched {
  /** What was new after the first build. */
  readonly first: ReadonlyArray<string> | null;
  /** Writes a file of the source, and waits for nothing. */
  readonly write: (name: string, text: string) => Promise<unknown>;
  /**
   * Writes a file of the source, and waits for the build that follows.
   *
   * @param name - The file's name.
   * @param text - What it holds from now on.
   * @returns What was heard of that build.
   */
  readonly change: (name: string, text: string) => Promise<Heard>;
  /**
   * Reads a file of the built client.
   *
   * @param plain - Its name, without the fingerprint.
   * @returns Its text.
   */
  readonly built: (plain: string) => Promise<string>;
  /** Everything heard so far. */
  readonly heard: ReadonlyArray<Heard>;
  readonly stop: ClientWatch["stop"];
}

/**
 * Names a file without the fingerprint that is in its name.
 *
 * @param name - The name.
 * @returns The plain one.
 */
function plainName(name: string): string {
  return name.replace(/-[0-9a-f]{16}(?=\.\w+$)/, "");
}

/**
 * Puts the client's own source into a folder, with a small script.
 *
 * @param folder - The folder; the source goes into `ui/`.
 */
async function writeSource(folder: TempFolder): Promise<void> {
  const repository = repositoryFiles(repositoryRoot());
  for (const file of plainSources()) {
    await folder.write(`ui/${file}`, repository.read(`${PAGE_FOLDER}/${file}`));
  }
  await folder.write("ui/main.ts", 'import { a } from "./part.ts";\nlog(a);\n');
  await folder.write("ui/part.ts", "export const a = 1;\n");
}

/**
 * Watches a source of a test's own while the test works.
 *
 * @param use - The test's work.
 * @param prepare - Changes the source before the first build.
 */
async function watching(
  use: (watched: Watched) => Promise<void>,
  prepare: (folder: TempFolder) => Promise<unknown> = async () => undefined,
): Promise<void> {
  await withTempFolder("build-watch", async (folder) => {
    await writeSource(folder);
    await prepare(folder);
    const heard: Array<Heard> = [];
    let told: (one: Heard) => void = () => undefined;
    const hear = (one: Heard): void => {
      heard.push(one);
      told(one);
    };
    const names = (files: ReadonlyArray<WrittenFile>): ReadonlyArray<string> =>
      files.map(({ name }) => plainName(name));
    const settings = loadClientSettings(shipped);
    const { first, stop } = await watchClient(
      {
        source: folder.at("ui/"),
        built: folder.at("dist/"),
        settings: () => settings,
      },
      {
        built: (files) => {
          hear(names(files));
        },
        failed: (failed) => {
          hear({ failed });
        },
      },
    );
    const write: Watched["write"] = (name, text) =>
      folder.write(`ui/${name}`, text);
    try {
      await use({
        first: first === null ? null : names(first),
        write,
        change: async (name, text) => {
          const next = new Promise<Heard>((resolve) => {
            told = resolve;
          });
          await write(name, text);
          return next;
        },
        built: async (plain) => {
          const all = await namesIn(folder.at("dist/"));
          const [name = plain, ...more] = all.filter(
            (one) => plainName(one) === plain,
          );
          assert.deepEqual(more, [], `one ${plain} alone is left`);
          const bytes = await readIfPresent(folder.at(`dist/${name}`));
          return new TextDecoder().decode(bytes ?? undefined);
        },
        heard,
        stop,
      });
    } finally {
      await stop();
    }
  });
}

/**
 * Reads a file of the client's source, with a change to it.
 *
 * @param file - Its name.
 * @param from - What is changed: the first place that has it.
 * @param to - What stands there instead.
 * @returns The changed text.
 */
function changed(file: string, from: string, to: string): string {
  const text = repositoryText(`${PAGE_FOLDER}/${file}`);
  assert.ok(text.includes(from), `${file} has ${from}`);
  return text.replace(from, to);
}

describe("the watch over the client's source", () => {
  test("builds the whole client first, and says so once it has", async () => {
    await watching(async ({ first, heard, built }) => {
      assert.deepEqual(
        [...(first ?? [])].sort(),
        ["app.js", ...plainSources()].sort(),
      );
      assert.deepEqual(heard, []);
      assert.match(await built("app.js"), /a = 1/);
    });
  });

  test("builds again when the script changes, or anything that it imports", async () => {
    await watching(async ({ write, change, built }) => {
      const both = ["app.js", "index.html"];
      const second = "export const a = 2;\n";
      assert.deepEqual(await change("part.ts", second), both);
      assert.match(await built("app.js"), /a = 2/);
      await write("new.ts", "export const b = 3;\n");
      const main = 'import { b } from "./new.ts";\nlog(b);\n';
      assert.deepEqual(await change("main.ts", main), both);
      assert.match(await built("app.js"), /b = 3/);
      const later = "export const b = 4;\n";
      assert.deepEqual(await change("new.ts", later), both);
      assert.match(await built("app.js"), /b = 4/);
    });
  });

  test("builds again when the User Manual changes, also where the page shows a part of it", async () => {
    await watching(async ({ change, built }) => {
      const title = changed("user-manual.html", "</h1>", " Again</h1>");
      assert.deepEqual(await change("user-manual.html", title), [
        "user-manual.html",
      ]);
      assert.match(await built("user-manual.html"), / Again<\/h1>/);
      const region = "<!-- gofurs:region accuracy-notice -->";
      const notice = changed("user-manual.html", region, `${region}<p>Hi</p>`);
      assert.deepEqual(await change("user-manual.html", notice), [
        "index.html",
        "user-manual.html",
      ]);
      assert.match(await built("index.html"), /<p>Hi<\/p>/);
    });
  });

  test("builds again when the Disclosure, the page, the stylesheet or an icon changes", async () => {
    await watching(async ({ change, built }) => {
      const disclosure = changed("disclosure.html", "</h1>", " Again</h1>");
      const heard = await change("disclosure.html", disclosure);
      assert.ok(Array.isArray(heard) && heard.includes("disclosure.html"));
      assert.match(await built("disclosure.html"), / Again<\/h1>/);
      const page = changed("index.html", "</main>", "<p>More</p></main>");
      assert.deepEqual(await change("index.html", page), ["index.html"]);
      const pages = ["index.html", "user-manual.html", "disclosure.html"];
      for (const [file, text] of [
        ["styles.css", "body { margin: 9px; }\n"],
        ["favicon.svg", "<svg></svg>\n"],
      ] as const) {
        assert.deepEqual(await change(file, text), [file, ...pages]);
        assert.equal(await built(file), text);
      }
    });
  });

  test("says that nothing is new after a change without an effect", async () => {
    await watching(async ({ change }) => {
      const text = "// a comment\nexport const a = 1;\n";
      assert.deepEqual(await change("part.ts", text), []);
    });
  });

  test("goes on after a build that failed: the folder keeps what it had until the next change", async () => {
    await watching(async ({ change, built }) => {
      const before = await built("index.html");
      const mark = "<!-- gofurs:include nothing -->";
      const page = changed("index.html", "</main>", `${mark}</main>`);
      assert.deepEqual(await change("index.html", page), {
        failed:
          "an include mark is not written as " +
          "<!-- gofurs:include file.html#region -->",
      });
      assert.equal(await built("index.html"), before);
      const mended = changed("index.html", "</main>", "<p>More</p></main>");
      assert.deepEqual(await change("index.html", mended), ["index.html"]);
      assert.match(await built("index.html"), /<p>More<\/p>/);
    });
  });

  test("goes on after a first build that failed too", async () => {
    await watching(
      async ({ first, heard, change }) => {
        assert.equal(first, null);
        assert.equal(heard.length, 1);
        const page = repositoryText(`${PAGE_FOLDER}/index.html`);
        const later = await change("index.html", page);
        assert.ok(Array.isArray(later) && later.includes("app.js"));
      },
      (folder) => folder.write("ui/index.html", "<!-- gofurs:include x -->"),
    );
  });

  test("leaves it to esbuild to say why the script cannot be bundled, and goes on", async () => {
    await withTempFolder("build-watch", async (folder) => {
      await writeSource(folder);
      await folder.write("ui/part.ts", "export const = ;\n");
      /*- As a program of its own: esbuild writes to the terminal. */
      const run = runScript([
        'import { writeFile } from "node:fs/promises";',
        'import { loadClientSettings } from "./lib/config/client-settings.ts";',
        'import { watchClient } from "./scripts/build-page/build-client.ts";',
        'import { shipped } from "./tests/helpers/config.ts";',
        `const at = (name) => new URL(name, "${folder.at("").href}");`,
        "const settings = () => loadClientSettings(shipped);",
        "let mended;",
        "const next = new Promise((resolve) => { mended = resolve; });",
        "const { first, stop } = await watchClient(",
        '  { source: at("ui/"), built: at("dist/"), settings },',
        "  {",
        "    built: (files) => { mended(files.length); },",
        '    failed: (reason) => { console.log("failed:", reason); },',
        "  },",
        ");",
        'console.log("first:", first);',
        'await writeFile(at("ui/part.ts"), "export const a = 2;\\n");',
        'console.log("then:", await next);',
        "await stop();",
      ]);
      assert.equal(run.status, 0, shownBy(run));
      const files = plainSources().length + 1;
      assert.equal(run.stdout, `failed: null\nfirst: null\nthen: ${files}\n`);
      assert.match(run.stderr, /\[ERROR\] .+[^]*part\.ts:1:13/);
    });
  });

  test("writes a build to its end when Ctrl+C comes meanwhile, which ends esbuild's own process at once", async () => {
    await withTempFolder("build-watch", async (folder) => {
      await writeSource(folder);
      const run = await runScriptInGroup([
        'import { writeFile } from "node:fs/promises";',
        'import { loadClientSettings } from "./lib/config/client-settings.ts";',
        'import { watchClient } from "./scripts/build-page/build-client.ts";',
        'import { shipped } from "./tests/helpers/config.ts";',
        `const at = (name) => new URL(name, "${folder.at("").href}");`,
        "let builds = 0;",
        "const settings = () => {",
        "  builds += 1;",
        '  if (builds === 2) { process.kill(0, "SIGINT"); }',
        "  return loadClientSettings(shipped);",
        "};",
        "const { stop } = await watchClient(",
        '  { source: at("ui/"), built: at("dist/"), settings },',
        "  {",
        '    built: (files) => { console.log("built:", files.length); },',
        '    failed: (reason) => { console.log("failed:", reason); },',
        "  },",
        ");",
        'process.on("SIGINT", async () => {',
        "  process.exitCode = 130;",
        "  await stop();",
        '  console.log("stopped");',
        "});",
        'await writeFile(at("ui/part.ts"), "export const a = 2;\\n");',
      ]);
      assert.equal(shownBy(run), "built: 2\nstopped\n");
      assert.equal(run.status, 130);
    });
  });

  test("builds no more once it is stopped", async () => {
    await watching(async ({ stop, write, heard }) => {
      await stop();
      await write("part.ts", "export const a = 2;\n");
      await new Promise((resolve) => {
        setTimeout(resolve, 500);
      });
      assert.deepEqual(heard, []);
    });
  });
});

/** A watch that only records what it is asked, and what a test does with it. */
interface Recorded {
  /** What the module asked to be watched. */
  readonly work: ClientWork;
  /** Whom it had told of the builds. */
  readonly hear: BuildListener;
  /** What the terminal shows. */
  readonly lines: ReadonlyArray<KeptLine>;
  /** How often the page was said to have changed. */
  readonly changes: () => number;
  /** What the module gave back. */
  readonly watch: ClientWatch;
}

/** Two files of the client, as a build tells of them. */
const FILES: ReadonlyArray<WrittenFile> = [
  { name: "styles-0123456789abcdef.css", bytes: 2048, isNew: true },
  { name: "index.html", bytes: 1536, isNew: true },
];

/** The lines that tell of them. */
const FILE_LINES: ReadonlyArray<KeptLine> = [
  {
    level: "info",
    line: "[build] app/staking/dist/styles-0123456789abcdef.css 2.0 kB",
  },
  { level: "info", line: "[build] app/staking/dist/index.html 1.5 kB" },
];

/** The line that says that the watch is on. */
const WATCHED: KeptLine = {
  level: "info",
  line:
    "[some-tool] the source of the page is watched: each change to it " +
    "builds the page again",
};

/**
 * Has the module watch the page, with a watch that only records.
 *
 * @param first - What was new after the first build.
 * @param overrides - The folder of the setting overrides.
 * @returns What it asked, and what it said.
 */
async function recorded(
  first: ClientWatch["first"] = [],
  overrides: string | null = null,
): Promise<Recorded> {
  const lines: Array<KeptLine> = [];
  const asked: Array<Parameters<typeof watchClient>> = [];
  let changes = 0;
  const given: ClientWatch = { first, stop: async () => undefined };
  const watch = await watchPage({
    overrides,
    tag: "some-tool",
    log: levelsInto(lines),
    changed: () => {
      changes += 1;
    },
    watch: async (...args) => {
      asked.push(args);
      return given;
    },
  });
  const [args, ...more] = asked;
  assert.ok(args !== undefined);
  assert.deepEqual(more, []);
  assert.equal(watch, given);
  const [work, hear] = args;
  return { work, hear, lines, changes: () => changes, watch };
}

describe("the watch over the app's own page", () => {
  test("has the app's own source built into the folder that the server reads", async () => {
    const { work } = await recorded();
    const root = `${repositoryRoot().replace(/[\\/]$/, "")}/`;
    assert.equal(work.source, SOURCE_FOLDER);
    assert.equal(
      fileURLToPath(work.source).replaceAll("\\", "/"),
      `${root.replaceAll("\\", "/")}${PAGE_FOLDER}/`,
    );
    assert.equal(work.built, BUILT_FOLDER);
  });

  test("has the settings read anew for each build, with the overrides of the folder that is named", async () => {
    const folder = await tempFolder("build-watch");
    try {
      const { work } = await recorded([], folder.path);
      assert.deepEqual(work.settings(), loadClientSettings(shipped));
      await folder.write("page.json", JSON.stringify({ refreshSeconds: 45 }));
      assert.equal(work.settings().refreshMs, 45_000);
    } finally {
      await folder.dispose();
    }
  });

  test("tells what the first build made, and that the source is watched", async () => {
    const { lines, changes } = await recorded(FILES);
    assert.deepEqual(lines, [...FILE_LINES, WATCHED]);
    assert.equal(changes(), 0);
    for (const first of [[], null]) {
      assert.deepEqual((await recorded(first)).lines, [WATCHED]);
    }
  });

  test("tells what a later build made, and that the page has changed", async () => {
    const { hear, lines, changes } = await recorded();
    hear.built(FILES);
    assert.deepEqual(lines, [WATCHED, ...FILE_LINES]);
    assert.equal(changes(), 1);
  });

  test("says that a build changed nothing, and then the page counts as the one before", async () => {
    const { hear, lines, changes } = await recorded();
    hear.built([]);
    assert.deepEqual(lines.slice(1), [
      {
        level: "info",
        line: "[some-tool] built again: nothing in the page has changed",
      },
    ]);
    assert.equal(changes(), 0);
  });

  test("says why a build failed, or that esbuild has said so above, and what happens next", async () => {
    const { hear, lines, changes } = await recorded();
    hear.failed("no such region");
    hear.failed(null);
    const next = "The build before it stays. The next change builds again.";
    assert.deepEqual(lines.slice(1), [
      {
        level: "error",
        line:
          "[some-tool] the page could not be built: no such region. " + next,
      },
      {
        level: "error",
        line:
          "[some-tool] the page could not be built, and the lines above " +
          `say why. ${next}`,
      },
    ]);
    assert.equal(changes(), 0);
  });
});

describe("npm run build:watch", () => {
  /**
   * Runs the command with a watch that only records its calls.
   *
   * @param args - The command's arguments.
   * @returns The folder that each watch was given, and what it wrote.
   */
  const ran = async (
    args: ReadonlyArray<string>,
  ): Promise<{
    readonly watches: ReadonlyArray<string | null>;
    readonly run: CommandRun;
  }> => {
    const watches: Array<string | null> = [];
    const command = buildCommand({
      watch: async (overrides) => {
        watches.push(overrides);
      },
    });
    return { run: await runCommand(command, args), watches };
  };

  test("watches the page, with the overrides of config/overrides/ or of the folder that is named", async () => {
    assert.deepEqual((await ran([])).watches, [null]);
    const { watches } = await ran(["--overrides", "/home/me/settings"]);
    assert.deepEqual(watches, ["/home/me/settings"]);
  });

  test("refuses an option or an argument that it does not have, and watches nothing", async () => {
    for (const [args, said] of [
      [["--no-logo"], /unknown option '--no-logo'/],
      [["--overrides"], /option '--overrides <folder>' argument missing/],
      [["staking"], /too many arguments/],
    ] as const) {
      const { watches, run } = await ran(args);
      assert.deepEqual(watches, [], args.join(" "));
      assert.equal(run.exitCode, 1, args.join(" "));
      assert.match(run.stderr, said);
    }
  });

  test("its help says what is watched, what is not, and how a change shows in the browser", async () => {
    const { watches, run } = await ran(["--help"]);
    assert.deepEqual(watches, []);
    assert.equal(run.exitCode, 0);
    const help = onOneLine(run.stdout);
    for (const phrase of [
      "Usage: build-watch [options]",
      "npm run build:watch",
      "the app's page, its script and all the code that the script imports, the stylesheet, the User Manual, the Disclosure and the icon's files.",
      "The next change builds again.",
      "npm run build-and-start",
      "A change to the server's code or to a setting is no part of the page. The app takes it from its next start on.",
      "Exit codes: 130 after Ctrl+C, 143 after a SIGTERM, 129 when its window was closed. 1 for bad arguments.",
    ]) {
      assert.ok(help.includes(phrase), `the help says: ${phrase}`);
    }
  });

  test("is the script that package.json names, and runs as a program of its own", () => {
    assert.equal(
      npmScripts()["build:watch"],
      `exec node --import tsx ${ENTRY}`,
    );
    const help = runProgram(ENTRY, ["--help"]);
    assert.equal(help.status, 0, shownBy(help));
    assert.match(withoutTimes(help.stdout), /^Usage: build-watch \[options\]/);
    const wrong = runProgram(ENTRY, ["--nope"]);
    assert.equal(wrong.status, 1, shownBy(wrong));
    assert.match(wrong.stderr, /unknown option '--nope'/);
  });
});
