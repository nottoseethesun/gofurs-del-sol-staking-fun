/**
 * Test helper: the app's page as the browser gets it.
 *
 * The page's source (`app/staking/ui/index.html`) names parts of the
 * User Manual and of the Disclosure, which the build puts in their
 * place. This helper puts them in with the build's own
 * `withIncludes`, from the files as they are in the repository, and
 * writes nothing.
 *
 * @module
 */
import { includesOf, withIncludes } from "../../scripts/build-page/assemble.ts";
import { docsText } from "./docs-files.ts";

/** The folder the page and the files it names are written in. */
export const PAGE_FOLDER = "app/staking/ui";

/**
 * Reads the page's source.
 *
 * @returns The text of `index.html`, with its include marks.
 */
export function pageSourceText(): string {
  return docsText(`${PAGE_FOLDER}/index.html`);
}

/**
 * Puts the page together as the build does.
 *
 * @returns The page's text, with each part it names in its place.
 */
export function pageBuiltText(): string {
  const source = pageSourceText();
  const parts = new Map(
    includesOf(source).map(({ file }) => [
      file,
      docsText(`${PAGE_FOLDER}/${file}`),
    ]),
  );
  return withIncludes(source, parts);
}
