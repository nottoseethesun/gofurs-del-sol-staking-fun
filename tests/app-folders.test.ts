/**
 * Tests of the folders the app writes in while it runs
 * (`lib/storage/app-folders.ts`): folders of its own for a checkout,
 * those the system gives the account for an installed app, one that both
 * share, and the one folder a person can give a copy. Nothing is read
 * from the disk or written to it.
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
    const data = join(home, "Library", "Application Support", NAME);
    return { data, logs: join(home, "Library", "Logs", NAME), shared: data };
  }
  if (platform === "win32") {
    const local = env.LOCALAPPDATA ?? join(home, "AppData", "Local");
    const data = join(local, NAME, "Data");
    return { data, logs: join(local, NAME, "Log"), shared: data };
  }
  const data = join(env.XDG_DATA_HOME ?? join(home, ".local", "share"), NAME);
  const state = env.XDG_STATE_HOME ?? join(home, ".local", "state");
  return { data, logs: join(state, NAME), shared: data };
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
  test("are the checkout's own, which git ignores", () => {
    const { data, logs } = appFolders(CHECKOUT);
    assert.equal(data, join(CHECKOUT, "app-data"));
    assert.equal(logs, join(CHECKOUT, "logs"));
  });

  test("have one that an installed app and a checkout share, so that each finds the other running", () => {
    assert.equal(appFolders(CHECKOUT).shared, appFolders(INSTALLED).shared);
    assert.equal(appFolders(CHECKOUT).shared, systemFolders().shared);
  });

  test("are the account's own for an installed app, outside of the app", () => {
    const folders = appFolders(INSTALLED);
    assert.deepEqual(folders, systemFolders());
    for (const folder of [folders.data, folders.logs]) {
      assert.equal(folder.startsWith(INSTALLED), false, folder);
    }
    assert.notEqual(folders.data, folders.logs);
  });

  test("are all in the folder a person gives a copy, so that it writes nothing in another's", () => {
    const own = join("/", "srv", "trial");
    for (const app of [CHECKOUT, INSTALLED]) {
      assert.deepEqual(appFolders(app, own), {
        data: own,
        logs: join(own, "logs"),
        shared: own,
      });
    }
    assert.equal(appFolders(CHECKOUT, "trial").data, resolve("trial"));
  });
});
