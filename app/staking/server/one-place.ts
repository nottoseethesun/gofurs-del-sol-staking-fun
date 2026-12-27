/**
 * The one place there is for a running copy of the app: where its record
 * is, and the address that names it (`lib/launcher/one-copy.ts`).
 *
 * The server takes the place as it starts. `npm run build-and-start`
 * looks in it before it builds.
 *
 * @module
 */
import { join } from "node:path";
import {
  oneCopy,
  type CopiedApp,
  type OneCopy,
} from "../../../lib/launcher/one-copy.ts";
import type { Log } from "../../../lib/log/log.ts";
import { API_PATHS } from "../../../lib/staking/api-paths.ts";
import { appFolders } from "../../../lib/storage/app-folders.ts";
import {
  RUN_RECORD_FILE,
  runRecordFile,
} from "../../../lib/storage/run-record.ts";

/** Where to look, and who looks. */
export interface OnePlaceDeps {
  /** The app, as the one who looks names it. */
  readonly app: CopiedApp;
  /** The app's own folder, as a path. */
  readonly folder: string;
  /** The folder that `--data` names; none for the usual ones. */
  readonly data: string | undefined;
  /** Where trouble with the record is told. */
  readonly log: Log;
}

/**
 * Builds the place.
 *
 * @param deps - Where to look, and who looks.
 * @returns The place.
 */
export function onePlace({ app, folder, data, log }: OnePlaceDeps): OneCopy {
  const { shared } = appFolders(folder, data);
  return oneCopy({
    app,
    namedAt: API_PATHS.app,
    file: runRecordFile(join(shared, RUN_RECORD_FILE)),
    log,
  });
}
