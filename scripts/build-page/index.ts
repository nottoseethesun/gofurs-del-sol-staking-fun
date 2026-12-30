/**
 * Entry point for `npm run build`, `npm run build:page`, what npm runs
 * when it installs the app, and the build it runs before it packs the
 * app. It wires the command (`cli.ts`) to the check of every JSON
 * file under `config/` (`lib/config/file-schemas.ts`), to the build of the
 * client (`build-client.ts`), to esbuild for the installed command, and to
 * the fetch of the logos of the coin and of the staking token
 * (`lib/token-logo/fetch-logo.ts`).
 *
 * The client's script, `app/staking/ui/main.ts`, is bundled with the
 * code it imports into one ES module. The client's HTML is assembled
 * from `index.html` and the parts it names, and holds the settings that
 * the files under `config/` give the client
 * (`lib/config/client-settings.ts`). The User Manual, the Disclosure, the
 * stylesheet and the icon's files are taken as they are written. Each logo
 * is fetched and checked. Before a pack, the installed command,
 * `app/staking/launcher/index.ts`, is bundled too.
 *
 * Each goes into `app/staking/dist/`. A file that a page names has a
 * fingerprint of its content in its name there (`write-client.ts`). A
 * logo, which is not the app's own, has its plain name. Each is written
 * beside its place and then renamed into it (`lib/storage/build-file.ts`).
 * So an app that starts meanwhile never reads half a file.
 *
 * Paths are from this file, so the build is the same from any working
 * directory. It runs to completion, and a rerun writes each file
 * again. So Ctrl+C keeps Node's default.
 *
 * @module
 */
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { BUILT_FOLDER } from "../../app/staking/server/app-files.ts";
import { loadClientSettings } from "../../lib/config/client-settings.ts";
import { checkConfigTree } from "../../lib/config/file-schemas.ts";
import { loadLogoSettings } from "../../lib/config/logo-settings.ts";
import { configReader } from "../../lib/config/read-config.ts";
import { loadStakingSettings } from "../../lib/config/staking-settings.ts";
import { writeLine } from "../../lib/log/log-line.ts";
import { readIfPresent, writeBuilt } from "../../lib/storage/build-file.ts";
import {
  LogoError,
  fetchLogo,
  type LogoFetch,
} from "../../lib/token-logo/fetch-logo.ts";
import { pngSize } from "../../lib/token-logo/png.ts";
import { SOURCE_FOLDER, buildClient } from "./build-client.ts";
import { buildLine } from "./build-line.ts";
import { cameBuilt } from "./came-built.ts";
import { ConfigBrokenError, buildCommand } from "./cli.ts";

/** The project's folder. */
const PROJECT = new URL("../../", import.meta.url);

/** The source of the command that npm installs. */
const LAUNCHER = new URL("app/staking/launcher/index.ts", PROJECT);

/** The line that makes the bundled command a program Node runs. */
const RUN_WITH_NODE = "#!/usr/bin/env node";

/**
 * Builds the client: the pages, and every file that a page names.
 *
 * @param overrides - The folder of the overrides; `null` for the usual
 *   one.
 */
async function buildPage(overrides: string | null): Promise<void> {
  const files = await buildClient({
    source: SOURCE_FOLDER,
    built: BUILT_FOLDER,
    settings: () => loadClientSettings(configReader(overrides)),
  });
  for (const { name, bytes } of files) {
    writeLine(buildLine(name, bytes));
  }
}

/**
 * Bundles the command that npm installs. Its own modules go into the
 * one file; what it takes from npm packages stays an import, found
 * where the app is installed.
 */
async function buildLauncher(): Promise<void> {
  const result = await build({
    entryPoints: [fileURLToPath(LAUNCHER)],
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node26",
    packages: "external",
    banner: { js: RUN_WITH_NODE },
    write: false,
    logLevel: "warning",
  });
  const [bundle] = result.outputFiles;
  if (bundle === undefined) {
    throw new Error("esbuild gave no bundle of the launcher");
  }
  const command = "launcher.js";
  await writeBuilt(new URL(command, BUILT_FOLDER), bundle.contents, "program");
  writeLine(buildLine(command, bundle.contents.length));
}

/** One token's logo, for the build to fetch. */
interface LogoToSave extends LogoFetch {
  /** What the log calls it. */
  readonly name: string;
  /** The file it is saved as. */
  readonly file: string;
  /** What the app does without it, in a sentence. */
  readonly without: string;
}

/**
 * Fetches a token's logo and saves it beside the page. A failure is said
 * in the log, and a logo saved earlier is kept.
 *
 * @param settings - The logo, and what it must keep within.
 */
async function saveLogo(settings: LogoToSave): Promise<void> {
  const saved = new URL(settings.file, BUILT_FOLDER);
  try {
    const bytes = await fetchLogo(settings);
    await writeBuilt(saved, bytes);
    const size = pngSize(bytes);
    writeLine(
      `${buildLine(settings.file, bytes.length)}, ` +
        `${size?.width ?? 0} by ${size?.height ?? 0} pixels, from ` +
        settings.url,
    );
  } catch (error) {
    if (!(error instanceof LogoError)) {
      throw error;
    }
    const kept = (await readIfPresent(saved)) !== null;
    writeLine(
      `[build] ${settings.name} was not fetched from ${settings.url}: ` +
        `${error.message}. ` +
        (kept ? "The logo saved earlier is kept." : settings.without) +
        " npm run build tries again.",
    );
  }
}

/**
 * Fetches the logos of the coin and of the staking token, and saves them.
 *
 * @param overrides - The folder of the overrides; `null` for the usual
 *   one.
 */
async function saveLogos(overrides: string | null): Promise<void> {
  const read = configReader(overrides);
  const settings = loadLogoSettings(loadStakingSettings(read).mint, read);
  await saveLogo({
    ...settings,
    name: "the coin's logo",
    file: "token-logo.png",
    without: `The app writes ${settings.text} in front of each amount instead.`,
  });
  await saveLogo({
    ...settings,
    url: settings.stakingTokenUrl,
    name: "the staking token's logo",
    file: "staking-token-logo.png",
    without: "The app then shows the amounts of that token without a logo.",
  });
}

try {
  await buildCommand({
    checkConfig: checkConfigTree,
    cameBuilt: () => cameBuilt(fileURLToPath(PROJECT), existsSync),
    buildPage,
    buildLauncher,
    saveLogos,
    log: writeLine,
  }).parseAsync(process.argv);
} catch (error) {
  if (!(error instanceof ConfigBrokenError)) {
    throw error;
  }
  writeLine(`[build] ${error.message}`);
  process.exitCode = 1;
}
