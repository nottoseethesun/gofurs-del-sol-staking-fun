/**
 * Tests of what a person types to update the app
 * (`lib/updates/update-commands.ts`): the app's own dialog, the README,
 * the User Manual and the installation notes tell each person the same,
 * for each way to install the app and for each system.
 *
 * @module
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, test } from "node:test";
import {
  installWayOf,
  updateCommands,
} from "../lib/updates/update-commands.ts";
import { readmeCommands } from "../scripts/test-install/readme.ts";
import {
  partUnder,
  readMarkup,
  textOf,
  withId,
} from "./helpers/page-markup.ts";
import { repositoryText } from "./helpers/scripts-repository.ts";

/** The systems the app runs on whose users own npm's folder. */
const OWN_FOLDER = ["darwin", "win32"] as const;

/**
 * Reads the commands of an update in the User Manual.
 *
 * @returns Each piece of code under its heading "Update", in order.
 */
function commandsInManual(): Array<string> {
  const manual = readMarkup(repositoryText("app/staking/ui/user-manual.html"));
  const [heading] = withId(manual, "update");
  assert.ok(heading, 'the manual has no part with the id "update"');
  return partUnder(manual, heading)
    .filter(({ name }) => name === "code")
    .map(textOf);
}

describe("how a copy of the app was installed", () => {
  test("is told by its folder: npm's, a clone with git's own folder in it, or the download of a release", () => {
    const clone = join("/home", "someone", "app");
    const seen: Array<string> = [];
    const exists = (path: string): boolean => {
      seen.push(path);
      return path === join(clone, ".git");
    };
    const inNpm = join("/usr", "lib", "node_modules", "app");
    assert.equal(installWayOf(inNpm, exists), "npm");
    assert.deepEqual(seen, [], "a copy of npm's is asked for no such folder");
    assert.equal(installWayOf(clone, exists), "git");
    assert.equal(installWayOf(join("/home", "other"), exists), "release");
  });
});

describe("the commands that update the app", () => {
  test("installed from npm, are one: the install again, with sudo on Linux alone", () => {
    const [plain] = updateCommands("npm", "darwin");
    assert.ok(plain);
    assert.match(plain, /^npm install --global /);
    for (const system of OWN_FOLDER) {
      assert.deepEqual(updateCommands("npm", system), [plain]);
    }
    assert.deepEqual(updateCommands("npm", "linux"), [`sudo ${plain}`]);
  });

  test("from source, are the same two on every system", () => {
    for (const system of ["linux", ...OWN_FOLDER] as const) {
      assert.deepEqual(updateCommands("git", system), [
        "git pull",
        "npm install",
      ]);
    }
  });

  test("from a release's download, are none: the new one is downloaded by hand", () => {
    for (const system of ["linux", ...OWN_FOLDER] as const) {
      assert.deepEqual(updateCommands("release", system), []);
    }
  });

  test("are the README's, which the install test types on Linux", () => {
    const readme = repositoryText("README.md");
    const { npm, git } = readmeCommands(readme);
    assert.equal(npm.update, updateCommands("npm", "linux").join("\n"));
    assert.equal(git.update, updateCommands("git", "linux").join("\n"));
    assert.ok(
      readme.split("\n").includes(updateCommands("npm", "darwin").join("\n")),
      "the README has the command for macOS and Windows on a line",
    );
  });

  test("are the User Manual's", () => {
    const told = commandsInManual();
    for (const command of [
      ...updateCommands("npm", "darwin"),
      ...updateCommands("git", "darwin"),
    ]) {
      assert.ok(told.includes(command), `the manual has: ${command}`);
    }
  });

  test("are those of the installation notes", () => {
    const row = repositoryText("docs/installation-notes.md")
      .split("\n")
      .find((line) => line.startsWith("| Update "));
    assert.ok(row, "the notes have no row on an update");
    for (const command of [
      ...updateCommands("npm", "darwin"),
      ...updateCommands("git", "darwin"),
    ]) {
      assert.ok(row.includes(`\`${command}\``), `the notes have: ${command}`);
    }
  });
});
