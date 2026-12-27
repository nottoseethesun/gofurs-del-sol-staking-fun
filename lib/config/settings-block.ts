/**
 * The place in the client's HTML that holds the settings the client
 * starts with: a block of JSON, which the browser reads and never runs.
 *
 * The build fills it (`scripts/build-page/`), and the app's server fills
 * it again each time it serves the HTML
 * (`app/staking/server/app-files.ts`). So what an override says that the
 * build did not know, as one named with `--overrides`, reaches the
 * client without another build.
 *
 * This module imports nothing, so the client can take the block's id
 * from it.
 *
 * @module
 */

/** The block's id. */
export const SETTINGS_BLOCK = "gofurs-settings";

/** How the block opens, as the HTML writes it. */
const OPENS = `<script type="application/json" id="${SETTINGS_BLOCK}">`;

/** How the block ends. */
const ENDS = "</script>";

/**
 * Writes settings into the client's HTML, in the place of whatever the
 * block holds.
 *
 * @param html - The HTML.
 * @param settings - The settings: anything JSON can hold.
 * @returns The HTML with them. No text of a setting can end the block:
 *   each `<` is written as JSON's own escape for it.
 * @throws When the HTML has no such block.
 */
export function withSettings(html: string, settings: object): string {
  const opens = html.indexOf(OPENS);
  const from = opens + OPENS.length;
  const to = html.indexOf(ENDS, from);
  if (opens === -1 || to === -1) {
    throw new Error("the client's HTML has no place for its settings");
  }
  const text = JSON.stringify(settings).replaceAll("<", "\\u003c");
  return `${html.slice(0, from)}${text}${html.slice(to)}`;
}
