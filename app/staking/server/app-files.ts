/**
 * The page's files: where each one is, and the address the browser
 * asks for it by. The map is fixed, so no path ever comes from a
 * request.
 *
 * The page itself and its script are built (`npm run build`) into
 * `app/staking/dist/`. The build saves the coin's logo there too, when
 * it can fetch it; the file may be missing, and a request for it then
 * gets a 404. The User Manual and the Disclosure are whole
 * pages of their own. They are served as they are written, and
 * published the same way on the project's website
 * (`scripts/build-pages-site/`).
 *
 * @module
 */
import type { PageFile } from "../../../lib/http/page-handler.ts";
import { pageFiles, type PageFiles } from "../../../lib/http/page-files.ts";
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
} as const;

/** The address the page asks for the coin's saved logo by. */
export const TOKEN_LOGO_ADDRESS = "/token-logo.png";

/** One of the page's files, by name. */
export type UiFile = keyof typeof UI_FILES;

/** The address each file is asked for by. */
export const SERVED: ReadonlyMap<string, PageFile> = new Map<string, PageFile>([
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
  ["/favicon.ico", { file: "favicon.ico", type: "image/x-icon" }],
  [
    "/apple-touch-icon.png",
    { file: "apple-touch-icon.png", type: "image/png" },
  ],
  [TOKEN_LOGO_ADDRESS, { file: "token-logo.png", type: "image/png" }],
]);

/**
 * Opens the page's files.
 *
 * @returns Reads a file by name, and says whether the page is built.
 */
export function appFiles(): PageFiles<UiFile> {
  return pageFiles(UI_FILES, "app.js");
}

/**
 * Reads the coin's saved logo.
 *
 * @returns Its bytes, or `null` when the build saved none.
 */
export async function readSavedLogo(): Promise<Uint8Array | null> {
  return readIfPresent(UI_FILES["token-logo.png"]);
}
