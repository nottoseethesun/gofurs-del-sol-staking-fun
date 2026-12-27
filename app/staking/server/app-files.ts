/**
 * The client's files: where each one is, and the address that a page
 * names it by. The map is fixed, so no path ever comes from a request.
 *
 * Each file but the pages is served at that address with a fingerprint of
 * its content in it, and a browser keeps it for good
 * (`lib/http/fingerprints.ts`).
 *
 * The client's HTML and its script are built (`npm run build`) into
 * `app/staking/dist/`. The build saves the logos of the two tokens there
 * too, when it can fetch them. Such a file may be missing, and a request
 * for it then gets a 404. The User Manual and the Disclosure are whole
 * documents of their own. They need no build, and are published on the
 * project's website too (`scripts/build-pages-site/`). Each file is read
 * once, as the app starts (`lib/http/page-files.ts`).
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
import {
  fingerprinted,
  type FingerprintedFiles,
} from "../../../lib/http/fingerprints.ts";
import type { PageFile } from "../../../lib/http/page-handler.ts";
import { pageFiles } from "../../../lib/http/page-files.ts";
import { readIfPresent } from "../../../lib/storage/build-file.ts";

/** Where each file is. */
const UI_FILES = {
  "index.html": new URL("../dist/index.html", import.meta.url),
  "app.js": new URL("../dist/main.js", import.meta.url),
  "styles.css": new URL("../ui/styles.css", import.meta.url),
  "user-manual.html": new URL("../ui/user-manual.html", import.meta.url),
  "disclosure.html": new URL("../ui/disclosure.html", import.meta.url),
  "favicon.svg": new URL("../ui/favicon.svg", import.meta.url),
  "favicon.ico": new URL("../ui/favicon.ico", import.meta.url),
  "apple-touch-icon.png": new URL(
    "../ui/apple-touch-icon.png",
    import.meta.url,
  ),
  "token-logo.png": new URL("../dist/token-logo.png", import.meta.url),
  "staking-token-logo.png": new URL(
    "../dist/staking-token-logo.png",
    import.meta.url,
  ),
} as const;

/** The plain address of the coin's saved logo. */
export const TOKEN_LOGO_ADDRESS = "/token-logo.png";

/** The plain address of the staking token's saved logo. */
export const STAKING_LOGO_ADDRESS = "/staking-token-logo.png";

/** One of the page's files, by name. */
export type UiFile = keyof typeof UI_FILES;

/** Each file, by its plain address: the one a page names it by. */
export const LISTED: ReadonlyMap<string, PageFile<UiFile>> = new Map<
  string,
  PageFile<UiFile>
>([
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
  [TOKEN_LOGO_ADDRESS, { file: "token-logo.png", type: "image/png" }],
  [STAKING_LOGO_ADDRESS, { file: "staking-token-logo.png", type: "image/png" }],
]);

/**
 * Opens the client's files.
 *
 * @param client - The settings the client starts with.
 * @returns The files, each at the address it is served at, with those
 *   settings in the client's HTML.
 */
export async function appFiles(
  client: ClientSettings,
): Promise<FingerprintedFiles<UiFile>> {
  return fingerprinted(pageFiles(UI_FILES, "app.js"), LISTED, (name, html) =>
    name === "index.html" ? withSettings(html, client) : html,
  );
}

/**
 * Reads a token's saved logo.
 *
 * @param file - The coin's logo, or the staking token's.
 * @returns Its bytes, or `null` when the build saved none.
 */
export async function readSavedLogo(
  file: "token-logo.png" | "staking-token-logo.png",
): Promise<Uint8Array | null> {
  return readIfPresent(UI_FILES[file]);
}
