/**
 * The client's files, and the address that a page names each by. The list
 * is fixed, so no path ever comes from a request.
 *
 * The build (`npm run build`) writes them all into `app/staking/dist/`:
 * the client's HTML, its script, the User Manual, the Disclosure, the
 * stylesheet and the icon's files. Each of them but the pages has a
 * fingerprint of its content in its name, there and in its address, and a
 * browser keeps it for good (`lib/storage/fingerprints.ts`). Each file is
 * read as the app starts, and again only when `npm run build-and-start`
 * has built them anew (`lib/http/page-files.ts`).
 *
 * An install saves the logos of the two tokens there too, when it can
 * fetch them. They are not the app's own files, and have plain names
 * there. The fingerprint is in their addresses alone. They are read once,
 * as the app starts.
 *
 * The build puts the client's settings into its HTML
 * (`lib/config/settings-block.ts`). The app may run with others: an
 * override changed since, or a folder of them named at the start. So
 * the HTML is served with the settings this run of the app loaded.
 *
 * @module
 */
import type { ClientSettings } from "../../../lib/config/client-settings.ts";
import { withSettings } from "../../../lib/config/settings-block.ts";
import { messageOf } from "../../../lib/error-message.ts";
import { pageFiles, type PageFiles } from "../../../lib/http/page-files.ts";
import type { PageFile } from "../../../lib/http/page-handler.ts";
import type { Log } from "../../../lib/log/log.ts";

/** The folder that the build writes the files in. */
export const BUILT_FOLDER = new URL("../dist/", import.meta.url);

/** The plain address of the coin's saved logo. */
export const TOKEN_LOGO_ADDRESS = "/token-logo.png";

/** The plain address of the staking token's saved logo. */
export const STAKING_LOGO_ADDRESS = "/staking-token-logo.png";

/** Each file, by its plain address: the one a page's source names it by. */
export const LISTED: ReadonlyMap<string, PageFile> = new Map<string, PageFile>([
  ["/", { file: "index.html", type: "text/html; charset=utf-8", page: true }],
  [
    "/user-manual.html",
    { file: "user-manual.html", type: "text/html; charset=utf-8", page: true },
  ],
  [
    "/disclosure.html",
    { file: "disclosure.html", type: "text/html; charset=utf-8", page: true },
  ],
  ["/app.js", { file: "app.js", type: "text/javascript; charset=utf-8" }],
  ["/styles.css", { file: "styles.css", type: "text/css; charset=utf-8" }],
  ["/favicon.svg", { file: "favicon.svg", type: "image/svg+xml" }],
  /*- A browser asks for this one by itself when what a tab shows names
      no icon, as an image does. */
  [
    "/favicon.ico",
    { file: "favicon.ico", type: "image/x-icon", unnamed: true },
  ],
  [
    "/apple-touch-icon.png",
    { file: "apple-touch-icon.png", type: "image/png" },
  ],
  [
    TOKEN_LOGO_ADDRESS,
    { file: "token-logo.png", type: "image/png", fetched: true },
  ],
  [
    STAKING_LOGO_ADDRESS,
    { file: "staking-token-logo.png", type: "image/png", fetched: true },
  ],
]);

/**
 * Opens the client's files.
 *
 * @param client - The settings the client starts with.
 * @param folder - The folder they are in; the build's own when omitted.
 * @returns The files, each at the address it is served at, with those
 *   settings in the client's HTML.
 */
export async function appFiles(
  client: ClientSettings,
  folder: URL = BUILT_FOLDER,
): Promise<PageFiles> {
  return pageFiles(folder, LISTED, (page, html) =>
    page === "index.html" ? withSettings(html, client) : html,
  );
}

/**
 * Gives a token's saved logo.
 *
 * @param files - The client's files.
 * @param address - The logo's plain address.
 * @returns Its bytes, or `null` when none is saved.
 * @throws When it is saved, and could not be read.
 */
export async function savedLogo(
  files: PageFiles,
  address: string,
): Promise<Uint8Array | null> {
  const saved = files.served.get(files.addressOf(address));
  return saved === undefined ? null : files.read(saved.file);
}

/**
 * Takes over a new build of the client while the app runs, and says so. A
 * build that cannot be taken over changes nothing.
 *
 * @param files - The client's files.
 * @param log - The app's log.
 */
export async function takeNewBuild(files: PageFiles, log: Log): Promise<void> {
  const goesOn = "The app goes on with the build that it has.";
  try {
    if (await files.readAgain()) {
      log.info(
        "[staking] the page was built again: load it again in your browser " +
          "to see the change",
      );
    } else {
      log.warn(`[staking] the new build of the page is not whole. ${goesOn}`);
    }
  } catch (error) {
    log.warn(
      "[staking] the new build of the page could not be read: " +
        `${messageOf(error)}. ${goesOn}`,
    );
  }
}
