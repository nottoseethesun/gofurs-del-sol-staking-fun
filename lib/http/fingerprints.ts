/**
 * The address that each file of a page is served at: its plain one, with
 * a fingerprint of its content in the name. A page names `/styles.css`,
 * and the app serves it as `/styles-3f2a9c1de4b5a697.css`.
 *
 * So a browser can keep the file for good, and never ask for it again. A
 * file that an update or a build changes has another address, which no
 * browser has a copy of. A file that stays the same keeps its address,
 * and is not loaded again.
 *
 * - **The pages have no fingerprint.** People open them, and link to
 *   them, by their plain addresses. A browser keeps no copy of a page: it
 *   asks each time, and gets a page that names the files as they are now.
 * - **The app does it as it starts**, from the very bytes that it serves.
 *   No step of a build has to, and no file on the disk has a fingerprint
 *   in its name.
 * - **A plain address is not served.** So a file that is named past this
 *   module is missing at once, and not only once an update has changed
 *   it.
 *
 * @module
 */
import { createHash } from "node:crypto";
import type { PageFiles } from "./page-files.ts";
import type { PageFile } from "./page-handler.ts";

/** How many characters of the hash a fingerprint has. */
const LENGTH = 16;

/** Where an HTML file names another file, with no query and no fragment. */
const NAMED = /\b(href|src)="([^"?#]+)"/g;

/** A stand-in for the server's own origin, to resolve an address by. */
const ORIGIN = "http://app.invalid";

/** A page's files, each at the address it is served at. */
export interface FingerprintedFiles<
  Name extends string,
> extends PageFiles<Name> {
  /** The files, by the address that each is served at. */
  readonly served: ReadonlyMap<string, PageFile<Name>>;
  /**
   * Says where a file is served.
   *
   * @param address - Its plain address, such as `/styles.css`.
   * @returns The address with the fingerprint; the plain one of a page,
   *   and of a file that could not be read.
   */
  readonly addressOf: (address: string) => string;
}

/**
 * Puts the fingerprint of a file's content into its address.
 *
 * @param address - The plain address.
 * @param content - What the file holds.
 * @returns The address, with the fingerprint in front of the type.
 */
function withFingerprint(address: string, content: Uint8Array): string {
  const hash = createHash("sha256").update(content).digest("hex");
  const dot = address.lastIndexOf(".");
  const end = dot === -1 ? address.length : dot;
  return `${address.slice(0, end)}-${hash.slice(0, LENGTH)}${address.slice(end)}`;
}

/**
 * Has a page name each file by the address it is served at.
 *
 * @param html - The page.
 * @param at - The page's own address, which its relative ones go by.
 * @param addresses - Where each file is served, by its plain address.
 * @returns The page. An address that is none of the files' stays as it
 *   is, such as that of another page or of another site.
 */
function withAddresses(
  html: string,
  at: string,
  addresses: ReadonlyMap<string, string>,
): string {
  const page = new URL(at, ORIGIN);
  return html.replace(NAMED, (whole, attribute: string, named: string) => {
    const url = URL.parse(named, page);
    const served =
      url?.origin === page.origin ? addresses.get(url.pathname) : undefined;
    return served === undefined ? whole : `${attribute}="${served}"`;
  });
}

/**
 * Works out the address that each of a page's files is served at, and has
 * the pages name the files by it.
 *
 * @param files - What reads the files.
 * @param listed - The files, by their plain addresses.
 * @param finish - What else a page needs before it is served: takes its
 *   name and its HTML, and gives the HTML.
 * @returns The files, as they are served.
 */
export async function fingerprinted<Name extends string>(
  files: PageFiles<Name>,
  listed: ReadonlyMap<string, PageFile<Name>>,
  finish: (name: Name, html: string) => string,
): Promise<FingerprintedFiles<Name>> {
  const addresses = new Map<string, string>();
  const served = new Map<string, PageFile<Name>>();
  const pages = new Map<Name, Promise<Uint8Array<ArrayBuffer>>>();
  for (const [address, listing] of listed) {
    /*- Whoever asks for a file that cannot be read is told so. */
    const content =
      listing.page === true
        ? null
        : await files.read(listing.file).catch(() => null);
    if (content !== null) {
      const at = withFingerprint(address, content);
      addresses.set(address, at);
      served.set(at, { ...listing, kept: true });
    }
    if (content === null || listing.unnamed === true) {
      served.set(address, listing);
    }
  }
  for (const [address, { file, page }] of listed) {
    if (page === true) {
      const bytes = files.read(file).then((content) => {
        const html = new TextDecoder().decode(content);
        return new TextEncoder().encode(
          finish(file, withAddresses(html, address, addresses)),
        );
      });
      /*- Whoever asks for the page is told that it failed. */
      bytes.catch(() => undefined);
      pages.set(file, bytes);
    }
  }
  return {
    isBuilt: files.isBuilt,
    read: async (name) => pages.get(name) ?? files.read(name),
    served,
    addressOf: (address) => addresses.get(address) ?? address,
  };
}
