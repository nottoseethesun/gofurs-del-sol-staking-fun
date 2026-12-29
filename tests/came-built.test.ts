/**
 * Tests of which copies of the app came with their client built
 * (`scripts/build-page/came-built.ts`). An install keeps such a client,
 * and builds any other. No test reads the disk: each says itself which
 * files a copy holds.
 *
 * @module
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { APP_PACKAGE } from "../lib/app-name.ts";
import { cameBuilt } from "../scripts/build-page/came-built.ts";

describe("a copy of the app that came with its client built", () => {
  /** Where npm puts the app. */
  const installed = join("/usr", "lib", "node_modules", APP_PACKAGE);

  /** Where a person unpacks a release, or clones the repository. */
  const folder = join("/home", "me", APP_PACKAGE);

  /** The pages of a built client, which the build writes last. */
  const client = [
    "app/staking/dist/index.html",
    "app/staking/dist/user-manual.html",
    "app/staking/dist/disclosure.html",
  ];

  /**
   * Tells it of a copy that holds the files named, and no other.
   *
   * @param app - The copy's folder.
   * @param files - The files, from that folder.
   * @returns Whether it came built.
   */
  const came = (app: string, files: ReadonlyArray<string>): boolean => {
    const held = new Set(files.map((file) => join(app, file)));
    return cameBuilt(app, (path) => held.has(path));
  };

  test("is npm's package, and the download of a release", () => {
    assert.equal(came(installed, client), true);
    assert.equal(came(folder, client), true);
  });

  test("is no clone, also after a build: git may have changed its code since", () => {
    assert.equal(came(folder, [".git"]), false);
    assert.equal(came(folder, [".git", ...client]), false);
  });

  test("is no copy that lacks a built page, as GitHub's own archives of the source do", () => {
    for (const app of [installed, folder]) {
      assert.equal(came(app, []), false);
      for (const missing of client) {
        const rest = client.filter((file) => file !== missing);
        assert.equal(came(app, rest), false, `${app} without ${missing}`);
      }
    }
  });
});
