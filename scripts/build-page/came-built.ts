/**
 * Whether a copy of the app came with its client built.
 *
 * GitHub builds the client for each release. The package on npm and the
 * download of the release hold what it built, so an install of either
 * has no client to build. A clone has only the source. Its client is
 * built at every install, also where an earlier build left one: `git
 * pull` may have changed the source since.
 *
 * @module
 */
import { join } from "node:path";
import { installWayOf } from "../../lib/updates/update-commands.ts";

/**
 * The pages of a built client, from the app's own folder. The build
 * writes them last, so where they are, the files they name are too
 * (`write-client.ts`).
 */
const PAGES: ReadonlyArray<string> = [
  "app/staking/dist/index.html",
  "app/staking/dist/user-manual.html",
  "app/staking/dist/disclosure.html",
];

/**
 * Tells whether a copy of the app came with its client built.
 *
 * @param app - The app's own folder, as a path.
 * @param exists - Tells whether a path exists.
 * @returns `true` when npm or the download of a release brought the
 *   pages. It is `false` for a clone, and for a copy that lacks one of
 *   them, as GitHub's own archives of the source do.
 */
export function cameBuilt(
  app: string,
  exists: (path: string) => boolean,
): boolean {
  return (
    installWayOf(app, exists) !== "git" &&
    PAGES.every((page) => exists(join(app, page)))
  );
}
