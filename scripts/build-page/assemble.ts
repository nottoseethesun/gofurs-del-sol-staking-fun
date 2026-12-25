/**
 * Assembles the app's page from its parts, so that each text is
 * written once.
 *
 * The Disclosure and the User Manual are whole pages of their own
 * (`app/staking/ui/disclosure.html`, `app/staking/ui/user-manual.html`).
 * The app's page shows parts of them too: the Disclosure in the dialog
 * that opens with the app, the manual's short explanations behind each
 * circled "i", and the manual's notice on how far to rely on them. A
 * part that is shown twice is marked in the file that holds it:
 *
 *     <!-- gofurs:region disclosure -->
 *     …
 *     <!-- gofurs:end disclosure -->
 *
 * The app's page names the part where it belongs:
 *
 *     <!-- gofurs:include disclosure.html#disclosure -->
 *
 * The build puts the one in place of the other. Nothing here reads a
 * file: the caller reads them, so tests pass texts of their own.
 *
 * @module
 */

/** Why a page could not be assembled. */
export class AssembleError extends Error {
  override readonly name = "AssembleError";
}

/** One part a page names: the file that holds it, and its name. */
export interface Include {
  /** The file, beside the page. */
  readonly file: string;
  /** The region's name in that file. */
  readonly region: string;
}

/** A page's mark for a part that belongs in it. */
const INCLUDE = /<!-- gofurs:include ([a-z0-9][a-z0-9.-]*)#([a-z0-9-]+) -->/g;

/** Any mark that begins like an include, well formed or not. */
const INCLUDE_LIKE = /<!--\s*gofurs:include\b[^>]*-->/g;

/**
 * Lists the parts a page names.
 *
 * @param html - The page.
 * @returns Each part, in the page's order.
 * @throws {AssembleError} When a mark is not written as this module
 *   reads it.
 */
export function includesOf(html: string): ReadonlyArray<Include> {
  const found = [...html.matchAll(INCLUDE)].map((match) => ({
    file: String(match[1]),
    region: String(match[2]),
  }));
  const like = html.match(INCLUDE_LIKE) ?? [];
  if (like.length !== found.length) {
    throw new AssembleError(
      "an include mark is not written as " +
        "<!-- gofurs:include file.html#region -->",
    );
  }
  return found;
}

/**
 * Takes a marked region out of a file's text.
 *
 * @param html - The file's text.
 * @param name - The region's name.
 * @param file - The file's name, for a message.
 * @returns What stands between the region's two marks.
 * @throws {AssembleError} When the file does not hold the region
 *   exactly once.
 */
export function regionOf(html: string, name: string, file: string): string {
  const open = `<!-- gofurs:region ${name} -->`;
  const close = `<!-- gofurs:end ${name} -->`;
  const start = html.indexOf(open);
  const end = html.indexOf(close);
  if (start === -1 || end < start) {
    throw new AssembleError(
      `${file} does not hold the region "${name}", from ${open} to ${close}`,
    );
  }
  if (
    html.indexOf(open, start + open.length) !== -1 ||
    html.indexOf(close, end + close.length) !== -1
  ) {
    throw new AssembleError(`${file} marks the region "${name}" twice`);
  }
  return html.slice(start + open.length, end).trim();
}

/**
 * Puts each named part in its place.
 *
 * @param html - The page.
 * @param sources - The text of each file the page names, by name.
 * @returns The page, with each include mark replaced by its region.
 * @throws {AssembleError} When a file or a region is missing.
 */
export function withIncludes(
  html: string,
  sources: ReadonlyMap<string, string>,
): string {
  includesOf(html);
  return html.replace(INCLUDE, (_mark, file: string, region: string) => {
    const source = sources.get(file);
    if (source === undefined) {
      throw new AssembleError(`the page names ${file}, which was not read`);
    }
    return regionOf(source, region, file);
  });
}
