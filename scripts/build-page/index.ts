/**
 * Entry point for `npm run build`, `npm run build:page`, the build npm
 * runs when it installs the app, and the one it runs before it packs
 * the app. It wires the command (`cli.ts`) to the check of every JSON
 * file under `config/` (`lib/config/file-schemas.ts`), to esbuild, to
 * the client's assembly (`assemble.ts`) and to the fetch of the coin's
 * logo (`lib/token-logo/fetch-logo.ts`).
 *
 * The client's script, `app/staking/ui/main.ts`, is bundled with the
 * code it imports into one ES module. The client's HTML is assembled
 * from `index.html` and the parts it names, and holds the settings that
 * the files under `config/` give the client
 * (`lib/config/client-settings.ts`). The coin's logo is fetched and
 * checked. Before a pack, the installed command,
 * `app/staking/launcher/index.ts`, is bundled too. Each goes into
 * `app/staking/dist/`, written beside its place and then renamed into
 * it (`lib/storage/build-file.ts`). So an app that serves the client
 * meanwhile reads the old file or the new one, never half of one.
 *
 * Paths are from this file, so the build is the same from any working
 * directory. It runs to completion, and a rerun writes each file
 * again. So Ctrl+C keeps Node's default.
 *
 * @module
 */
import { readFile } from "node:fs/promises";
import { relative } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { loadClientSettings } from "../../lib/config/client-settings.ts";
import { checkConfigTree } from "../../lib/config/file-schemas.ts";
import { loadLogoSettings } from "../../lib/config/logo-settings.ts";
import { configReader } from "../../lib/config/read-config.ts";
import { withSettings } from "../../lib/config/settings-block.ts";
import { loadStakingSettings } from "../../lib/config/staking-settings.ts";
import { writeLine } from "../../lib/log/log-line.ts";
import { readIfPresent, writeBuilt } from "../../lib/storage/build-file.ts";
import { LogoError, fetchLogo } from "../../lib/token-logo/fetch-logo.ts";
import { pngSize } from "../../lib/token-logo/png.ts";
import { includesOf, withIncludes } from "./assemble.ts";
import { ConfigBrokenError, buildCommand } from "./cli.ts";

/** The project's folder. */
const PROJECT = new URL("../../", import.meta.url);

/** Where the client is written. */
const UI = new URL("app/staking/ui/", PROJECT);

/** Where the build's files go. */
const DIST = new URL("app/staking/dist/", PROJECT);

/** The source of the command that npm installs. */
const LAUNCHER = new URL("app/staking/launcher/index.ts", PROJECT);

/** The line that makes the bundled command a program Node runs. */
const RUN_WITH_NODE = "#!/usr/bin/env node";

/**
 * Names a file as the log shows it: from the project's folder.
 *
 * @param file - The file.
 * @returns Its path, such as `app/staking/dist/main.js`.
 */
function shown(file: URL): string {
  return relative(fileURLToPath(PROJECT), fileURLToPath(file));
}

/**
 * Says a size as the log shows it.
 *
 * @param bytes - How many bytes.
 * @returns Such as `412.3 kB`.
 */
function kilobytes(bytes: number): string {
  return `${(bytes / 1024).toFixed(1)} kB`;
}

/**
 * Bundles the client's script, and assembles its HTML with the settings
 * the client starts with.
 *
 * @param overrides - The folder of the overrides; `null` for the usual
 *   one.
 */
async function buildPage(overrides: string | null): Promise<void> {
  const result = await build({
    entryPoints: [fileURLToPath(new URL("main.ts", UI))],
    bundle: true,
    format: "esm",
    target: "es2023",
    write: false,
    logLevel: "warning",
  });
  const [bundle] = result.outputFiles;
  if (bundle === undefined) {
    throw new Error("esbuild gave no bundle");
  }
  const script = new URL("main.js", DIST);
  await writeBuilt(script, bundle.contents);
  writeLine(`[build] ${shown(script)} ${kilobytes(bundle.contents.length)}`);

  const source = await readFile(new URL("index.html", UI), "utf8");
  const sources = new Map<string, string>();
  for (const { file } of includesOf(source)) {
    if (!sources.has(file)) {
      sources.set(file, await readFile(new URL(file, UI), "utf8"));
    }
  }
  const page = new URL("index.html", DIST);
  const html = withSettings(
    withIncludes(source, sources),
    loadClientSettings(configReader(overrides)),
  );
  await writeBuilt(page, html);
  writeLine(`[build] ${shown(page)} ${kilobytes(Buffer.byteLength(html))}`);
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
  const command = new URL("launcher.js", DIST);
  await writeBuilt(command, bundle.contents, "program");
  writeLine(`[build] ${shown(command)} ${kilobytes(bundle.contents.length)}`);
}

/**
 * Fetches the coin's logo and saves it beside the page. A failure is
 * said in the log, and a logo saved earlier is kept.
 *
 * @param overrides - The folder of the overrides; `null` for the usual
 *   one.
 */
async function saveLogo(overrides: string | null): Promise<void> {
  const read = configReader(overrides);
  const settings = loadLogoSettings(loadStakingSettings(read).mint, read);
  const saved = new URL("token-logo.png", DIST);
  try {
    const bytes = await fetchLogo(settings);
    await writeBuilt(saved, bytes);
    const size = pngSize(bytes);
    writeLine(
      `[build] ${shown(saved)} ${kilobytes(bytes.length)}, ` +
        `${size?.width ?? 0} by ${size?.height ?? 0} pixels, from ` +
        settings.url,
    );
  } catch (error) {
    if (!(error instanceof LogoError)) {
      throw error;
    }
    const kept = (await readIfPresent(saved)) !== null;
    writeLine(
      `[build] the coin's logo was not fetched from ${settings.url}: ` +
        `${error.message}. ` +
        (kept
          ? "The logo saved earlier is kept."
          : `The page writes ${settings.text} in front of each amount ` +
            "instead.") +
        " npm run build tries again.",
    );
  }
}

try {
  await buildCommand({
    checkConfig: checkConfigTree,
    buildPage,
    buildLauncher,
    saveLogo,
    log: writeLine,
  }).parseAsync(process.argv);
} catch (error) {
  if (!(error instanceof ConfigBrokenError)) {
    throw error;
  }
  writeLine(`[build] ${error.message}`);
  process.exitCode = 1;
}
