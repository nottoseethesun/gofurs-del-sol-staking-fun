/**
 * Writes the built client into the folder that the server reads it from:
 * each file that a page names under a name with a fingerprint of its
 * content (`lib/storage/fingerprints.ts`), and the pages, which name the
 * files so.
 *
 * The files are written first, then the pages, and only then is what an
 * earlier build left removed. So a build that is cut short at any moment
 * leaves no page that names a file which is not there. Two builds of
 * different sources at the same time can leave one, since each removes
 * the other's files. The app then says at its start that it is not built
 * (`lib/http/page-files.ts`).
 *
 * @module
 */
import {
  namesIn,
  readIfPresent,
  removeEarlier,
  writeBuilt,
  writeFingerprinted,
} from "../../lib/storage/build-file.ts";
import type { ClientParts } from "./client-parts.ts";

/** Where a page names a file that is beside it. */
const NAMED = /\b(href|src)="(\/?)([^"/?#]+)"/g;

/** One file that was written, for the log. */
export interface WrittenFile {
  /** Its name in the folder. */
  readonly name: string;
  /** How many bytes it has. */
  readonly bytes: number;
  /** Whether the folder had none by that name, or one that held other bytes. */
  readonly isNew: boolean;
}

/**
 * Has a page name each file by the name it was written under.
 *
 * @param html - The page, which names the files by their plain names:
 *   `styles.css`, or `/styles.css`.
 * @param names - Each file's name with its fingerprint, by the plain one.
 * @returns The page. Any other address in it stays as it is, such as that
 *   of another page or of another site.
 */
export function withFileNames(
  html: string,
  names: ReadonlyMap<string, string>,
): string {
  return html.replace(
    NAMED,
    (whole, attribute: string, slash: string, plain: string) => {
      const name = names.get(plain);
      return name === undefined ? whole : `${attribute}="${slash}${name}"`;
    },
  );
}

/**
 * Writes the client.
 *
 * @param folder - The folder it goes into.
 * @param parts - What it is made of.
 * @returns What was written, in order.
 */
export async function writeClient(
  folder: URL,
  { files, pages }: ClientParts,
): Promise<ReadonlyArray<WrittenFile>> {
  const written: Array<WrittenFile> = [];
  const names = new Map<string, string>();
  const before = await namesIn(folder);
  for (const [plain, content] of files) {
    const name = await writeFingerprinted(folder, plain, content);
    names.set(plain, name);
    const isNew = !before.includes(name);
    written.push({ name, bytes: content.length, isNew });
  }
  for (const [name, source] of pages) {
    const html = new TextEncoder().encode(withFileNames(source, names));
    const page = new URL(name, folder);
    const earlier = await readIfPresent(page);
    const isNew = earlier === null || Buffer.compare(earlier, html) !== 0;
    await writeBuilt(page, html);
    written.push({ name, bytes: html.length, isNew });
  }
  for (const [plain, name] of names) {
    await removeEarlier(folder, plain, name);
  }
  return written;
}
