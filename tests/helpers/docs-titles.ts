/**
 * Test helper: whether a title is written as the project writes titles.
 *
 * A title begins every word with a capital, but for the small words
 * inside it: articles, short conjunctions and short prepositions. The
 * first word, the last one, and the first after a colon have a capital
 * whatever they are. Both halves of a word with a hyphen have one. A
 * question is no title, and is written as a sentence.
 *
 * @module
 */

/** The words that are small inside a title. */
const SMALL: ReadonlySet<string> = new Set(
  (
    "a an the and but or nor for so yet as if at by in of off on per to up " +
    "via del"
  ).split(" "),
);

/** What may stand around a word: quotes, parentheses, and marks. */
const AROUND = /^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu;

/**
 * Finds the words of a title that lack their capital.
 *
 * @param title - The title.
 * @returns Those words, in order; none for a question.
 */
export function wordsWithoutCapital(title: string): Array<string> {
  if (title.trimEnd().endsWith("?")) {
    return [];
  }
  const words = title.split(/\s+/).filter((word) => /\p{L}/u.test(word));
  return words
    .filter((word, at) => {
      const leads = at === 0 || words[at - 1]?.endsWith(":") === true;
      const isInside = !leads && at < words.length - 1;
      const bare = word.replace(AROUND, "");
      if (isInside && SMALL.has(bare)) {
        return false;
      }
      /*- A name such as sGOFURS brings its own capitals. */
      return bare
        .split("-")
        .some((part) => /^\p{Ll}/u.test(part) && !/\p{Lu}/u.test(part));
    })
    .map((word) => word.replace(AROUND, ""));
}
