/**
 * A local app's page files, read from where the app keeps them. Each is
 * read by the name its page asks for. The app's own fixed map of
 * locations says where it is. So no path ever comes from a request.
 * Each app reads its own page files through this module, in its
 * `server/app-files.ts`.
 *
 * All of them are read as the app starts, and held in memory while it
 * runs. A build or an update can change the files on the disk meanwhile.
 * The app then goes on with the page that it started with, so the page
 * and its server are always of one version.
 *
 * The page's bundle exists only once its build has run. An app's own
 * npm script starts it without building. So an app asks whether its
 * page is built as it starts. It refuses to start when the page is not
 * built.
 *
 * @module
 */
import { readFile } from "node:fs/promises";
import { isMissing } from "../storage/build-file.ts";
import { UserError } from "../user-error.ts";

/** An app's page files, as they were when the app started. */
export interface PageFiles<Name extends string> {
  /**
   * Gives one of the page's files.
   *
   * @param name - Which file.
   * @returns Its bytes.
   * @throws When the file was missing, as the bundle is before a build.
   */
  readonly read: (name: Name) => Promise<Uint8Array<ArrayBuffer>>;
  /**
   * Tells whether the page's bundle existed, so the page has a script.
   *
   * @returns `true` when a build had made it.
   * @throws When the bundle is there, and cannot be read.
   */
  readonly isBuilt: () => Promise<boolean>;
}

/**
 * Reads an app's page files from its map of their locations: each once,
 * now.
 *
 * @param files - Each file's location, by the name the page asks for.
 * @param bundle - The name of the page's bundle, which a build makes.
 * @returns What gives them.
 */
export function pageFiles<Name extends string>(
  files: Readonly<Record<Name, URL>>,
  bundle: NoInfer<Name>,
): PageFiles<Name> {
  const held = new Map<string, Promise<Uint8Array<ArrayBuffer>>>();
  for (const [name, place] of Object.entries<URL>(files)) {
    const bytes = readFile(place).then((content) => new Uint8Array(content));
    /*- Whoever asks for the file is told that it failed. */
    bytes.catch(() => undefined);
    held.set(name, bytes);
  }
  const read = async (name: Name): Promise<Uint8Array<ArrayBuffer>> => {
    const bytes = held.get(name);
    if (bytes === undefined) {
      throw new Error(`the app has no page file named ${name}`);
    }
    return bytes;
  };
  return {
    read,
    isBuilt: async () => {
      try {
        await read(bundle);
        return true;
      } catch (error) {
        if (isMissing(error)) {
          return false;
        }
        throw error;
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
      `the app is not built; run npm run ${buildScript}, then start again`,
      500,
    );
  }
}
