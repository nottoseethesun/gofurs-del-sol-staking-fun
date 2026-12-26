/**
 * Test helper: the app's page as the browser gets it.
 *
 * The page's source (`app/staking/ui/index.html`) names parts of the
 * User Manual and of the Disclosure, which the build puts in their
 * place. This helper puts them in with the build's own
 * `withIncludes`, from the files as they are in the repository, and
 * writes nothing.
 *
 * The build also puts the settings the client starts with in the page.
 * {@link settingsIn} reads them back, as the browser does.
 *
 * @module
 */
import assert from "node:assert/strict";
import { includesOf, withIncludes } from "../../scripts/build-page/assemble.ts";
import { repositoryText } from "./scripts-repository.ts";

/** The folder the page and the files it names are written in. */
export const PAGE_FOLDER = "app/staking/ui";

/**
 * Reads the page's source.
 *
 * @returns The text of `index.html`, with its include marks.
 */
export function pageSourceText(): string {
  return repositoryText(`${PAGE_FOLDER}/index.html`);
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
      repositoryText(`${PAGE_FOLDER}/${file}`),
    ]),
  );
  return withIncludes(source, parts);
}

/** The place in the page that holds the settings the client starts with. */
const SETTINGS =
  /<script type="application\/json" id="gofurs-settings">([^<]*)<\/script>/g;

/**
 * Reads the settings the page holds for its script.
 *
 * @param html - The page's text.
 * @returns The settings, as parsed.
 * @throws When the page does not have exactly one place for them.
 */
export function settingsIn(html: string): unknown {
  const found = [...html.matchAll(SETTINGS)];
  assert.equal(found.length, 1, "the page has one place for its settings");
  const settings: unknown = JSON.parse(found[0]?.[1] ?? "");
  return settings;
}
