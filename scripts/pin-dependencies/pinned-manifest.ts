/**
 * The `package.json` that the app has on npm: the project's own, with
 * the exact version of every package that the app was tested with.
 *
 * In the repository `package.json` names ranges, and `package-lock.json`
 * has the exact versions that the tests ran with. npm puts no lock file
 * into a package. So an install from npm would take the newest version
 * within each range, one that no test of the app has seen, and with it
 * whatever an attacker may have put into it. An app that prepares
 * transactions cannot leave that open. So the app is published with the
 * lock file's versions in its `package.json`:
 *
 * - Each package that an install brings along is named with its exact
 *   version, also one that only another package asks for. npm then
 *   takes that version for both.
 * - A package can be named once alone. Where two versions of one are
 *   needed, the package that brings the second is shipped inside the
 *   app's (`bundleDependencies`), with all that it needs.
 * - A package that is for some systems alone, such as each of esbuild's
 *   program files, stays optional.
 *
 * @module
 */
import { UserError } from "../../lib/user-error.ts";

/** What `package-lock.json` says of one package. */
interface LockEntry {
  /** Its exact version. */
  readonly version?: string;
  /** Whether only the project's development needs it. */
  readonly dev?: boolean;
  /** The same, for one that is optional elsewhere. */
  readonly devOptional?: boolean;
  /** Whether an install does without it on a system it is not for. */
  readonly optional?: boolean;
}

/** The part of `package-lock.json` that is read here. */
export interface LockFile {
  /** Each package, by its folder; the project itself by `""`. */
  readonly packages: Readonly<Record<string, LockEntry>>;
}

/** A package that an install of the app brings along. */
export interface LockedPackage {
  /** Its folder, from the app's own, such as `node_modules/ajv`. */
  readonly folder: string;
  /** Its name. */
  readonly name: string;
  /** Its exact version. */
  readonly version: string;
  /** Whether it is for some systems alone. */
  readonly optional: boolean;
  /**
   * The package in whose own folder it is, since the app's has another
   * version of it; `null` for one in the app's.
   */
  readonly inside: string | null;
}

/** The folder that npm puts packages in. */
const PACKAGES = "node_modules/";

/**
 * Lists the packages that an install of the app brings along, on any
 * system, as the lock file has them.
 *
 * @param lock - The lock file.
 * @returns The packages, in the file's order.
 * @throws {UserError} When one has no version, as a linked folder.
 */
export function lockedPackages({
  packages,
}: LockFile): ReadonlyArray<LockedPackage> {
  return Object.entries(packages)
    .filter(
      ([folder, { dev, devOptional }]) =>
        folder !== "" && dev !== true && devOptional !== true,
    )
    .map(([folder, { version, optional }]) => {
      if (version === undefined) {
        throw new UserError(`package-lock.json has no version of ${folder}`);
      }
      const names = folder
        .split(PACKAGES)
        .slice(1)
        .map((name) => name.replace(/\/$/, ""));
      return {
        folder,
        name: names.at(-1) ?? folder,
        version,
        optional: optional === true,
        inside: names.length > 1 ? (names[0] ?? null) : null,
      };
    });
}

/**
 * Finds what is installed in another version than the lock file has.
 * What is shipped inside the app's package is taken from there.
 *
 * @param packages - What the lock file has.
 * @param installed - Finds the version that is installed in a folder;
 *   `null` where there is none.
 * @returns A line for each.
 */
export function notAsLocked(
  packages: ReadonlyArray<LockedPackage>,
  installed: (folder: string) => string | null,
): ReadonlyArray<string> {
  return packages.flatMap(({ folder, version, optional }) => {
    const found = installed(folder);
    if (found === version || (found === null && optional)) {
      return [];
    }
    return [`${folder}: ${found ?? "not installed"}, and not ${version}`];
  });
}

/**
 * Writes the exact versions into the app's `package.json`.
 *
 * @param manifest - What the file says.
 * @param packages - What the lock file has.
 * @returns What it says for npm. All but the dependencies is as it was.
 */
export function pinnedManifest(
  manifest: Readonly<Record<string, unknown>>,
  packages: ReadonlyArray<LockedPackage>,
): Readonly<Record<string, unknown>> {
  const named = (optional: boolean): Record<string, string> =>
    Object.fromEntries(
      packages
        .filter((one) => one.inside === null && one.optional === optional)
        .map(({ name, version }) => [name, version]),
    );
  const shipped = packages.flatMap(({ inside }) => inside ?? []);
  return {
    ...manifest,
    dependencies: named(false),
    optionalDependencies: named(true),
    bundleDependencies: [...new Set(shipped)],
  };
}
