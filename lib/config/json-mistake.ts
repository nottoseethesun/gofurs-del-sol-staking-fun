/**
 * Where a text stops being JSON.
 *
 * A person who writes a settings file by hand must be told where the
 * mistake is. JavaScript's own parser says it by quoting the text
 * around the mistake, and that can be a part of a key: an override of
 * `rpc.json` can hold one. So its words are read here for the place
 * alone, and never passed on.
 *
 * The parser names the place of some mistakes and not of others. For
 * those, the text is parsed again up to one point and another, until
 * the first character that cannot stand where it does is found.
 *
 * @module
 */

/** How the parser's words name a place. */
const PLACE = /at position (\d+)/;

/** How its words begin where it names none, and a character is wrong. */
const WRONG_CHARACTER = "Unexpected token";

/**
 * Asks the parser what is wrong with a text.
 *
 * @param text - The text.
 * @returns Its words; `null` when the text is JSON.
 */
function complaintOf(text: string): string | null {
  try {
    JSON.parse(text);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : "";
  }
}

/**
 * Finds the first character that cannot stand where it does.
 *
 * @param text - A text of which the parser says that it has one.
 * @returns Its index.
 */
function wrongCharacterIn(text: string): number {
  /*- The text up to `good` has none, and the text up to `bad` has it. */
  let good = 0;
  let bad = text.length;
  while (bad - good > 1) {
    const middle = Math.floor((good + bad) / 2);
    const has = complaintOf(text.slice(0, middle))?.startsWith(WRONG_CHARACTER);
    if (has === true) {
      bad = middle;
    } else {
      good = middle;
    }
  }
  return good;
}

/**
 * Says where a text that is not JSON has its mistake.
 *
 * @param text - The text.
 * @returns Such as `look at line 3, column 14, or just before it`.
 */
export function jsonMistake(text: string): string {
  const complaint = complaintOf(text) ?? "";
  const [, named] = PLACE.exec(complaint) ?? [];
  const at = complaint.startsWith(WRONG_CHARACTER)
    ? wrongCharacterIn(text)
    : named === undefined
      ? text.length
      : Number(named);
  const before = text.slice(0, at).split("\n");
  const column = (before.at(-1) ?? "").length + 1;
  return `look at line ${before.length}, column ${column}, or just before it`;
}
