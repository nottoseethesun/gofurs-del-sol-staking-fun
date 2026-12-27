/**
 * Entry point for `prepublishOnly`, which npm runs before it packs the
 * app to publish it. It writes the exact versions of
 * `package-lock.json` into `package.json`. So whoever installs the app
 * from npm gets the packages that it was tested with
 * (`pinned-manifest.ts`). The help and the exit codes are in `cli.ts`.
 *
 * The file stays changed. npm reads it once more after it has packed the
 * app, and tells its registry what it says then. A workflow's checkout
 * is thrown away. On a developer's computer, git brings the file back.
 *
 * @module
 */
import { fileURLToPath } from "node:url";
import lock from "../../package-lock.json" with { type: "json" };
import manifest from "../../package.json" with { type: "json" };
import { isRecord } from "../../lib/is-record.ts";
import { writeLine } from "../../lib/log/log-line.ts";
import { writeBuilt } from "../../lib/storage/build-file.ts";
import { repositoryFiles } from "../../lib/storage/repository-files.ts";
import { buildCommand, EXIT } from "./cli.ts";
import {
  lockedPackages,
  notAsLocked,
  pinnedManifest,
} from "./pinned-manifest.ts";

/** The repository's root folder. */
const ROOT = new URL("../../", import.meta.url);

/**
 * Finds the version of an installed package.
 *
 * @param folder - Its folder, from the root.
 * @returns The version; `null` when it is not installed.
 */
function installedVersion(folder: string): string | null {
  const { isFile, read } = repositoryFiles(fileURLToPath(ROOT));
  const file = `${folder}/package.json`;
  if (!isFile(file)) {
    return null;
  }
  const installed: unknown = JSON.parse(new TextDecoder().decode(read(file)));
  return isRecord(installed) && typeof installed.version === "string"
    ? installed.version
    : null;
}

/**
 * Writes the exact versions into `package.json`.
 *
 * @returns An {@link EXIT} code.
 */
async function pin(): Promise<number> {
  const packages = lockedPackages(lock);
  const others = notAsLocked(packages, installedVersion);
  if (others.length > 0) {
    writeLine(
      "[pin-dependencies] node_modules/ is not what package-lock.json has. " +
        "Run npm ci, and publish again.",
    );
    for (const other of others) {
      writeLine(`[pin-dependencies] ${other}`);
    }
    return EXIT.notAsLocked;
  }
  await writeBuilt(
    new URL("package.json", ROOT),
    `${JSON.stringify(pinnedManifest(manifest, packages), null, 2)}\n`,
  );
  writeLine(
    `[pin-dependencies] package.json names the exact versions of ` +
      `${packages.length} packages, for publishing alone: ` +
      "git checkout package.json brings the ranges back",
  );
  return EXIT.ok;
}

await buildCommand()
  .action(async () => {
    process.exitCode = await pin();
  })
  .parseAsync(process.argv);
