/**
 * Tests of what a person types to update the app
 * (`lib/updates/update-commands.ts`): the app's own dialog, the README,
 * the User Manual and the installation notes tell each person the same,
 * for each way to install the app, with `sudo` and without, and on
 * Windows by the `.cmd` files of npm's commands.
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
  startCommand,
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
 * Reads the commands in one part of the User Manual.
 *
 * @param id - The id of the part's heading.
 * @returns Each piece of code under it, in order.
 */
function commandsInManual(id: "install" | "update" | "start"): Array<string> {
  const manual = readMarkup(repositoryText("app/staking/ui/user-manual.html"));
  const [heading] = withId(manual, id);
  assert.ok(heading, `the manual has no part with the id "${id}"`);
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
    for (const system of ["linux", "darwin"] as const) {
      const [plain] = updateCommands("npm", false, system);
      assert.ok(plain);
      assert.match(plain, /^npm install --global /);
      assert.deepEqual(updateCommands("npm", true, system), [`sudo ${plain}`]);
    }
  });

  test("installed from npm on Windows, are the same one, by npm's .cmd file", () => {
    const [plain] = updateCommands("npm", false, "linux");
    assert.deepEqual(updateCommands("npm", false, "win32"), [
      plain?.replace(/^npm /, "npm.cmd "),
    ]);
  });

  test("installed from npm, names each package that npm would warn of, but for the one on macOS that the README tells of", () => {
    const [plain] = updateCommands("npm", false, "linux");
    assert.ok(plain?.includes(` --allow-scripts=${SCRIPTS_ALLOWED.join()} `));
    assert.deepEqual([...SCRIPTS_ALLOWED].sort(), withInstallScript(false));
    assert.deepEqual(withInstallScript(true), ["fsevents"]);
    for (const file of ["README.md", "docs/infra.md"]) {
      assert.match(repositoryText(file), /`fsevents`/, file);
    }
  });

  test("from source, need no names: package.json says no to each such package but the app, so npm warns of none", () => {
    const others = [...withInstallScript(false), ...withInstallScript(true)]
      .filter((name) => name !== APP_PACKAGE)
      .map((name) => [name, false]);
    assert.deepEqual(packageField("allowScripts"), Object.fromEntries(others));
  });

  test("from source, are the same two either way, also on Windows, where such a copy runs in WSL", () => {
    for (const sudo of [true, false]) {
      for (const system of ["linux", "darwin", "win32"] as const) {
        assert.deepEqual(updateCommands("git", sudo, system), [
          "git pull",
          "npm install",
        ]);
      }
    }
  });

  test("from a release's download, are none: the new one is downloaded by hand", () => {
    for (const sudo of [true, false]) {
      assert.deepEqual(updateCommands("release", sudo, "linux"), []);
    }
  });

  test("are the README's, which the install test types on Linux", () => {
    const readme = repositoryText("README.md");
    const { npm, git } = readmeCommands(readme);
    assert.equal(npm.update, updateCommands("npm", true, "linux").join("\n"));
    assert.equal(git.update, updateCommands("git", true, "linux").join("\n"));
    for (const system of ["darwin", "win32"] as const) {
      const [plain = ""] = updateCommands("npm", false, system);
      assert.ok(
        readme.split("\n").includes(plain),
        `the README has a line: ${plain}`,
      );
    }
  });

  test("are the User Manual's", () => {
    const told = commandsInManual("update");
    for (const command of [
      ...updateCommands("npm", false, "linux"),
      ...updateCommands("npm", false, "win32"),
      ...updateCommands("git", false, "linux"),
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
      ...updateCommands("npm", false, "linux"),
      ...updateCommands("git", false, "linux"),
    ]) {
      assert.ok(row.includes(`\`${command}\``), `the notes have: ${command}`);
    }
  });

  test("differ from those of an install only in the word that asks for the latest version", () => {
    const readme = repositoryText("README.md").split("\n");
    const told = commandsInManual("install");
    for (const system of ["linux", "win32"] as const) {
      const [update = ""] = updateCommands("npm", false, system);
      const install = update.replace(/@latest$/, "");
      assert.notEqual(install, update);
      assert.ok(readme.includes(install), `the README has a line: ${install}`);
      assert.ok(told.includes(install), `the manual has: ${install}`);
    }
  });
});

describe("the command that starts an app that npm installed", () => {
  test("is the app's name, and on Windows its .cmd file, as the README and the User Manual have it", () => {
    const plain = startCommand("linux");
    const windows = startCommand("win32");
    assert.equal(plain, APP_PACKAGE);
    assert.equal(startCommand("darwin"), plain);
    assert.equal(windows, `${APP_PACKAGE}.cmd`);
    const readme = repositoryText("README.md");
    assert.equal(readmeCommands(readme).npm.start, plain);
    assert.ok(readme.split("\n").includes(windows), "the README names both");
    const told = commandsInManual("start");
    for (const command of [plain, windows]) {
      assert.ok(told.includes(command), `the manual has: ${command}`);
    }
  });
});
