/**
 * Tests of what npm runs before it publishes the app
 * (`scripts/pin-dependencies/`): the app's package names the exact
 * version of every package that `package-lock.json` has for a person's
 * install, and the repository's own `package.json` names ranges.
 *
 * No test writes `package.json`. The real files are read, and what would
 * be written is looked at.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { valid } from "semver";
import { UserError } from "../lib/user-error.ts";
import { buildCommand } from "../scripts/pin-dependencies/cli.ts";
import {
  lockedPackages,
  notAsLocked,
  pinnedManifest,
  type LockFile,
} from "../scripts/pin-dependencies/pinned-manifest.ts";
import { onOneLine, runCommand } from "./helpers/scripts-command.ts";
import { npmScripts, repositoryJson } from "./helpers/scripts-repository.ts";

/** A lock file with one of each kind of package. */
const LOCK: LockFile = {
  packages: {
    "": { version: "0.1.0" },
    "node_modules/@a/plain": { version: "1.0.0" },
    "node_modules/words": { version: "15.0.0" },
    "node_modules/prices": { version: "2.6.2" },
    "node_modules/prices/node_modules/words": { version: "12.1.0" },
    "node_modules/for-mac": { version: "3.0.0", optional: true },
    "node_modules/linter": { version: "9.0.0", dev: true },
    "node_modules/either": { version: "8.0.0", devOptional: true },
  },
};

/**
 * Reads the packages that a field of a `package.json` names.
 *
 * @param manifest - What the file says.
 * @param field - The field.
 * @returns Each name with its version; empty when there is no such field.
 */
function named(
  manifest: Readonly<Record<string, unknown>>,
  field: string,
): Readonly<Record<string, string>> {
  return (manifest[field] ?? {}) as Readonly<Record<string, string>>;
}

describe("the package.json that is published", () => {
  test("names each package of a person's install exactly, one for some systems alone as optional", () => {
    const pinned = pinnedManifest(
      { name: "app", dependencies: { words: "^15.0.0" }, license: "x" },
      lockedPackages(LOCK),
    );
    assert.deepEqual(pinned, {
      name: "app",
      license: "x",
      dependencies: {
        "@a/plain": "1.0.0",
        words: "15.0.0",
        prices: "2.6.2",
      },
      optionalDependencies: { "for-mac": "3.0.0" },
      bundleDependencies: ["prices"],
    });
  });

  test("names every package of the real lock file, but for the ones that are shipped inside another", () => {
    const packages = lockedPackages(
      repositoryJson("package-lock.json") as unknown as LockFile,
    );
    assert.ok(packages.length > 100);
    const pinned = pinnedManifest(repositoryJson("package.json"), packages);
    const all = {
      ...named(pinned, "dependencies"),
      ...named(pinned, "optionalDependencies"),
    };
    const shipped = pinned.bundleDependencies as ReadonlyArray<string>;
    for (const { name, version, inside } of packages) {
      assert.equal(valid(version), version, `${name} has an exact version`);
      if (inside === null) {
        assert.equal(all[name], version, name);
      } else {
        assert.ok(shipped.includes(inside), `${name} is inside ${inside}`);
      }
    }
    /*- What the app itself asks for is there too, none left out. */
    for (const name of Object.keys(
      named(repositoryJson("package.json"), "dependencies"),
    )) {
      assert.ok(Object.hasOwn(all, name), name);
    }
  });

  test("is refused for a package without a version, as a linked folder has none", () => {
    assert.throws(
      () => lockedPackages({ packages: { "node_modules/linked": {} } }),
      (error: unknown) =>
        error instanceof UserError &&
        error.message ===
          "package-lock.json has no version of node_modules/linked",
    );
  });
});

describe("what is installed", () => {
  const packages = lockedPackages(LOCK);
  const installed = new Map(
    packages.map(({ folder, version }) => [folder, version]),
  );

  test("must be what the lock file has, since a part of it is shipped", () => {
    assert.deepEqual(
      notAsLocked(packages, (folder) => installed.get(folder) ?? null),
      [],
    );
    assert.deepEqual(
      notAsLocked(packages, (folder) =>
        folder.endsWith("prices/node_modules/words") ? "12.0.0" : "1.0.0",
      ),
      [
        "node_modules/words: 1.0.0, and not 15.0.0",
        "node_modules/prices: 1.0.0, and not 2.6.2",
        "node_modules/prices/node_modules/words: 12.0.0, and not 12.1.0",
        "node_modules/for-mac: 1.0.0, and not 3.0.0",
      ],
    );
  });

  test("may lack a package for another system, and no other", () => {
    assert.deepEqual(
      notAsLocked(packages, () => null),
      [
        "node_modules/@a/plain: not installed, and not 1.0.0",
        "node_modules/words: not installed, and not 15.0.0",
        "node_modules/prices: not installed, and not 2.6.2",
        "node_modules/prices/node_modules/words: not installed, and not 12.1.0",
      ],
    );
  });
});

describe("the repository's own package.json", () => {
  const manifest = repositoryJson("package.json");

  test("names ranges, and pins nothing", () => {
    for (const field of ["dependencies", "devDependencies"]) {
      const exact = Object.entries(named(manifest, field)).filter(
        ([, range]) => !/^[\^~>]/.test(range),
      );
      assert.deepEqual(exact, [], field);
    }
    for (const field of [
      "optionalDependencies",
      "bundleDependencies",
      "overrides",
    ]) {
      assert.ok(!Object.hasOwn(manifest, field), field);
    }
  });

  test("has npm write the exact versions before it packs the app to publish it", () => {
    const { prepublishOnly, postpack, postpublish } = npmScripts();
    assert.equal(
      prepublishOnly,
      "node --import tsx scripts/pin-dependencies/index.ts",
    );
    /*- npm reads the file once more after it has packed the app. */
    assert.deepEqual([postpack, postpublish], [undefined, undefined]);
  });
});

describe("the command that writes the exact versions", () => {
  test("takes no argument, and says how to bring the ranges back", async () => {
    const command = buildCommand().action(() => undefined);
    const help = onOneLine((await runCommand(command, ["--help"])).stdout);
    for (const phrase of [
      "never commit it",
      "git checkout package.json",
      "npm runs this by itself before npm publish and npm stage publish",
    ]) {
      assert.ok(help.includes(phrase), phrase);
    }
    const refused = await runCommand(
      buildCommand().action(() => undefined),
      ["now"],
    );
    assert.equal(refused.exitCode, 1);
  });
});
