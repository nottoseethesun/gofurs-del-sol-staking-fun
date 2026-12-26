/**
 * Test helper: the app's server, put together as the app's entry point
 * puts it together (`app/staking/server/index.ts`), on a free port of
 * this machine.
 *
 * The parts are the app's own: its map of the page's addresses
 * (`SERVED`), its API routes, the rpc route, the routes of its Settings
 * menu, the page handler and the Node adapter. What they reach is a
 * test's own: a fake staking service and a fake tracker
 * (`server-fakes.ts`), fake settings (`server-settings.ts`), and a small
 * built page in a temp folder in place of the app's `dist/` and `ui/`.
 * A test never imports the entry point itself, which would start the
 * app.
 *
 * @module
 */
import { SERVED } from "../../app/staking/server/app-files.ts";
import { apiRoutes } from "../../app/staking/server/routes.ts";
import { settingsRoutes } from "../../app/staking/server/settings-routes.ts";
import { pageFiles } from "../../lib/http/page-files.ts";
import { createPageHandler } from "../../lib/http/page-handler.ts";
import { rpcRoutes } from "../../lib/http/rpc-routes.ts";
import { withServer, type Listening } from "./http-listening.ts";
import { withTempFolder, type TempFolder } from "./http-temp-folder.ts";
import {
  apiWorld,
  sampleRpcStatus,
  type ApiWorld,
  type ApiWorldOptions,
} from "./server-fakes.ts";
import { settingsWorld, type SettingsWorld } from "./server-settings.ts";

/** What the small page's files hold, by the name the app reads each by. */
export const SMALL_PAGE: Readonly<Record<string, string>> = {
  "index.html":
    '<!doctype html><title>Staking</title><script src="/app.js"></script>',
  "app.js": 'console.log("the page\'s script");\n',
  "styles.css": "body { margin: 0; }\n",
  "user-manual.html": "<!doctype html><title>User Manual</title>",
  "disclosure.html": "<!doctype html><title>Disclosure</title>",
  "favicon.svg": '<svg xmlns="http://www.w3.org/2000/svg"/>',
  "favicon.ico": "the icon's fallback",
  "apple-touch-icon.png": "the icon for a home screen",
};

/** The app's server under test, and what a test reaches of it. */
export interface TestApp extends Listening {
  /** The fakes behind the API, and what they noted. */
  readonly world: ApiWorld;
  /** The fakes behind the routes of the Settings menu, with their notes. */
  readonly settings: SettingsWorld;
  /**
   * The folder the page's files are read from. It holds the small
   * page, and no coin logo until a test saves one as `token-logo.png`.
   */
  readonly folder: TempFolder;
}

/**
 * Serves the app over fakes and a small page for as long as a test's
 * work runs, then closes the server and removes the page's folder.
 *
 * @param options - What the test sets of the fakes behind the API.
 * @param use - The test's work. Every request it sends must be
 *   answered before it returns.
 * @returns What the work returned.
 */
export async function withApp<T>(
  options: ApiWorldOptions,
  use: (app: TestApp) => Promise<T>,
): Promise<T> {
  return withTempFolder("server-app", async (folder) => {
    for (const [name, text] of Object.entries(SMALL_PAGE)) {
      await folder.write(name, text);
    }
    const places: Record<string, URL> = {};
    for (const served of SERVED.values()) {
      places[served.file] = folder.at(served.file);
    }
    const files = pageFiles(places, "app.js");
    const world = apiWorld(options);
    const settings = settingsWorld();
    return withServer(
      (listen, log) =>
        createPageHandler({
          listen,
          files: SERVED,
          read: async (file) => files.read(file),
          routes: [
            ...apiRoutes(world.deps),
            ...rpcRoutes({ status: sampleRpcStatus }),
            ...settingsRoutes(settings.deps),
          ],
          log,
        }),
      (at) => use({ ...at, world, settings, folder }),
    );
  });
}
