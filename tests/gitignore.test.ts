/**
 * Tests of `.gitignore`. Every file that can hold a secret, this
 * machine's settings, or what a build or a run writes stays out of git.
 * Every file the project ships stays in.
 *
 * The tests ask git, with `git check-ignore`. So they check what the
 * rules do, whatever order or form they take. `--no-index` applies the
 * rules to tracked paths too, and none of the paths needs to exist.
 * Nothing is written, and git changes nothing.
 *
 * So a change that deletes an ignore line fails here, before it can
 * merge.
 *
 * @module
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { posix } from "node:path";
import {
  folderNames,
  packageField,
  repositoryList,
  repositoryRoot,
} from "./helpers/scripts-repository.ts";

/** Where the build saves the tokens' logos, which are never redistributed. */
const LOGOS = [
  "app/staking/dist/token-logo.png",
  "app/staking/dist/staking-token-logo.png",
];

/** Paths that stay out of git, by what they are. */
const KEPT_OUT: Readonly<Record<string, ReadonlyArray<string>>> = {
  "environment files": [
    ".env",
    ".env.local",
    ".env.production",
    "app/staking/.env",
    "settings.local",
  ],
  "this machine's overrides of the settings": [
    "config/overrides/rpc.json",
    "config/overrides/server.json",
    "config/overrides/notes.txt",
    "config/overrides/deeper/rpc.json",
  ],
  "anything else put under config/": [
    "config/rpc.json",
    "config/stray.json",
    "config/local/rpc.json",
  ],
  logs: [
    "logs/spec-report.txt",
    "logs/server.log",
    "npm-debug.log",
    "npm-debug.log.1",
    "anything.log",
    "app/staking/server/out.log",
  ],
  "key and wallet files, wherever they land": [
    "id.pem",
    "deploy.key",
    "wallet.seed",
    "keypair.json",
    "keypair-pool.json",
    "keyfile.json",
    "backup.keyfile.json",
    "wallet.json",
    "wallet-backup.json",
    "tests/fixtures/keypair.json",
    "lib/chain/wallet-test.json",
    "config/defaults/id.pem",
  ],
  "working notes": ["tmp/notes.md", "scratchpad/pasted.txt"],
  "Claude Code's settings for this machine": [".claude/settings.local.json"],
  "what the build writes": [
    "app/staking/dist/index.html",
    "app/staking/dist/main.js",
    "app/staking/dist/launcher.js",
    ...LOGOS,
  ],
  "the GitHub Pages site, as built": [
    "_site/index.html",
    "_site/assets/banner-image.jpg",
  ],
  "what npm and the tools write": [
    "node_modules/commander/package.json",
    "coverage/lcov.info",
    "build/out.js",
    "tsconfig.tsbuildinfo",
    ".eslintcache",
    ".stylelintcache",
    "gofurs-del-sol-staking-fun-1.0.0.tgz",
    "report.20261225.120000.4321.0.001.json",
  ],
  "an editor's and a system's own files": [
    ".DS_Store",
    "docs/.DS_Store",
    ".idea/workspace.xml",
    ".vscode/settings.json",
    "lib/.rpc-decider.ts.swp",
    "lib/.rpc-decider.ts.swo",
    "#notes.md#",
    ".#notes.md",
  ],
};

/** Files of the project, which are never ignored. */
const KEPT_IN: ReadonlyArray<string> = [
  ".gitignore",
  ".githooks/pre-push",
  ".github/workflows/ci.yml",
  "CLAUDE.md",
  "LICENSE",
  "README.md",
  "package.json",
  "package-lock.json",
  "tsconfig.json",
  "knip.json",
  "eslint.config.ts",
  "config/README.md",
  "config/defaults/rpc.json",
  "config/defaults/token-logo.json",
  "config/overrides/README.md",
  "app/staking/server/index.ts",
  "app/staking/ui/index.html",
  "app/staking/ui/favicon.svg",
  "lib/storage/build-file.ts",
  "lib/chain/build.ts",
  "scripts/build-page/index.ts",
  "scripts/build-pages-site/index.ts",
  "scripts/solana-key-scan/keypair.ts",
  "scripts/solana-key-scan/seed.ts",
  "spec/README.md",
  "spec/cache.pml",
  "tests/build-page.test.ts",
  "tests/fixtures/mainnet-stake-pool.json",
  "tests/helpers/addresses.ts",
  "types/eslint-plugins.d.ts",
  "docs/architecture.md",
  "assets/images/banner-image.jpg",
];

/** Paths the rules let in by name, whether or not the file is there. */
const LET_IN: ReadonlyArray<string> = [
  ".vscode/extensions.json",
  "config/defaults/a-new-concern.json",
  "docs/keypairs.md",
  "lib/wallets/wallet-list.ts",
];

/**
 * Asks git which of the paths `.gitignore` ignores.
 *
 * @param paths - Paths from the repository's root.
 * @returns The paths git ignores.
 * @throws When git fails, rather than answering.
 */
function ignoredOf(paths: ReadonlyArray<string>): Set<string> {
  const result = spawnSync(
    "git",
    ["check-ignore", "--no-index", "--stdin", "-z"],
    {
      cwd: repositoryRoot(),
      input: paths.map((path) => `${path}\0`).join(""),
      encoding: "utf8",
    },
  );
  /*- check-ignore exits 0 when it lists some paths, and 1 when none. */
  if (result.status !== 0 && result.status !== 1) {
    throw new Error(
      `git check-ignore failed: ${result.error?.message ?? result.stderr}`,
    );
  }
  return new Set(result.stdout.split("\0").filter((path) => path !== ""));
}

/**
 * Says whether an entry of `package.json`'s `files` ships a path.
 *
 * @param entry - The entry: a file, a folder, or a glob.
 * @param path - The path, from the repository's root.
 * @returns Whether npm would pack the path for that entry.
 */
function ships(entry: string, path: string): boolean {
  const folder = entry.endsWith("/") ? entry : `${entry}/`;
  return (
    entry === path || path.startsWith(folder) || posix.matchesGlob(path, entry)
  );
}

/**
 * Reads the paths `package.json` ships.
 *
 * @returns Each entry of its `files`.
 */
function shippedEntries(): Array<string> {
  const files = packageField("files");
  assert.ok(Array.isArray(files), "package.json has a files list");
  return files.map((entry: unknown) => {
    assert.ok(typeof entry === "string", "each entry of files is a path");
    return entry;
  });
}

describe(".gitignore", () => {
  for (const [what, paths] of Object.entries(KEPT_OUT)) {
    test(`keeps ${what} out of git`, () => {
      const ignored = ignoredOf(paths);
      const tracked = paths.filter((path) => !ignored.has(path));
      assert.deepEqual(tracked, [], `git would track: ${tracked.join(", ")}`);
    });
  }

  test("keeps the project's own files in git", () => {
    const files = repositoryList();
    assert.deepEqual(
      KEPT_IN.filter((path) => !files.includes(path)),
      [],
      "each path named here is a file of the repository",
    );
    const ignored = [...ignoredOf(KEPT_IN)];
    assert.deepEqual(ignored, [], `git would ignore: ${ignored.join(", ")}`);
  });

  test("lets in the editor's shared settings, a new setting's defaults, and code named for a wallet", () => {
    const ignored = [...ignoredOf(LET_IN)];
    assert.deepEqual(ignored, [], `git would ignore: ${ignored.join(", ")}`);
  });

  test("keeps each shipped setting in, and this machine's override of it out", () => {
    const names = folderNames("config/defaults");
    assert.ok(names.includes("rpc.json") && names.includes("server.json"));
    const defaults = names.map((name) => `config/defaults/${name}`);
    const overrides = names.map((name) => `config/overrides/${name}`);
    const ignored = ignoredOf([...defaults, ...overrides]);
    assert.deepEqual(
      defaults.filter((path) => ignored.has(path)),
      [],
    );
    assert.deepEqual(
      overrides.filter((path) => !ignored.has(path)),
      [],
    );
  });

  test("holds no file of the repository to be one it keeps out", () => {
    const files = repositoryList();
    assert.ok(files.includes("package.json"));
    const ignored = [...ignoredOf(files)];
    assert.deepEqual(ignored, [], `git tracks: ${ignored.join(", ")}`);
  });
});

describe("the tokens' logos", () => {
  test("are kept out of git, where the build saves them", () => {
    assert.deepEqual([...ignoredOf(LOGOS)], LOGOS);
  });

  test("are in no path package.json ships, though the built page is", () => {
    const entries = shippedEntries();
    for (const logo of LOGOS) {
      assert.deepEqual(
        entries.filter((entry) => ships(entry, logo)),
        [],
        logo,
      );
    }
    for (const built of ["index.html", "main.js", "launcher.js"]) {
      const path = `app/staking/dist/${built}`;
      assert.ok(
        entries.some((entry) => ships(entry, path)),
        `package.json ships ${path}`,
      );
    }
  });
});
