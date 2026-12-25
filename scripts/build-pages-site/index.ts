/**
 * Entry point for `npm run build:pages`, which assembles the site
 * GitHub Pages serves. It wires the command (`cli.ts`) to the site's
 * file list and link check (`site.ts`) and to the disk.
 *
 * The site's files are read from `app/staking/ui/` and written into
 * `_site/`, both found from this file. So the build is the same from
 * any working directory, and no path comes from the command line. Each
 * file is written beside its place and then renamed into it
 * (`lib/storage/build-file.ts`). The command runs to completion, and a
 * rerun writes each file again. So Ctrl+C keeps Node's default.
 *
 * @module
 */
import { writeLine } from "../../lib/log/log-line.ts";
import { readIfPresent, writeBuilt } from "../../lib/storage/build-file.ts";
import { buildCommand } from "./cli.ts";
import { BrokenSiteError, buildSite } from "./site.ts";

/** The project's folder. */
const PROJECT = new URL("../../", import.meta.url);

/** Where the site's files come from. */
const UI = new URL("app/staking/ui/", PROJECT);

/** The site's folder, from the project's: the log names files by it. */
const SITE_FOLDER = "_site/";

/** Where the site is written. */
const SITE = new URL(SITE_FOLDER, PROJECT);

/** Builds the site, and says what was written. */
async function build(): Promise<void> {
  const written = await buildSite({
    read: (from) => readIfPresent(new URL(from, UI)),
    write: (to, content) => writeBuilt(new URL(to, SITE), content),
  });
  for (const { to, bytes } of written) {
    writeLine(`[pages] ${SITE_FOLDER}${to} ${(bytes / 1024).toFixed(1)} kB`);
  }
}

try {
  await buildCommand(build).parseAsync(process.argv);
} catch (error) {
  if (!(error instanceof BrokenSiteError)) {
    throw error;
  }
  writeLine(`[pages] ${error.message}`);
  process.exitCode = 1;
}
