/**
 * The site GitHub Pages serves: the User Manual and the Disclosure,
 * from the same files the app serves, with the stylesheet and the icon
 * files they name; and the Gallery, a page of screenshots of the app,
 * which the site alone has.
 *
 * The pages link to each other, to their stylesheet and to the
 * screenshots by plain names, so they work unchanged from any folder of
 * any host. The manual is also the site's first page, `index.html`, so
 * the site's own address shows it.
 *
 * Nothing here touches a disk: `index.ts` gives {@link buildSite} its
 * reader and writer.
 *
 * @module
 */

/** One file of the site. */
export interface SiteFile {
  /** Where it is, from the project's folder. */
  readonly from: string;
  /** Its name in the site. */
  readonly to: string;
}

/** The folder of the files that the app serves too. */
const UI = "app/staking/ui";

/** The Gallery's screenshots, in the order it shows them. */
const SCREENSHOTS: ReadonlyArray<string> = [
  "top_wallet-connected_0.jpg",
  "your-stakes_1.jpg",
  "your-stakes-over-time_2.jpg",
  "top_wallet-not-connected_3.jpg",
  "what-a-stake-would-be_4.jpg",
  "tx-and-staking-pool_5.jpg",
  "stats-and-lock-ups_6.jpg",
  "stakes-by-month_7.jpg",
  "stakers-by-size_8.jpg",
  "weight-and-activity_9.jpg",
  "open-stakes-over-time_10.jpg",
  "largest-holders_11.jpg",
  "holders-share-of-pool_12.jpg",
  "largest-stakers_13.jpg",
];

/** The site's files. */
export const SITE_FILES: ReadonlyArray<SiteFile> = [
  { from: `${UI}/user-manual.html`, to: "index.html" },
  { from: `${UI}/user-manual.html`, to: "user-manual.html" },
  { from: `${UI}/disclosure.html`, to: "disclosure.html" },
  { from: `${UI}/styles.css`, to: "styles.css" },
  { from: `${UI}/favicon.svg`, to: "favicon.svg" },
  { from: `${UI}/favicon.ico`, to: "favicon.ico" },
  { from: `${UI}/apple-touch-icon.png`, to: "apple-touch-icon.png" },
  { from: "scripts/build-pages-site/gallery.html", to: "gallery.html" },
  ...SCREENSHOTS.map((name) => ({
    from: `assets/images/gallery/${name}`,
    to: `gallery/${name}`,
  })),
];

/** How the builder reaches the disk. */
export interface SiteDisk {
  /** Reads a file of the project; `null` when it is missing. */
  readonly read: (from: string) => Promise<Uint8Array | null>;
  /** Writes a file of the site. */
  readonly write: (to: string, content: Uint8Array) => Promise<void>;
}

/**
 * A site that cannot be built: one of its files is missing, or a page
 * names a file the site does not hold.
 */
export class BrokenSiteError extends Error {
  override readonly name: string = "BrokenSiteError";
}

/** An `href` or `src` attribute, and its value. */
const LINK = /\b(?:href|src)="([^"]*)"/g;

/** A link to another site: it begins with a scheme, or with `//`. */
const ELSEWHERE = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i;

/**
 * The files of the site that a page links to.
 *
 * @param html - The page.
 * @returns Each file a link names, once, in the page's order: the part
 *   before any `#` or `?`. Links to other sites, and links to a place
 *   in the page itself, are left out.
 */
export function localLinks(html: string): Array<string> {
  const files = new Set<string>();
  for (const [, value = ""] of html.matchAll(LINK)) {
    const file = value.split(/[#?]/, 1)[0] ?? "";
    if (file !== "" && !ELSEWHERE.test(value)) {
      files.add(file);
    }
  }
  return [...files];
}

/**
 * Reads each of the site's source files once.
 *
 * @param disk - The reader.
 * @param files - The site's files.
 * @returns Each source file's bytes, by its name.
 * @throws {BrokenSiteError} When a source file is missing.
 */
async function readSources(
  disk: SiteDisk,
  files: ReadonlyArray<SiteFile>,
): Promise<Map<string, Uint8Array>> {
  const contents = new Map<string, Uint8Array>();
  for (const { from } of files) {
    if (!contents.has(from)) {
      const content = await disk.read(from);
      if (content === null) {
        throw new BrokenSiteError(`${from} is missing, and the site needs it`);
      }
      contents.set(from, content);
    }
  }
  return contents;
}

/**
 * Copies the site's files, and checks first that every file a page
 * links to is among them.
 *
 * @param disk - The reader and the writer.
 * @param files - The site's files.
 * @returns Each file written, with its size in bytes, in order.
 * @throws {BrokenSiteError} When a source file is missing, or a page
 *   links to a file the site does not hold. Nothing is written then.
 */
export async function buildSite(
  disk: SiteDisk,
  files: ReadonlyArray<SiteFile> = SITE_FILES,
): Promise<Array<{ readonly to: string; readonly bytes: number }>> {
  const held = new Set(files.map((file) => file.to));
  const contents = await readSources(disk, files);
  for (const [from, content] of contents) {
    const missing = from.endsWith(".html")
      ? localLinks(new TextDecoder().decode(content)).filter(
          (file) => !held.has(file),
        )
      : [];
    if (missing.length > 0) {
      throw new BrokenSiteError(
        `${from} links to ${missing.join(", ")}, which the site ` +
          "does not hold: add it to SITE_FILES, or change the link",
      );
    }
  }
  const written: Array<{ readonly to: string; readonly bytes: number }> = [];
  for (const { from, to } of files) {
    const content = contents.get(from) ?? new Uint8Array();
    await disk.write(to, content);
    written.push({ to, bytes: content.length });
  }
  return written;
}
