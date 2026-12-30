/**
 * Tests of the page build (`scripts/build-page/`): how the page is
 * assembled from the parts it names (`assemble.ts`), and the command
 * behind `npm run build` (`cli.ts`). The command's tests cover the
 * check of `config/` that comes before anything is built, the steps
 * each option runs, in order, the help, and that each npm script that
 * builds runs the steps its name promises. The steps are fakes: no test
 * builds a page, writes a file or fetches a logo.
 *
 * @module
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { posix } from "node:path";
import { UserError } from "../lib/user-error.ts";
import {
  AssembleError,
  includesOf,
  regionOf,
  withIncludes,
} from "../scripts/build-page/assemble.ts";
import { ConfigBrokenError, buildCommand } from "../scripts/build-page/cli.ts";
import { DIST_FOLDER, builtPaths } from "./helpers/page-client.ts";
import {
  onOneLine,
  runCommand,
  type CommandRun,
} from "./helpers/scripts-command.ts";
import {
  npmScripts,
  packageField,
  repositoryList,
  repositoryText,
} from "./helpers/scripts-repository.ts";

/** The build's entry point, as the npm scripts name it. */
const ENTRY = "scripts/build-page/index.ts";

/** A file with one marked region, as the Disclosure holds its text. */
const DISCLOSURE = [
  "<h1>Disclosure</h1>",
  "<!-- gofurs:region disclosure -->",
  "  <p>Staking is not a deposit.</p>",
  "<!-- gofurs:end disclosure -->",
  "<footer>the end</footer>",
].join("\n");

/** A file with two marked regions. */
const MANUAL = [
  "<!-- gofurs:region help-topics -->",
  "<p>What a stake is.</p>",
  "<!-- gofurs:end help-topics -->",
  "<main>the whole manual</main>",
  "<!-- gofurs:region fees -->",
  "<p>A fee of $1 or $& is shown as it is.</p>",
  "<!-- gofurs:end fees -->",
].join("\n");

/** Why a mark that only looks like an include stops the build. */
const BAD_MARK =
  "an include mark is not written as <!-- gofurs:include file.html#region -->";

/**
 * Checks that a call stops with an assembly error of a given message.
 *
 * @param assemble - The call.
 * @param message - What the error must say.
 */
function refuses(assemble: () => unknown, message: string): void {
  assert.throws(assemble, (error: unknown) => {
    assert.ok(error instanceof AssembleError);
    assert.equal(error.name, "AssembleError");
    assert.equal(error.message, message);
    return true;
  });
}

/**
 * Runs the build's command with steps that only record their calls.
 *
 * @param args - The command's arguments.
 * @param came - Whether the app came with its client built.
 * @returns Each step run, in order, the folder of overrides that each
 *   step that reads the settings was given, each line logged, and what
 *   the command wrote.
 */
async function built(
  args: ReadonlyArray<string>,
  came = false,
): Promise<{
  readonly steps: ReadonlyArray<string>;
  readonly folders: ReadonlyArray<string | null | undefined>;
  readonly lines: ReadonlyArray<string>;
  readonly run: CommandRun;
}> {
  const steps: Array<string> = [];
  const folders: Array<string | null | undefined> = [];
  const lines: Array<string> = [];
  const step =
    (name: string) =>
    (overrides?: string | null): Promise<void> => {
      steps.push(name);
      folders.push(overrides);
      return Promise.resolve();
    };
  const command = buildCommand({
    checkConfig: (overrides) => {
      steps.push("config");
      folders.push(overrides);
      return [];
    },
    cameBuilt: () => came,
    buildPage: step("page"),
    buildLauncher: step("launcher"),
    saveLogos: step("logos"),
    log: (line) => {
      lines.push(line);
    },
  });
  return { steps, folders, lines, run: await runCommand(command, args) };
}

describe("the parts a page names", () => {
  test("are listed in the page's order, each with its file and its region", () => {
    const page =
      "<body><!-- gofurs:include disclosure.html#disclosure -->" +
      "<p>between</p><!-- gofurs:include user-manual.html#help-topics -->";
    assert.deepEqual(includesOf(page), [
      { file: "disclosure.html", region: "disclosure" },
      { file: "user-manual.html", region: "help-topics" },
    ]);
  });

  test("are none in a page without a mark, whatever other comments it holds", () => {
    assert.deepEqual(includesOf("<p>plain</p>"), []);
    assert.deepEqual(
      includesOf(
        "<!-- a note --><!-- gofurs:region x --><!-- gofurs:end x -->",
      ),
      [],
    );
  });

  test("a mark that only looks like one stops the build, rather than staying in the page", () => {
    for (const mark of [
      "<!-- gofurs:include disclosure.html -->",
      "<!-- gofurs:include Disclosure.html#disclosure -->",
      "<!-- gofurs:include disclosure.html#Disclosure -->",
      "<!-- gofurs:include  disclosure.html#disclosure -->",
      "<!-- gofurs:include disclosure.html#disclosure-->",
      "<!--gofurs:include disclosure.html#disclosure -->",
      "<!-- gofurs:include ../secret.html#all -->",
      "<!-- gofurs:include -->",
    ]) {
      refuses(() => includesOf(`<p>before</p>${mark}`), BAD_MARK);
    }
  });

  test("one bad mark among good ones still stops the build", () => {
    refuses(
      () =>
        includesOf(
          "<!-- gofurs:include disclosure.html#disclosure -->" +
            "<!-- gofurs:include user-manual.html -->",
        ),
      BAD_MARK,
    );
  });
});

describe("a marked region of a file", () => {
  test("is what stands between its two marks, without the space around it", () => {
    assert.equal(
      regionOf(DISCLOSURE, "disclosure", "disclosure.html"),
      "<p>Staking is not a deposit.</p>",
    );
  });

  test("is found by its name among a file's regions", () => {
    assert.equal(
      regionOf(MANUAL, "help-topics", "user-manual.html"),
      "<p>What a stake is.</p>",
    );
    assert.equal(
      regionOf(MANUAL, "fees", "user-manual.html"),
      "<p>A fee of $1 or $& is shown as it is.</p>",
    );
  });

  test("may be empty", () => {
    const html = "<!-- gofurs:region none -->\n<!-- gofurs:end none -->";
    assert.equal(regionOf(html, "none", "a.html"), "");
  });

  test("that the file does not hold is refused, naming the file and both marks", () => {
    const message =
      'disclosure.html does not hold the region "terms", from ' +
      "<!-- gofurs:region terms --> to <!-- gofurs:end terms -->";
    refuses(() => regionOf(DISCLOSURE, "terms", "disclosure.html"), message);
    refuses(() => regionOf("", "terms", "disclosure.html"), message);
  });

  test("that is opened and never closed, or closed before it opens, is refused", () => {
    const message =
      'a.html does not hold the region "x", from <!-- gofurs:region x --> ' +
      "to <!-- gofurs:end x -->";
    refuses(
      () => regionOf("<!-- gofurs:region x --> text", "x", "a.html"),
      message,
    );
    refuses(
      () => regionOf("text <!-- gofurs:end x -->", "x", "a.html"),
      message,
    );
    refuses(
      () =>
        regionOf(
          "<!-- gofurs:end x --> text <!-- gofurs:region x -->",
          "x",
          "a.html",
        ),
      message,
    );
  });

  test("that is marked twice is refused: which text is meant is not known", () => {
    const once = "<!-- gofurs:region x -->one<!-- gofurs:end x -->";
    const message = 'a.html marks the region "x" twice';
    refuses(() => regionOf(`${once}${once}`, "x", "a.html"), message);
    refuses(
      () => regionOf(`${once}<!-- gofurs:end x -->`, "x", "a.html"),
      message,
    );
    refuses(
      () => regionOf(`<!-- gofurs:region x -->${once}`, "x", "a.html"),
      message,
    );
  });
});

describe("a page with its parts put in place", () => {
  /** The files a page may name, as the build reads them. */
  const sources = new Map([
    ["disclosure.html", DISCLOSURE],
    ["user-manual.html", MANUAL],
  ]);

  test("has each mark replaced by its region, and the rest left as it was", () => {
    const page =
      "<dialog>\n<!-- gofurs:include disclosure.html#disclosure -->\n" +
      "</dialog>\n<aside><!-- gofurs:include user-manual.html#help-topics -->" +
      "</aside>";
    assert.equal(
      withIncludes(page, sources),
      "<dialog>\n<p>Staking is not a deposit.</p>\n</dialog>\n" +
        "<aside><p>What a stake is.</p></aside>",
    );
  });

  test("shows a part wherever the page names it, more than once too", () => {
    const mark = "<!-- gofurs:include disclosure.html#disclosure -->";
    assert.equal(
      withIncludes(`${mark}|${mark}`, sources),
      "<p>Staking is not a deposit.</p>|<p>Staking is not a deposit.</p>",
    );
  });

  test("puts a part's text in as it is written, dollar signs and all", () => {
    assert.equal(
      withIncludes("<!-- gofurs:include user-manual.html#fees -->", sources),
      "<p>A fee of $1 or $& is shown as it is.</p>",
    );
  });

  test("is the page itself when it names no part", () => {
    assert.equal(withIncludes("<p>plain</p>", new Map()), "<p>plain</p>");
  });

  test("is refused when it names a file that was not read", () => {
    refuses(
      () => withIncludes("<!-- gofurs:include terms.html#all -->", sources),
      "the page names terms.html, which was not read",
    );
  });

  test("is refused when the file lacks the region it names", () => {
    refuses(
      () =>
        withIncludes("<!-- gofurs:include disclosure.html#terms -->", sources),
      'disclosure.html does not hold the region "terms", from ' +
        "<!-- gofurs:region terms --> to <!-- gofurs:end terms -->",
    );
  });

  test("is refused when a mark only looks like an include", () => {
    refuses(
      () => withIncludes("<!-- gofurs:include disclosure.html -->", sources),
      BAD_MARK,
    );
  });
});

describe("the app's own page", () => {
  /** The folder the page and the files it names are in. */
  const ui = "app/staking/ui/";

  test("names only files that are beside it", () => {
    const files = repositoryList();
    const includes = includesOf(repositoryText(`${ui}index.html`));
    assert.ok(includes.length > 0, "the page names no part");
    for (const { file } of includes) {
      assert.ok(files.includes(`${ui}${file}`), `${file} is not in ${ui}`);
    }
  });

  test("assembles with every part in place and no mark left", () => {
    const page = repositoryText(`${ui}index.html`);
    const includes = includesOf(page);
    const sources = new Map(
      includes.map(({ file }) => [file, repositoryText(`${ui}${file}`)]),
    );
    const html = withIncludes(page, sources);
    assert.doesNotMatch(html, /gofurs:include/);
    for (const { file, region } of includes) {
      const part = regionOf(sources.get(file) ?? "", region, file);
      assert.ok(part.length > 0, `${file}#${region} is empty`);
      assert.ok(html.includes(part), `${file}#${region} is not in the page`);
      assert.doesNotMatch(part, /gofurs:include/, `${file}#${region}`);
    }
  });
});

describe("the build's command", () => {
  test("checks config/, builds the page, then saves the tokens' logos", async () => {
    const { steps, lines, run } = await built([]);
    assert.deepEqual(steps, ["config", "page", "logos"]);
    assert.deepEqual(lines, [
      "[build] config/: every JSON file passes its JSON Schema",
    ]);
    assert.deepEqual(run, { stdout: "", stderr: "", exitCode: null });
  });

  test("--no-logo builds the page alone, which needs no internet", async () => {
    assert.deepEqual((await built(["--no-logo"])).steps, ["config", "page"]);
  });

  test("--launcher builds the installed command after the page, before the logos", async () => {
    assert.deepEqual((await built(["--launcher"])).steps, [
      "config",
      "page",
      "launcher",
      "logos",
    ]);
  });

  test("--no-logo --launcher builds the page and the installed command, and no logos", async () => {
    for (const args of [
      ["--no-logo", "--launcher"],
      ["--launcher", "--no-logo"],
    ]) {
      assert.deepEqual((await built(args)).steps, [
        "config",
        "page",
        "launcher",
      ]);
    }
  });

  test("--install keeps a client that came built, and says so: it only fetches the logos", async () => {
    const { steps, lines } = await built(["--install"], true);
    assert.deepEqual(steps, ["config", "logos"]);
    assert.deepEqual(lines, [
      "[build] config/: every JSON file passes its JSON Schema",
      "[build] the client came built with the app, and is kept",
    ]);
  });

  test("--install builds the client where none came built", async () => {
    const { steps } = await built(["--install"], false);
    assert.deepEqual(steps, ["config", "page", "logos"]);
  });

  test("without --install the client is built, also where one came built", async () => {
    assert.deepEqual((await built([], true)).steps, [
      "config",
      "page",
      "logos",
    ]);
    assert.deepEqual((await built(["--no-logo", "--launcher"], true)).steps, [
      "config",
      "page",
      "launcher",
    ]);
  });

  test("--overrides has the check, the page and the logos go by that folder, and by config/overrides/ without it", async () => {
    const named = await built(["--overrides", "/home/me/settings"]);
    assert.deepEqual(named.steps, ["config", "page", "logos"]);
    assert.deepEqual(named.folders, Array(3).fill("/home/me/settings"));
    assert.deepEqual((await built([])).folders, [null, null, null]);
  });

  test("builds nothing when a file under config/ breaks its JSON Schema, and names each problem", async () => {
    const problems = [
      'config server.json: "port" must be a whole number from 1 to 65535',
      "config extra.json: no JSON Schema is written for this file",
    ];
    for (const args of [[], ["--launcher"], ["--no-logo", "--launcher"]]) {
      const steps: Array<string> = [];
      const lines: Array<string> = [];
      const command = buildCommand({
        checkConfig: () => problems,
        cameBuilt: () => false,
        buildPage: async () => {
          steps.push("page");
        },
        buildLauncher: async () => {
          steps.push("launcher");
        },
        saveLogos: async () => {
          steps.push("logos");
        },
        log: (line) => {
          lines.push(line);
        },
      });
      await assert.rejects(runCommand(command, args), (error: unknown) => {
        assert.ok(error instanceof ConfigBrokenError);
        assert.ok(error instanceof UserError);
        assert.equal(error.name, "ConfigBrokenError");
        assert.equal(
          error.message,
          "nothing is built: fix the config above, then build again",
        );
        return true;
      });
      assert.deepEqual(steps, []);
      assert.deepEqual(
        lines,
        problems.map((problem) => `[build] ${problem}`),
      );
    }
  });

  test("a page that cannot be built stops the build: no command, no logos", async () => {
    const steps: Array<string> = [];
    const command = buildCommand({
      checkConfig: () => [],
      cameBuilt: () => false,
      buildPage: () => Promise.reject(new Error("esbuild gave no bundle")),
      buildLauncher: async () => {
        steps.push("launcher");
      },
      saveLogos: async () => {
        steps.push("logos");
      },
      log: () => {},
    });
    await assert.rejects(runCommand(command, ["--launcher"]), {
      message: "esbuild gave no bundle",
    });
    assert.deepEqual(steps, []);
  });

  test("refuses an option or an argument it does not have, and builds nothing", async () => {
    for (const [args, said] of [
      [["--nope"], /unknown option '--nope'/],
      [["--logo"], /unknown option '--logo'/],
      [["staking"], /too many arguments/],
    ] as const) {
      const { steps, run } = await built(args);
      assert.deepEqual(steps, [], args.join(" "));
      assert.equal(run.exitCode, 1, args.join(" "));
      assert.match(run.stderr, said);
      assert.equal(run.stdout, "");
    }
  });

  test("--help goes to stdout, exits 0, and builds nothing", async () => {
    const { steps, run } = await built(["--help"]);
    assert.deepEqual(steps, []);
    assert.equal(run.exitCode, 0);
    assert.equal(run.stderr, "");
    assert.match(run.stdout, /^Usage: build-page \[options\]/);
  });

  test("its help gives each option, the npm scripts, a logo's fallback and the exit codes", async () => {
    const help = onOneLine((await built(["--help"])).run.stdout);
    for (const phrase of [
      "--no-logo do not fetch the tokens' logos; needs no internet",
      "--launcher also build the command that npm installs",
      "--install keep a client that came built, as an install does",
      "--overrides <folder> read setting overrides from this folder",
      "npm run build the client, and the tokens' logos",
      "npm run build:page the client only; needs no internet",
      "npm run build:watch the client only, again at each change to it",
      "npm run build-and-start the build, and then the app, with that watch",
      "With --overrides, the overrides come from the folder it names, and config/overrides/ is not read. Name the folder that the app is started with.",
      "npm runs it with --launcher before it packs the app for publishing. That also bundles the installed command, app/staking/dist/launcher.js, which starts the server.",
      "npm runs it with --install at the end of an install. The package on npm and the download of a GitHub release come with the client built, so there it only fetches the logos.",
      "In a clone it builds the client at every install, since git may have changed the code.",
      "A file that breaks one is named, with its key, and nothing is built.",
      "The HTML also gets the settings the client starts with, as config/ says them. The address of an rpc endpoint is never one of them.",
      "The User Manual, the Disclosure, the stylesheet and the icon's files belong to the client too.",
      "Every file of the client but its pages is written under a name that has a hash of its content, such as styles-3f2a9c1de4b5a697.css, and the pages name it so. A changed file gets another name, so no cache takes it for the old one. The build then removes the file that it wrote before.",
      "The logos of the coin and of the staking token are fetched from the addresses in config/defaults/token-logo.json, and saved in app/staking/dist/ as token-logo.png and staking-token-logo.png.",
      "When one cannot be fetched, the build says why and still succeeds. A logo saved earlier is kept.",
      "The server reads config/, the client and the logos when it starts. So a running app goes on with what it started with: start it again after a build. One that npm run build-and-start started takes each new client by itself.",
      "The app gives the client the settings it started with, whatever the build put there.",
      "Exit codes: 0 built, 1 bad arguments, a file under config/ that breaks its JSON Schema, or the client could not be built.",
    ]) {
      assert.ok(help.includes(phrase), `the help says: ${phrase}`);
    }
  });
});

describe("the npm scripts that build", () => {
  /**
   * The steps an npm script runs, by its own arguments to the build.
   *
   * @param name - The script's name.
   * @returns Each step, in order.
   */
  async function stepsOf(name: string): Promise<ReadonlyArray<string>> {
    const words = (npmScripts()[name] ?? "").split(" ");
    const entry = words.indexOf(ENTRY);
    assert.ok(entry !== -1, `npm run ${name} does not run ${ENTRY}`);
    assert.deepEqual(words.slice(0, entry), ["node", "--import", "tsx"]);
    return (await built(words.slice(entry + 1))).steps;
  }

  test("npm run build builds the page, and fetches the tokens' logos", async () => {
    assert.deepEqual(await stepsOf("build"), ["config", "page", "logos"]);
  });

  test("npm run build:page builds the page only", async () => {
    assert.deepEqual(await stepsOf("build:page"), ["config", "page"]);
  });

  test("an install runs the build's command and then the icon's, and tells each that it is an install", () => {
    assert.equal(
      npmScripts().postinstall,
      `tsx ${ENTRY} --install && tsx scripts/desktop-icon/index.ts --install`,
    );
  });

  test("a pack builds the page and the installed command, and fetches nothing", async () => {
    assert.deepEqual(await stepsOf("prepack"), ["config", "page", "launcher"]);
  });

  test("the packed app holds what a pack builds, and its command is the bundled launcher", () => {
    const files = packageField("files") as ReadonlyArray<string>;
    const bin = packageField("bin");
    const { shipped } = builtPaths();
    for (const path of shipped) {
      const entries = files.filter((entry) => posix.matchesGlob(path, entry));
      assert.equal(entries.length, 1, `${path}: ${entries.join(", ")}`);
    }
    for (const entry of files.filter((one) => one.startsWith(DIST_FOLDER))) {
      const built = shipped.some((path) => posix.matchesGlob(path, entry));
      assert.ok(built, `no build makes what ${entry} names`);
    }
    assert.ok(typeof bin === "object" && bin !== null);
    assert.deepEqual(Object.values(bin), ["app/staking/dist/launcher.js"]);
  });

  test("npm start starts the server and builds nothing", () => {
    assert.equal(
      npmScripts().start,
      "exec node --import tsx app/staking/server/index.ts",
    );
  });

  test("the server, started on a page that is not built, names the script that builds it", () => {
    const entry = repositoryText("app/staking/server/index.ts");
    const named = /requirePageBuilt\([\w.]+, "([^"]+)"\)/.exec(entry)?.[1];
    assert.ok(
      named !== undefined,
      "the server starts without checking its page",
    );
    assert.equal(npmScripts()[named], `node --import tsx ${ENTRY}`);
  });
});
