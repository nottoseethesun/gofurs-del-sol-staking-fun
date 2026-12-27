/**
 * The two files that a GitHub release of the app has: a tarball, and the
 * file with its SHA-256 hash, by which a person verifies the tarball
 * before they install from it (README, "From a GitHub Release").
 *
 * The tarball holds every file of the repository, `package-lock.json`
 * among them. So `npm ci` installs the exact version of every package
 * that the app was tested with. It also holds the files that the build
 * makes for the npm package. The tokens' logos are not among those: each
 * is fetched on a person's own computer, and never handed out.
 *
 * @module
 */
import { createHash } from "node:crypto";

/** What a release's files are called. */
export interface ReleaseNames {
  /** The one folder in the tarball. */
  readonly folder: string;
  /** The tarball. */
  readonly tarball: string;
  /** The file with its hash. */
  readonly hash: string;
}

/** The folder that the build writes in. */
const BUILT = "app/staking/dist/";

/**
 * Names a release's files.
 *
 * @param manifest - The app's name and version, as `package.json` has them.
 * @returns The names.
 */
export function releaseNames({
  name,
  version,
}: {
  readonly name: string;
  readonly version: string;
}): ReleaseNames {
  const folder = `${name}-${version}`;
  const tarball = `${folder}.tar.gz`;
  return { folder, tarball, hash: `${tarball}.sha256` };
}

/**
 * Lists what goes into the tarball.
 *
 * @param repository - Every file of the repository, from its root.
 * @param packaged - What the npm package holds, as `files` in
 *   `package.json` lists it. Each built file has an entry of its own
 *   there.
 * @returns The files, from the root, each once.
 */
export function releaseContents(
  repository: ReadonlyArray<string>,
  packaged: ReadonlyArray<string>,
): ReadonlyArray<string> {
  const built = packaged.filter((file) => file.startsWith(BUILT));
  return [...new Set([...repository, ...built])].sort();
}

/**
 * Writes what the file with the hash holds, as `sha256sum -c` reads it.
 * It names the tarball alone, without a folder. So the two are checked
 * in whichever folder they were downloaded to.
 *
 * @param bytes - The tarball.
 * @param tarball - Its name.
 * @returns The one line.
 */
export function hashLine(bytes: Uint8Array, tarball: string): string {
  return `${createHash("sha256").update(bytes).digest("hex")}  ${tarball}\n`;
}
