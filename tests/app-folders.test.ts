/**
 * Tests of the folders the app writes in while it runs
 * (`lib/storage/app-folders.ts`): the logs' folder, which is a
 * checkout's own or the one the system gives the account for an
 * installed app; the folder that both share; and the one folder a person
 * can give a copy. Nothing is read from the disk or written to it.
 *
 * The system's folders are worked out here by the rules of each system,
 * and compared with those the module names. Only the system that the
 * test runs on is tried.
 *
 * @module
 */
import assert from "node:assert/strict";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { describe, test } from "node:test";
import {
  appFolders,
  isInstalled,
  type AppFolders,
} from "../lib/storage/app-folders.ts";

/** The app's name in its folders' paths. */
const NAME = "gofurs-del-sol-staking-fun";

/** Where npm puts the app in a global install. */
const INSTALLED = join("/", "usr", "local", "lib", "node_modules", NAME);

/** A checkout of the project, whose own packages lie below it. */
const CHECKOUT = join("/", "home", "me", "code", NAME);

/**
 * The folders this computer's system gives the account for the app.
 *
 * @returns The folders.
 */
function systemFolders(): AppFolders {
  const { env, platform } = process;
  const home = homedir();
  if (platform === "darwin") {
    const library = join(home, "Library");
    return {
      logs: join(library, "Logs", NAME),
      shared: join(library, "Application Support", NAME),
    };
  }
  if (platform === "win32") {
    const local = env.LOCALAPPDATA ?? join(home, "AppData", "Local");
    return {
      logs: join(local, NAME, "Log"),
      shared: join(local, NAME, "Data"),
    };
  }
  const data = env.XDG_DATA_HOME ?? join(home, ".local", "share");
  const state = env.XDG_STATE_HOME ?? join(home, ".local", "state");
  return { logs: join(state, NAME), shared: join(data, NAME) };
}

describe("whether the app is installed", () => {
  test("is told by the packages' folder it lies in", () => {
    assert.equal(isInstalled(INSTALLED), true);
    assert.equal(isInstalled(join("project", "node_modules", NAME)), true);
  });

  test("is not told by a name that only looks like that folder's", () => {
    assert.equal(isInstalled(CHECKOUT), false);
    assert.equal(isInstalled(join("/", "my_node_modules", NAME)), false);
  });
});

describe("the app's folders", () => {
  test("have the logs of a checkout in the checkout, where git ignores them", () => {
    assert.equal(appFolders(CHECKOUT).logs, join(CHECKOUT, "logs"));
  });

  test("have one that an installed app and a checkout share, so that each finds the other running", () => {
    assert.equal(appFolders(CHECKOUT).shared, appFolders(INSTALLED).shared);
    assert.equal(appFolders(CHECKOUT).shared, systemFolders().shared);
  });

  test("are the account's own for an installed app, outside of the app", () => {
    const folders = appFolders(INSTALLED);
    assert.deepEqual(folders, systemFolders());
    for (const folder of [folders.shared, folders.logs]) {
      assert.equal(folder.startsWith(INSTALLED), false, folder);
    }
    assert.notEqual(folders.shared, folders.logs);
  });

  test("are all in the folder a person gives a copy, so that it writes nothing in another's", () => {
    const own = join("/", "srv", "trial");
    for (const app of [CHECKOUT, INSTALLED]) {
      assert.deepEqual(appFolders(app, own), {
        logs: join(own, "logs"),
        shared: own,
      });
    }
    assert.equal(appFolders(CHECKOUT, "trial").shared, resolve("trial"));
  });
});
