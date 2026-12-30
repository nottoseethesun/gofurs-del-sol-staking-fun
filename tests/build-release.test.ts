/**
 * Tests of what `npm run build:release` makes
 * (`scripts/build-release/`): the names of a release's two files, what
 * goes into the tarball, and the line of the file with its hash. The
 * install test unpacks and installs a real one.
 *
 * @module
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, test } from "node:test";
import { APP_PACKAGE } from "../lib/app-name.ts";
import { buildCommand } from "../scripts/build-release/cli.ts";
import {
  hashLine,
  releaseContents,
  releaseNames,
} from "../scripts/build-release/release-files.ts";
import { DIST_FOLDER, builtPaths } from "./helpers/page-client.ts";
import { onOneLine, runCommand } from "./helpers/scripts-command.ts";
import {
  npmScripts,
  packageField,
  repositoryList,
} from "./helpers/scripts-repository.ts";

describe("the two files of a GitHub release", () => {
  test("carry the app's name and version, and the second the first one's name", () => {
    assert.deepEqual(releaseNames({ name: APP_PACKAGE, version: "1.2.3" }), {
      folder: `${APP_PACKAGE}-1.2.3`,
      tarball: `${APP_PACKAGE}-1.2.3.tar.gz`,
      hash: `${APP_PACKAGE}-1.2.3.tar.gz.sha256`,
    });
  });

  test("are a tarball of the whole repository with what the build made, and no logo", () => {
    const repository = repositoryList();
    const { shipped, logos } = builtPaths();
    const contents = releaseContents(
      repository,
      [...shipped, ...logos, `${DIST_FOLDER}/notes.txt`],
      packageField("files") as ReadonlyArray<string>,
    );
    const built = contents.filter((file) => !repository.includes(file));
    assert.deepEqual(built, shipped);
    for (const file of [...repository, ...built]) {
      assert.ok(contents.includes(file), file);
    }
    assert.equal(new Set(contents).size, contents.length);
    /*- npm ci installs by the first, and builds by the others. */
    for (const file of [
      "package-lock.json",
      "package.json",
      "scripts/build-page/index.ts",
      "scripts/desktop-icon/index.ts",
      "app/staking/server/index.ts",
    ]) {
      assert.ok(contents.includes(file), file);
    }
  });

  test("and the hash as sha256sum reads it, with the tarball's bare name", () => {
    const bytes = new TextEncoder().encode("the tarball");
    const hash = createHash("sha256").update(bytes).digest("hex");
    assert.equal(hashLine(bytes, "app.tar.gz"), `${hash}  app.tar.gz\n`);
  });
});

describe("npm run build:release", () => {
  test("builds the app as npm's package has it, without the tokens' logos", () => {
    const scripts = npmScripts();
    assert.match(scripts["build:release"] ?? "", /^npm run prepack && node /);
    assert.match(scripts.prepack ?? "", / --no-logo --launcher$/);
  });

  test("takes the folder to write to, and needs it", async () => {
    const folders: Array<string> = [];
    const command = (): ReturnType<typeof buildCommand> =>
      buildCommand().action((folder: string) => {
        folders.push(folder);
      });
    await runCommand(command(), ["a-folder"]);
    assert.deepEqual(folders, ["a-folder"]);
    const refused = await runCommand(command(), []);
    assert.equal(refused.exitCode, 1);
    assert.match(refused.stderr, /missing required argument 'folder'/);
    assert.deepEqual(folders, ["a-folder"]);
  });

  test("says in its help what the two are, and that it publishes nothing", async () => {
    const command = buildCommand().action(() => undefined);
    const help = onOneLine((await runCommand(command, ["--help"])).stdout);
    for (const phrase of [
      "every file of the repository and what the build made",
      "the tarball's SHA-256 hash",
      "It needs GNU tar",
      "It publishes nothing",
    ]) {
      assert.ok(help.includes(phrase), phrase);
    }
  });
});
