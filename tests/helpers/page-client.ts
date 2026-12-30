/**
 * Test helper: the app's own client, as the build makes it, in a temp
 * folder of a test's own. The build's own functions gather its parts from
 * the files in the repository, and write them
 * (`scripts/build-page/client-parts.ts` and `write-client.ts`). Its script
 * alone is a stand-in, since no test of the files runs it. The folder has
 * no logo, as after an install without the internet.
 *
 * So no test reads the app's `dist/`, which a build may be writing.
 *
 * @module
 */
import { LISTED } from "../../app/staking/server/app-files.ts";
import type { ClientSettings } from "../../lib/config/client-settings.ts";
import { fingerprintedName } from "../../lib/storage/fingerprints.ts";
import { repositoryFiles } from "../../lib/storage/repository-files.ts";
import {
  clientParts,
  type ClientParts,
} from "../../scripts/build-page/client-parts.ts";
import { writeClient } from "../../scripts/build-page/write-client.ts";
import { withTempFolder, type TempFolder } from "./http-temp-folder.ts";
import { PAGE_FOLDER } from "./page-built.ts";
import { repositoryRoot } from "./scripts-repository.ts";

/** The folder that the build writes in, from the repository's root. */
export const DIST_FOLDER = "app/staking/dist";

/** What stands in for the client's bundled script. */
export const STAND_IN_SCRIPT = "console.log('the client');\n";

/**
 * Gathers the parts of the app's own client, as the build does.
 *
 * @param settings - The settings that the client starts with.
 * @returns The parts.
 */
export async function builtParts(
  settings: ClientSettings,
): Promise<ClientParts> {
  const repository = repositoryFiles(repositoryRoot());
  return clientParts({
    read: async (file) => repository.read(`${PAGE_FOLDER}/${file}`),
    script: async () => new TextEncoder().encode(STAND_IN_SCRIPT),
    settings,
  });
}

/**
 * Builds the app's own client into a temp folder, hands the folder to a
 * test's work, and removes it once the work ends.
 *
 * @param settings - The settings that the build puts into the client.
 * @param use - The test's work.
 * @returns What the work returned.
 */
export async function withBuiltClient<T>(
  settings: ClientSettings,
  use: (folder: TempFolder) => Promise<T>,
): Promise<T> {
  return withTempFolder("built-client", async (folder) => {
    await writeClient(folder.at(""), await builtParts(settings));
    return use(folder);
  });
}

/** What a build leaves in its folder, by whether a package may hold it. */
export interface BuiltPaths {
  /** What the npm package and a release hold. */
  readonly shipped: ReadonlyArray<string>;
  /** The tokens' logos, which are never handed out. */
  readonly logos: ReadonlyArray<string>;
}

/**
 * Names what a build leaves in its folder: every file that the server
 * lists, and the installed command. The files' content is made up.
 *
 * @returns Each path, from the repository's root, sorted.
 */
export function builtPaths(): BuiltPaths {
  const content = new TextEncoder().encode("some content");
  const shipped = [`${DIST_FOLDER}/launcher.js`];
  const logos: Array<string> = [];
  for (const { file, page, fetched } of LISTED.values()) {
    if (fetched === true) {
      logos.push(`${DIST_FOLDER}/${file}`);
    } else {
      const name = page === true ? file : fingerprintedName(file, content);
      shipped.push(`${DIST_FOLDER}/${name}`);
    }
  }
  return { shipped: shipped.sort(), logos: logos.sort() };
}
