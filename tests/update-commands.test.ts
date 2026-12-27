/**
 * Tests of what a person types to update the app
 * (`lib/updates/update-commands.ts`): the app's own dialog, the README,
 * the User Manual and the installation notes tell each person the same,
 * for each way to install the app, with `sudo` and without.
 *
 * @module
 */
import assert from "node:assert/strict";
import { accessSync, constants } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { APP_PACKAGE } from "../lib/app-name.ts";
import {
  SCRIPTS_ALLOWED,
  installWayOf,
  needsSudo,
  updateCommands,
} from "../lib/updates/update-commands.ts";
import { readmeCommands } from "../scripts/test-install/readme.ts";
import {
  partUnder,
  readMarkup,
  textOf,
  withId,
} from "./helpers/page-markup.ts";
import {
  packageField,
  repositoryJson,
  repositoryText,
} from "./helpers/scripts-repository.ts";

/** What `package-lock.json` says of the packages, as far as is read here. */
interface Lock {
  /** Each package, by its folder; the app itself by `""`. */
  readonly packages: Readonly<
    Record<
      string,
      {
        /** Whether only the project's development needs it. */
        readonly dev?: boolean;
        readonly hasInstallScript?: boolean;
        /** The systems it is for; not there when it is for each. */
        readonly os?: ReadonlyArray<string>;
      }
    >
  >;
}

/**
 * Lists the packages of a person's install that have an install script,
 * which npm warns of when it may not run it.
 *
 * @param macAlone - Whether those are asked for that are for macOS
 *   alone, or the others.
 * @returns Each name, sorted.
 */
function withInstallScript(macAlone: boolean): Array<string> {
  const { packages } = repositoryJson("package-lock.json") as unknown as Lock;
  return Object.entries(packages)
    .filter(
      ([, { dev, hasInstallScript, os }]) =>
        hasInstallScript === true &&
        dev !== true &&
        (os?.join() === "darwin") === macAlone,
    )
    .map(([folder]) =>
      folder === "" ? APP_PACKAGE : folder.replace(/^.*node_modules\//, ""),
    )
    .sort();
}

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

describe("whether npm needs sudo to replace the app", () => {
  const packages = join("/usr", "lib", "node_modules");
  const app = join(packages, "app");
  const refuse = (): void => {
    throw new Error("EACCES: permission denied");
  };

  test("is told by whether the app may write into npm's folder", () => {
    const asked: Array<[string, number]> = [];
    const allow = (path: string, mode: number): void => {
      asked.push([path, mode]);
    };
    for (const system of ["linux", "darwin"] as const) {
      assert.equal(needsSudo(app, system, allow), false, system);
      assert.equal(needsSudo(app, system, refuse), true, system);
    }
    assert.deepEqual(asked, [
      [packages, constants.W_OK],
      [packages, constants.W_OK],
    ]);
  });

  test("is told the same of a folder that ends with a slash, as the server names its own", () => {
    const own = fileURLToPath(new URL("../", import.meta.url));
    assert.equal(needsSudo(own, "linux", accessSync), false);
  });

  test("is no on Windows, which has no sudo", () => {
    assert.equal(needsSudo(app, "win32", refuse), false);
  });
});

describe("the commands that update the app", () => {
  test("installed from npm, are one: the install again, with sudo where npm needs it", () => {
    const [plain] = updateCommands("npm", false);
    assert.ok(plain);
    assert.match(plain, /^npm install --global /);
    assert.deepEqual(updateCommands("npm", true), [`sudo ${plain}`]);
  });

  test("installed from npm, names each package that npm would warn of, but for the one on macOS that the README tells of", () => {
    const [plain] = updateCommands("npm", false);
    assert.ok(plain?.includes(` --allow-scripts=${SCRIPTS_ALLOWED.join()} `));
    assert.deepEqual([...SCRIPTS_ALLOWED].sort(), withInstallScript(false));
    assert.deepEqual(withInstallScript(true), ["fsevents"]);
    for (const file of ["README.md", "docs/installation-notes.md"]) {
      assert.match(repositoryText(file), /`fsevents`/, file);
    }
  });

  test("from source, need no names: package.json says no to each such package but the app, so npm warns of none", () => {
    const others = [...withInstallScript(false), ...withInstallScript(true)]
      .filter((name) => name !== APP_PACKAGE)
      .map((name) => [name, false]);
    assert.deepEqual(packageField("allowScripts"), Object.fromEntries(others));
  });

  test("from source, are the same two either way", () => {
    for (const sudo of [true, false]) {
      assert.deepEqual(updateCommands("git", sudo), [
        "git pull",
        "npm install",
      ]);
    }
  });

  test("from a release's download, are none: the new one is downloaded by hand", () => {
    for (const sudo of [true, false]) {
      assert.deepEqual(updateCommands("release", sudo), []);
    }
  });

  test("are the README's, which the install test types on Linux", () => {
    const readme = repositoryText("README.md");
    const { npm, git } = readmeCommands(readme);
    assert.equal(npm.update, updateCommands("npm", true).join("\n"));
    assert.equal(git.update, updateCommands("git", true).join("\n"));
    assert.ok(
      readme.split("\n").includes(updateCommands("npm", false).join("\n")),
      "the README has the command without sudo on a line",
    );
  });

  test("are the User Manual's", () => {
    const told = commandsInManual();
    for (const command of [
      ...updateCommands("npm", false),
      ...updateCommands("git", false),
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
      ...updateCommands("npm", false),
      ...updateCommands("git", false),
    ]) {
      assert.ok(row.includes(`\`${command}\``), `the notes have: ${command}`);
    }
  });
});
