/**
 * Test helper: the app's server, put together as the app's entry point
 * puts it together (`app/staking/server/index.ts`), on a free port of
 * this machine.
 *
 * The parts are the app's own: its list of the page's files (`LISTED`),
 * the reader of the folder they are built into, its API routes, the routes
 * of its Settings menu, the page handler and the Node adapter. What they
 * reach is a test's own: a fake staking service and a fake tracker
 * (`server-fakes.ts`), fake settings (`server-settings.ts`), and a small
 * page in a temp folder in place of the app's `dist/`, written there as the
 * build writes the app's own. A test never imports the entry point itself,
 * which would start the app.
 *
 * @module
 */
import { LISTED } from "../../app/staking/server/app-files.ts";
import { apiRoutes } from "../../app/staking/server/routes.ts";
import { settingsRoutes } from "../../app/staking/server/settings-routes.ts";
import { pageFiles } from "../../lib/http/page-files.ts";
import { createPageHandler } from "../../lib/http/page-handler.ts";
import { writeClient } from "../../scripts/build-page/write-client.ts";
import { withServer, type Listening } from "./http-listening.ts";
import { withTempFolder, type TempFolder } from "./http-temp-folder.ts";
import {
  apiWorld,
  type ApiWorld,
  type ApiWorldOptions,
} from "./server-fakes.ts";
import { settingsWorld, type SettingsWorld } from "./server-settings.ts";

/** What the small page's files hold, each by its plain name. */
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
  /** The folder that the page's files were read from at the start. */
  readonly folder: TempFolder;
  /** Says where a file is served, by its plain address. */
  readonly addressOf: (address: string) => string;
}

/**
 * Builds the small page into a folder.
 *
 * @param folder - The folder.
 */
async function buildSmallPage(folder: TempFolder): Promise<void> {
  const files = new Map<string, Uint8Array>();
  const pages = new Map<string, string>();
  for (const { file, page } of LISTED.values()) {
    const text = SMALL_PAGE[file];
    if (text !== undefined && page === true) {
      pages.set(file, text);
    } else if (text !== undefined) {
      files.set(file, new TextEncoder().encode(text));
    }
  }
  await writeClient(folder.at(""), { files, pages });
}

/**
 * Serves the app over fakes and a small page for as long as a test's
 * work runs, then closes the server and removes the page's folder.
 *
 * @param options - What the test sets of the fakes behind the API.
 * @param use - The test's work. Every request it sends must be
 *   answered before it returns.
 * @param logos - The logos that the build saved, by their names; none
 *   when left out.
 * @returns What the work returned.
 */
export async function withApp<T>(
  options: ApiWorldOptions,
  use: (app: TestApp) => Promise<T>,
  logos: Readonly<Record<string, Uint8Array>> = {},
): Promise<T> {
  return withTempFolder("server-app", async (folder) => {
    await buildSmallPage(folder);
    for (const [name, content] of Object.entries(logos)) {
      await folder.write(name, content);
    }
    const files = await pageFiles(folder.at(""), LISTED, (_page, html) => html);
    const world = apiWorld(options);
    const settings = settingsWorld();
    return withServer(
      (listen, log) =>
        createPageHandler({
          listen,
          files: files.served,
          read: files.read,
          routes: [...apiRoutes(world.deps), ...settingsRoutes(settings.deps)],
          log,
        }),
      (at) =>
        use({ ...at, world, settings, folder, addressOf: files.addressOf }),
    );
  });
}
