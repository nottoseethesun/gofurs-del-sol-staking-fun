/**
 * What the built client is made of: the pages, put together, and every
 * file that a page names. Which files those are is the server's own list
 * (`app/staking/server/app-files.ts`). So the build makes what the server
 * gives out, and nothing else.
 *
 * Two files of that list are left out here, the tokens' logos: only an
 * install and `npm run build` fetch them, and the build saves them by
 * itself.
 *
 * This module reads and writes nothing. The build hands it what reads a
 * source and what bundles the script (`build-client.ts`), and has the parts
 * written afterwards (`write-client.ts`).
 *
 * @module
 */
import { LISTED } from "../../app/staking/server/app-files.ts";
import type { ClientSettings } from "../../lib/config/client-settings.ts";
import { withSettings } from "../../lib/config/settings-block.ts";
import { includesOf, withIncludes } from "./assemble.ts";

/** The plain address of the client's own HTML. */
const CLIENT_ADDRESS = "/";

/** The plain address of the client's script, which is bundled. */
const SCRIPT_ADDRESS = "/app.js";

/** Where the parts of the client come from. */
export interface ClientSource {
  /**
   * Reads a file as it is written in `app/staking/ui/`.
   *
   * @param file - Its name.
   * @returns Its bytes.
   */
  readonly read: (file: string) => Promise<Uint8Array>;
  /**
   * Bundles the client's script.
   *
   * @returns The bundle.
   */
  readonly script: () => Promise<Uint8Array>;
  /** The settings that the client starts with. */
  readonly settings: ClientSettings;
}

/**
 * Lists the files that {@link clientParts} reads as they are written, which
 * is all but the script. A change to one of them changes the client.
 *
 * @returns Each file's name in `app/staking/ui/`.
 */
export function plainSources(): ReadonlyArray<string> {
  return [...LISTED]
    .filter(
      ([address, { fetched }]) =>
        address !== SCRIPT_ADDRESS && fetched !== true,
    )
    .map(([, { file }]) => file);
}

/** What the built client is made of. */
export interface ClientParts {
  /** What each file that a page names holds, by its plain name. */
  readonly files: ReadonlyMap<string, Uint8Array>;
  /**
   * Each page's HTML, by its name. It names the files by their plain
   * names.
   */
  readonly pages: ReadonlyMap<string, string>;
}

/**
 * Puts a page together from its source and the parts that it names.
 *
 * @param page - The page's name.
 * @param read - Reads a file of the source.
 * @returns The HTML.
 */
async function assembled(
  page: string,
  read: ClientSource["read"],
): Promise<string> {
  const textOf = async (file: string): Promise<string> =>
    new TextDecoder().decode(await read(file));
  const source = await textOf(page);
  const sources = new Map<string, string>();
  for (const { file } of includesOf(source)) {
    if (!sources.has(file)) {
      sources.set(file, await textOf(file));
    }
  }
  return withIncludes(source, sources);
}

/**
 * Gathers what the client is made of.
 *
 * @param source - Where each part comes from.
 * @returns The parts.
 */
export async function clientParts(source: ClientSource): Promise<ClientParts> {
  const { read, script, settings } = source;
  const files = new Map<string, Uint8Array>();
  const pages = new Map<string, string>();
  for (const [address, { file, page, fetched }] of LISTED) {
    if (address === CLIENT_ADDRESS) {
      pages.set(file, withSettings(await assembled(file, read), settings));
    } else if (page === true) {
      pages.set(file, await assembled(file, read));
    } else if (address === SCRIPT_ADDRESS) {
      files.set(file, await script());
    } else if (fetched !== true) {
      files.set(file, await read(file));
    }
  }
  return { files, pages };
}
