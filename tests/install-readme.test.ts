/**
 * Tests of what the install test reads from the README
 * (`scripts/test-install/readme.ts`): that the real README has every
 * command and both logs' places as the install test reads them, so that
 * a change there which it cannot follow fails the gate; and that a
 * README which lacks one is refused with a sentence that says which.
 *
 * @module
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { APP_PACKAGE } from "../lib/app-name.ts";
import { loadLogSettings } from "../lib/config/log-settings.ts";
import {
  clonedAddress,
  readmeCommands,
} from "../scripts/test-install/readme.ts";
import { shipped } from "./helpers/config.ts";
import { packageField, repositoryText } from "./helpers/scripts-repository.ts";

/** The README. */
const README = repositoryText("README.md");

/**
 * Changes the README's text, which must hold what is changed.
 *
 * @param from - What is replaced, once.
 * @param to - What stands there instead.
 * @returns The changed text.
 */
function changed(from: string, to: string): string {
  assert.ok(README.includes(from), `the README has: ${from}`);
  return README.replace(from, to);
}

describe("what the install test reads from the real README", () => {
  test("is a command for each step from npm, with sudo, since the README's Node.js on Linux is the system's", () => {
    const { npm } = readmeCommands(README);
    const allowed = `--global --allow-scripts=${APP_PACKAGE},esbuild ${APP_PACKAGE}`;
    assert.equal(npm.install, `sudo npm install ${allowed}`);
    assert.equal(npm.start, APP_PACKAGE);
    assert.equal(npm.update, `sudo npm install ${allowed}@latest`);
    assert.equal(npm.uninstall, `sudo npm uninstall --global ${APP_PACKAGE}`);
  });

  test("is a command for each step from a release, without the last, which starts the app", () => {
    const { release } = readmeCommands(README);
    assert.equal(release.verify, `sha256sum -c ${APP_PACKAGE}-*.tar.gz.sha256`);
    assert.deepEqual(
      release.install.split("\n").map((line) => line.replace(/\s+#.*$/, "")),
      [
        `tar xzf ${APP_PACKAGE}-*.tar.gz`,
        `cd ${APP_PACKAGE}-*/`,
        "npm ci --omit=dev",
      ],
    );
    assert.equal(release.folder, `${APP_PACKAGE}-*/`);
    assert.equal(release.icon, "npm run desktop-icon");
    assert.equal(release.start, "npm start");
  });

  test("is a command for each step from source, without the last, which starts the app", () => {
    const { git } = readmeCommands(README);
    const lines = git.install
      .split("\n")
      .map((line) => line.replace(/\s+#.*$/, ""));
    const repository = packageField("repository");
    assert.ok(
      typeof repository === "object" &&
        repository !== null &&
        "url" in repository,
    );
    assert.deepEqual(lines, [
      `git clone ${String(repository.url).replace(/^git\+/, "")}`,
      `cd ${APP_PACKAGE}`,
      "npm install",
      "npm run build",
    ]);
    assert.equal(git.folder, APP_PACKAGE);
    assert.equal(git.icon, "npm run desktop-icon");
    assert.equal(git.start, "npm start");
    assert.equal(git.update, "git pull\nnpm install");
    assert.equal(
      clonedAddress(git.install),
      `https://github.com/nottoseethesun/${APP_PACKAGE}.git`,
    );
  });

  test("is how each family of Linux gets Node.js, and how to check it", () => {
    const { prerequisites, check } = readmeCommands(README);
    const { debian, redhat } = prerequisites;
    assert.match(debian, /^sudo apt update\n/);
    assert.match(debian, /\nsudo apt install -y nodejs$/);
    assert.match(redhat, /^sudo dnf install -y curl\n/);
    assert.match(redhat, /\nsudo dnf install -y nodejs$/);
    assert.doesNotMatch(debian, /dnf/);
    assert.doesNotMatch(redhat, /apt/);
    assert.equal(check, "node --version\nnpm --version");
  });

  test("is how each family gets git, for an install from source", () => {
    assert.deepEqual(readmeCommands(README).git.itself, {
      debian: "sudo apt install -y git",
      redhat: "sudo dnf install -y git",
    });
  });

  test("is where the logs are, under the names the settings give them", () => {
    const { npm, release, git } = readmeCommands(README);
    const { file, errorFile } = loadLogSettings(shipped);
    const installed = `~/.local/state/${APP_PACKAGE}`;
    assert.deepEqual(npm.logs, {
      regular: `${installed}/${file}`,
      errors: `${installed}/${errorFile}`,
    });
    for (const { logs } of [release, git]) {
      assert.deepEqual(logs, {
        regular: `logs/${file}`,
        errors: `logs/${errorFile}`,
      });
    }
  });
});

describe("a README the install test cannot follow is refused", () => {
  const refused: ReadonlyArray<readonly [string, string, RegExp]> = [
    [
      "for a heading that is gone",
      changed("#### Check\n", "#### Look\n"),
      /has 0 blocks of commands under "#### Check" that begin with "node "/,
    ],
    [
      "for a family's steps that are gone",
      changed("#### Linux: Fedora and Red Hat\n", "#### Linux: Others\n"),
      /has 0 blocks of commands under "#### Linux: Fedora and Red Hat" that begin with "sudo dnf "/,
    ],
    [
      "for a family that is not told how to get git",
      changed("on Fedora and Red Hat, and", "elsewhere, and"),
      /does not say under "## Install", "### From Source \(e\.g\. `git clone \.\.\.`\)" how a system under "#### Linux: Fedora and Red Hat" gets git/,
    ],
    [
      "for a command that is gone",
      changed("sudo npm uninstall", "npm uninstall"),
      /has 0 blocks of commands under "## Uninstall", "### From npm \(Recommended\)" that begin with "sudo npm uninstall "/,
    ],
    [
      "for an update that stands under another heading than the install",
      changed(
        "### From Source (e.g. `git clone ...`)\n\nFrom source (e.g.,",
        "### With Git\n\nFrom source (e.g.,",
      ),
      /has 0 blocks of commands under "## Update", "### From Source \(e\.g\. `git clone \.\.\.`\)" that begin with "git pull"/,
    ],
    [
      "for a command that stands there twice",
      changed(
        "### Commandline\n",
        "```bash\nnpm start -- --open\n```\n\n### Commandline\n",
      ),
      /has 2 blocks of commands under "## Run" that begin with "npm start"/,
    ],
    [
      "for steps from source that do not end with the start",
      changed("npm start        # serves the app\n", ""),
      /steps under "## Install", "### From Source \(e\.g\. `git clone \.\.\.`\)" must end with "npm start"/,
    ],
    [
      "for steps from source that go into no folder",
      changed(`cd ${APP_PACKAGE}\n`, ""),
      /steps under "## Install", "### From Source \(e\.g\. `git clone \.\.\.`\)" go into no folder/,
    ],
    [
      "for steps from a release that go into no folder",
      changed(`cd ${APP_PACKAGE}-*/\n`, ""),
      /steps under "## Install", "### From a GitHub Release" go into no folder/,
    ],
    [
      "for a download that is not verified",
      changed("sha256sum -c ", "ls "),
      /has 0 blocks of commands under "#### Verify the Download" that begin with "sha256sum "/,
    ],
    [
      "for logs of Linux that are not told",
      changed("| Linux   | `~/.local/state", "| Unix    | `~/.local/state"),
      /has no row for Linux under "### Where the Logs Are" that names both logs/,
    ],
    [
      "for logs in a folder of the app's own that are not told",
      changed("`logs/error.log`", "another"),
      /must name two logs in logs\/ under "### Where the Logs Are"/,
    ],
  ];
  for (const [name, text, says] of refused) {
    test(name, () => {
      assert.throws(() => readmeCommands(text), says);
    });
  }

  test("for steps from source that clone nothing", () => {
    assert.throws(
      () => clonedAddress("npm install"),
      /steps from source clone no address/,
    );
  });

  test("but not for a number sign in a block, which is a comment and no heading", () => {
    const text = changed(
      "```bash\nnode --version\n",
      "```bash\nnode --version\n# npm comes with it\n",
    );
    assert.equal(
      readmeCommands(text).check,
      "node --version\n# npm comes with it\nnpm --version",
    );
  });
});
