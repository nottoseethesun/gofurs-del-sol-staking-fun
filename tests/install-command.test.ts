/**
 * Tests of the command behind `npm run test-install`
 * (`scripts/test-install/cli.ts`), of the systems it knows and how one is
 * started (`systems.ts`, `launch.ts`), of the stand-in for npm's registry
 * (`registry.ts`), and of how the person at the container's keyboard is
 * written for LXD (`person.ts`). No test starts LXD or reaches npm.
 *
 * @module
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  buildCommand,
  containerFor,
  EXIT,
  installsOf,
  WAYS,
  type TestInstallOptions,
} from "../scripts/test-install/cli.ts";
import { launchSystem } from "../scripts/test-install/launch.ts";
import { asPerson, typing } from "../scripts/test-install/person.ts";
import { standInRegistry } from "../scripts/test-install/registry.ts";
import { SYSTEM_NAMES, SYSTEMS } from "../scripts/test-install/systems.ts";
import {
  docsHeadings,
  docsRows,
  docsSection,
} from "./helpers/docs-markdown.ts";
import {
  onOneLine,
  runCommand,
  type CommandRun,
} from "./helpers/scripts-command.ts";
import { npmScripts, repositoryText } from "./helpers/scripts-repository.ts";

/**
 * Runs the command on an argument list, with an action that only keeps
 * what it was given.
 *
 * @param args - The arguments.
 * @returns The way and the options, when it ran, and what it wrote.
 */
async function parsed(...args: Array<string>): Promise<{
  readonly acted: ReadonlyArray<unknown>;
  readonly run: CommandRun;
}> {
  const acted: Array<unknown> = [];
  const command = buildCommand().action(
    (way: string | undefined, options: TestInstallOptions) => {
      acted.push([way, options]);
    },
  );
  return { run: await runCommand(command, args), acted };
}

describe("npm run test-install", () => {
  test("tries every way, or the one it is given", async () => {
    assert.deepEqual((await parsed()).acted, [[undefined, {}]]);
    for (const way of WAYS) {
      assert.deepEqual((await parsed(way)).acted, [[way, {}]]);
    }
    assert.deepEqual(WAYS, ["npm", "release", "git"]);
  });

  test("takes --keep and --published", async () => {
    assert.deepEqual((await parsed("git", "--keep", "--published")).acted, [
      ["git", { keep: true, published: true }],
    ]);
  });

  test("takes each system by its name", async () => {
    for (const system of SYSTEM_NAMES) {
      assert.deepEqual((await parsed("--system", system)).acted, [
        [undefined, { system }],
      ]);
    }
  });

  test("refuses another way, a second one, another system and an unknown option", async () => {
    for (const [args, says] of [
      [["snap"], /Allowed choices are npm, release, git/],
      [
        ["--system", "windows"],
        /Allowed choices are ubuntu, almalinux, centos\./,
      ],
      [["npm", "git"], /too many arguments/],
      [["--kept"], /unknown option '--kept'/],
    ] as const) {
      const { acted, run } = await parsed(...args);
      assert.deepEqual(acted, []);
      assert.equal(run.exitCode, EXIT.notRun);
      assert.match(run.stderr, says);
    }
  });

  test("says in its help what it needs, what it installs, and how it ends", async () => {
    const help = onOneLine((await parsed("--help")).run.stdout);
    for (const phrase of [
      "Creates a new LXD container of a stock Linux system, with nothing else on it",
      "it types the README's own commands for that system",
      "Without --system it tries each in turn",
      "What is installed is this working copy, uncommitted changes included",
      "It needs Linux with LXD, set up by lxd init",
      "It is no part of the gate",
      "Exit codes: 0 every check held, 1 bad arguments or no LXD here, 2 a step or a check failed, or a container could not be deleted.",
      ...installsOf(undefined, {}).map(containerFor),
      ...SYSTEM_NAMES.map((name) => `${name} ${SYSTEMS[name].title}`),
    ]) {
      assert.ok(help.includes(phrase), `the help says: ${phrase}`);
    }
  });

  test("is no part of the gate", () => {
    const scripts = npmScripts();
    assert.ok(Object.hasOwn(scripts, "test-install"));
    for (const gate of ["check", "check:ci", "test", "test:folders-kept"]) {
      assert.doesNotMatch(scripts[gate] ?? "", /test-install/, gate);
    }
  });
});

describe("the installs that a run tests", () => {
  test("are every way on a system of each family, or on the one that is asked for", () => {
    assert.deepEqual(installsOf(undefined, {}), [
      { system: "ubuntu", way: "npm" },
      { system: "ubuntu", way: "release" },
      { system: "ubuntu", way: "git" },
      { system: "almalinux", way: "npm" },
      { system: "almalinux", way: "release" },
      { system: "almalinux", way: "git" },
      { system: "centos", way: "npm" },
      { system: "centos", way: "release" },
      { system: "centos", way: "git" },
    ]);
    assert.deepEqual(installsOf("git", { system: "almalinux" }), [
      { system: "almalinux", way: "git" },
    ]);
  });

  test("have Ubuntu for the README's steps with apt, and the two of Red Hat's kind for those with dnf", () => {
    assert.deepEqual(
      SYSTEM_NAMES.map((name) => [name, SYSTEMS[name].family]),
      [
        ["ubuntu", "debian"],
        ["almalinux", "redhat"],
        ["centos", "redhat"],
      ],
    );
  });

  test("are on the Linux systems that the architecture document names, and on no other", () => {
    const text = repositoryText("docs/architecture.md");
    const heading = docsHeadings(text).find(
      (one) => one.anchor === "the-operating-systems",
    );
    assert.ok(heading, "the document names the operating systems");
    assert.deepEqual(
      docsRows(docsSection(text, heading))
        .filter(([, , how]) => how === "By the install test")
        .map(([system]) => system),
      SYSTEM_NAMES.map((name) => SYSTEMS[name].title),
    );
  });

  test("have a container each, whose name tells the system and the way", () => {
    const names = SYSTEM_NAMES.flatMap((system) =>
      installsOf(undefined, { system }),
    ).map(containerFor);
    assert.equal(new Set(names).size, SYSTEM_NAMES.length * WAYS.length);
    assert.ok(names.includes("gofurs-del-sol-install-test-almalinux-npm"));
    /*- LXD takes a name of at most 63 letters, digits and hyphens. */
    for (const name of names) {
      assert.match(name, /^[a-z][a-z\d-]{0,61}[a-z\d]$/);
    }
  });
});

describe("a new container", () => {
  /**
   * Starts one, and keeps what was done for it.
   *
   * @param system - The system's name.
   * @returns Each step, as it was asked for.
   */
  async function launched(
    system: (typeof SYSTEM_NAMES)[number],
  ): Promise<ReadonlyArray<ReadonlyArray<string>>> {
    const steps: Array<ReadonlyArray<string>> = [];
    await launchSystem("a-container", SYSTEMS[system], {
      launchUbuntu: async (container) => {
        steps.push(["crypto-price-fetchers", container]);
      },
      mustLxc: async (step, args) => {
        steps.push([step, ...args]);
      },
    });
    return steps;
  }

  test("of Ubuntu is started by the step of crypto-price-fetchers, which knows its image", async () => {
    assert.deepEqual(await launched("ubuntu"), [
      ["crypto-price-fetchers", "a-container"],
    ]);
  });

  test("of another system is started from its own image, with the person's account, and has booted", async () => {
    for (const name of SYSTEM_NAMES.filter((one) => one !== "ubuntu")) {
      const [start, wait, ...more] = await launched(name);
      assert.deepEqual(start?.slice(1, 5), [
        "launch",
        SYSTEMS[name].image,
        "a-container",
        "--config",
      ]);
      const firstBoot = start.at(5) ?? "";
      assert.match(firstBoot, /^cloud-init\.user-data=#cloud-config\n/);
      assert.match(firstBoot, /\nuser:\n {2}name: ubuntu\n/);
      assert.deepEqual(wait?.slice(1), [
        "exec",
        "a-container",
        "--",
        "cloud-init",
        "status",
        "--wait",
      ]);
      assert.deepEqual(more, []);
    }
  });
});

describe("the stand-in for npm's registry", () => {
  const bytes = new TextEncoder().encode("the package");
  const answer = standInRegistry(
    { manifest: { name: "an-app", version: "1.2.3", bin: "x.js" }, bytes },
    { standIn: "http://127.0.0.1:4873", real: "https://registry.example" },
  );

  test("knows the app under its name, in this copy's version alone", () => {
    const { status, headers, body } = answer("/an-app");
    assert.equal(status, 200);
    assert.deepEqual(headers, { "content-type": "application/json" });
    assert.deepEqual(JSON.parse(String(body)), {
      name: "an-app",
      "dist-tags": { latest: "1.2.3" },
      versions: {
        "1.2.3": {
          name: "an-app",
          version: "1.2.3",
          bin: "x.js",
          dist: {
            tarball: "http://127.0.0.1:4873/an-app/-/an-app-1.2.3.tgz",
            integrity: `sha512-${createHash("sha512").update(bytes).digest("base64")}`,
          },
        },
      },
    });
  });

  test("hands out the package at the address it gave", () => {
    const { status, body } = answer("/an-app/-/an-app-1.2.3.tgz");
    assert.equal(status, 200);
    assert.equal(body, bytes);
  });

  test("sends npm on to the real registry for all else", () => {
    for (const path of ["/tsx", "/tsx/-/tsx-4.19.0.tgz", "/an-app-2", "/"]) {
      assert.deepEqual(answer(path), {
        status: 307,
        headers: { location: `https://registry.example${path}` },
        body: "",
      });
    }
  });
});

describe("the person at the container's keyboard", () => {
  test("is the image's ordinary account, at home, with no terminal unless one is asked for", () => {
    assert.deepEqual(asPerson("a-container", ["ls", "-A"]), [
      "exec",
      "a-container",
      "--force-noninteractive",
      "--user",
      "1000",
      "--group",
      "1000",
      "--cwd",
      "/home/ubuntu",
      "--env",
      "HOME=/home/ubuntu",
      "--env",
      "USER=ubuntu",
      "--env",
      "LOGNAME=ubuntu",
      "--",
      "ls",
      "-A",
    ]);
  });

  test("types a text whole in a new login shell, which stops at the first command that fails", () => {
    const args = typing("a-container", "one\ntwo", {
      folder: "/somewhere",
      settings: ["BROWSER=curl"],
      terminal: true,
    });
    assert.ok(args.includes("--force-interactive"));
    assert.equal(args[args.indexOf("--cwd") + 1], "/somewhere");
    assert.ok(args.includes("BROWSER=curl"));
    assert.deepEqual(args.slice(args.indexOf("--") + 1), [
      "bash",
      "--login",
      "-c",
      "set -e -o pipefail\none\ntwo",
    ]);
  });
});
