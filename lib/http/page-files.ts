/**
 * A local app's page files, read from where the app keeps them. Each is
 * read by the name its page asks for. The app's own fixed map of
 * locations says where it is. So no path ever comes from a request.
 * Each app reads its own page files through this module, in its
 * `server/app-files.ts`.
 *
 * The page's bundle exists only once its build has run. An app's own
 * npm script starts it without building. So an app asks whether its
 * page is built as it starts. It refuses to start when the page is not
 * built.
 *
 * @module
 */
import { access, readFile } from "node:fs/promises";
import { UserError } from "../user-error.ts";

/** An app's page files. */
export interface PageFiles<Name extends string> {
  /**
   * Reads one of the page's files.
   *
   * @param name - Which file.
   * @returns Its bytes.
   * @throws When the file is missing, as the bundle is before a build.
   */
  readonly read: (name: Name) => Promise<Uint8Array<ArrayBuffer>>;
  /**
   * Tells whether the page's bundle exists, so the page has a script.
   *
   * @returns `true` once the build has made it.
   */
  readonly isBuilt: () => Promise<boolean>;
}

/**
 * Reads an app's page files from its map of their locations.
 *
 * @param files - Each file's location, by the name the page asks for.
 * @param bundle - The name of the page's bundle, which a build makes.
 * @returns The reader.
 */
export function pageFiles<Name extends string>(
  files: Readonly<Record<Name, URL>>,
  bundle: NoInfer<Name>,
): PageFiles<Name> {
  return {
    read: async (name) => new Uint8Array(await readFile(files[name])),
    isBuilt: async () => {
      try {
        await access(files[bundle]);
        return true;
      } catch {
        return false;
      }
    },
  };
}

/**
 * Refuses to start an app whose page is not built. The app's own npm
 * script starts it and builds nothing. So the message names the script
 * that builds the app's page.
 *
 * @param isBuilt - The app's check that each of its bundles exists.
 * @param buildScript - The npm script that builds its page, such as
 *   `build`.
 * @throws {@link UserError} When a bundle is missing.
 */
export async function requirePageBuilt(
  isBuilt: () => Promise<boolean>,
  buildScript: string,
): Promise<void> {
  if (!(await isBuilt())) {
    throw new UserError(
      `the page is not built; run npm run ${buildScript}, then start again`,
      500,
    );
  }
}
