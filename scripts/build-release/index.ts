/**
 * Entry point for `npm run build:release`. It makes the two files that a
 * GitHub release of the app has: the tarball, and the file with its hash
 * (`release-files.ts`). npm builds the app before it, by the `prepack`
 * script, as it does for the npm package. The help and the exit codes
 * are in `cli.ts`.
 *
 * The command runs to completion, and a rerun writes both files again.
 * So Ctrl+C keeps Node's default.
 *
 * @module
 */
import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import manifest from "../../package.json" with { type: "json" };
import { writeLine } from "../../lib/log/log-line.ts";
import { namesIn, writeBuilt } from "../../lib/storage/build-file.ts";
import { repositoryFiles } from "../../lib/storage/repository-files.ts";
import { buildCommand, EXIT } from "./cli.ts";
import { hashLine, releaseContents, releaseNames } from "./release-files.ts";

/** The repository's root folder. */
const PROJECT = new URL("../../", import.meta.url);

/** The same, as a path. */
const ROOT = fileURLToPath(PROJECT);

/** The folder that the build writes in, from the root. */
const BUILT = "app/staking/dist/";

/** The largest tarball taken, in bytes. It is about four million now. */
const MAX_BYTES = 100_000_000;

/**
 * Makes both files.
 *
 * @param folder - Where to write them.
 * @returns An {@link EXIT} code.
 */
async function make(folder: string): Promise<number> {
  const names = releaseNames(manifest);
  const built = await namesIn(new URL(BUILT, PROJECT));
  const contents = releaseContents(
    repositoryFiles(ROOT).list(),
    built.map((name) => `${BUILT}${name}`),
    manifest.files,
  );
  const tar = spawnSync(
    "tar",
    [
      "--create",
      "--gzip",
      "--file=-",
      /*- Else the archive names the account that made it. */
      "--owner=0",
      "--group=0",
      `--transform=s,^,${names.folder}/,`,
      "--null",
      "--files-from=-",
    ],
    { cwd: ROOT, input: contents.join("\0"), maxBuffer: MAX_BYTES },
  );
  if (tar.error !== undefined || tar.status !== 0) {
    writeLine(
      "[release] the tarball could not be made: " +
        (tar.error?.message ?? tar.stderr.toString("utf8").trim()),
    );
    return EXIT.failed;
  }
  const line = hashLine(tar.stdout, names.tarball);
  for (const [name, content] of [
    [names.tarball, tar.stdout],
    [names.hash, line],
  ] as const) {
    await writeBuilt(pathToFileURL(join(folder, name)), content);
  }
  writeLine(
    `[release] ${join(folder, names.tarball)}: ${contents.length} files, ` +
      `${(tar.stdout.length / 1024).toFixed(1)} kB`,
  );
  writeLine(`[release] ${line.trim()}`);
  return EXIT.ok;
}

await buildCommand()
  .action(async (folder: string) => {
    process.exitCode = await make(resolve(folder));
  })
  .parseAsync(process.argv);
