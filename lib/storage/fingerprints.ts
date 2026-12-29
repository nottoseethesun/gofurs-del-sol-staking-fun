/**
 * The name of a file that a page names: its plain name, with a
 * fingerprint of its content in it. The source of a page names
 * `styles.css`. The build writes that file as
 * `styles-3f2a9c1de4b5a697.css`, and has the page name it so
 * (`scripts/build-page/write-client.ts`). The server gives it out under
 * the same name (`lib/http/page-files.ts`).
 *
 * So the file has one name, on the disk and in its address. Whatever
 * keeps a copy of it can go by that name for good: a browser, a cache in
 * front of the app, or a web server that takes the file from the disk
 * itself. A file that an update or a build changes has another name, so
 * none of them can take it for the old one. A file that stays the same
 * keeps its name, and is not loaded again.
 *
 * **The pages have no fingerprint.** People open them, and link to them,
 * by their plain addresses. A browser keeps no copy of a page: it asks
 * each time, and gets a page that names the files as they are now.
 *
 * **Nor has a file that is not the app's own**, such as a token's logo,
 * which an install fetches from elsewhere. It has its plain name on the
 * disk. The server puts a fingerprint into its address alone.
 *
 * @module
 */
import { createHash } from "node:crypto";

/** How many characters of the hash a fingerprint has. */
const LENGTH = 16;

/** What a fingerprint is written with. */
const HEXADECIMAL = /^[0-9a-f]+$/;

/**
 * Takes a plain name apart, where a fingerprint belongs.
 *
 * @param plain - The name, such as `styles.css`.
 * @returns What stands before its type, and the type with its dot.
 */
function partsOf(plain: string): readonly [string, string] {
  const dot = plain.lastIndexOf(".");
  const end = dot === -1 ? plain.length : dot;
  return [plain.slice(0, end), plain.slice(end)];
}

/**
 * Puts the fingerprint of a file's content into its name.
 *
 * @param plain - The plain name.
 * @param content - What the file holds.
 * @returns The name, with the fingerprint in front of the type.
 */
export function fingerprintedName(plain: string, content: Uint8Array): string {
  const hash = createHash("sha256").update(content).digest("hex");
  const [stem, type] = partsOf(plain);
  return `${stem}-${hash.slice(0, LENGTH)}${type}`;
}

/**
 * Tells whether a name is a file's plain one with a fingerprint in it,
 * of whatever content.
 *
 * @param name - The name, such as one that a folder has.
 * @param plain - The file's plain name.
 * @returns `true` when it is.
 */
export function isFingerprinted(name: string, plain: string): boolean {
  const [stem, type] = partsOf(plain);
  const fingerprint = name.slice(stem.length + 1, name.length - type.length);
  return (
    name === `${stem}-${fingerprint}${type}` &&
    fingerprint.length === LENGTH &&
    HEXADECIMAL.test(fingerprint)
  );
}
