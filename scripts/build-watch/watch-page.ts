/**
 * Builds the app's page, and builds it again at each change to its source.
 * The terminal says what each build made, or why it failed.
 *
 * Two commands run it: `npm run build:watch` by itself, and
 * `npm run build-and-start` beside the app that it starts.
 *
 * @module
 */
import { BUILT_FOLDER } from "../../app/staking/server/app-files.ts";
import { loadClientSettings } from "../../lib/config/client-settings.ts";
import { configReader } from "../../lib/config/read-config.ts";
import type { Log } from "../../lib/log/log.ts";
import {
  SOURCE_FOLDER,
  watchClient,
  type ClientWatch,
} from "../build-page/build-client.ts";
import { buildLine } from "../build-page/build-line.ts";
import type { WrittenFile } from "../build-page/write-client.ts";

/** What a watch over the page goes by, and who hears of it. */
export interface PageWatchDeps {
  /** The folder of the setting overrides; `null` for the usual one. */
  readonly overrides: string | null;
  /** The tag of the command's own lines. */
  readonly tag: string;
  /** The command's log. */
  readonly log: Log;
  /** Hears that the page was built again, and is not what it was before. */
  readonly changed: () => void;
  /** Watches the client's source; {@link watchClient}, but in tests. */
  readonly watch?: typeof watchClient;
}

/**
 * Watches the source of the app's page.
 *
 * @param deps - What the watch goes by, and who hears of it.
 * @returns The watch, once the page was built for the first time.
 */
export async function watchPage(deps: PageWatchDeps): Promise<ClientWatch> {
  const { overrides, tag, log, changed, watch = watchClient } = deps;
  const tell = (files: ReadonlyArray<WrittenFile>): void => {
    for (const { name, bytes } of files) {
      log.info(buildLine(name, bytes));
    }
  };
  const watching = await watch(
    {
      source: SOURCE_FOLDER,
      built: BUILT_FOLDER,
      settings: () => loadClientSettings(configReader(overrides)),
    },
    {
      built: (files) => {
        if (files.length === 0) {
          log.info(`[${tag}] built again: nothing in the page has changed`);
          return;
        }
        tell(files);
        changed();
      },
      failed: (reason) => {
        const why =
          reason === null ? ", and the lines above say why" : `: ${reason}`;
        log.error(
          `[${tag}] the page could not be built${why}. The build before it ` +
            "stays. The next change builds again.",
        );
      },
    },
  );
  tell(watching.first ?? []);
  log.info(
    `[${tag}] the source of the page is watched: each change to it builds ` +
      "the page again",
  );
  return watching;
}
