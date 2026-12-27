/**
 * Test helper: whether a title is written as the project writes titles.
 * The words on a button, and those of a label, are written as titles too.
 *
 * A title begins every word with a capital, but for the small words
 * inside it: articles, short conjunctions and short prepositions. The
 * first word, the last one, and the first after a colon have a capital
 * whatever they are. In a word with a hyphen each part has one, but for
 * a small word after the hyphen: Right-Hand, and Lock-up. A question is
 * no title, and is written as a sentence.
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

/** The words that are small after a hyphen: those, and lock-ups. */
const SMALL_AFTER_HYPHEN: ReadonlySet<string> = new Set([...SMALL, "ups"]);

/** What may stand around a word: quotes, parentheses, and marks. */
const AROUND = /^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu;

/**
 * What is no word, and has no capital: how a file's name ends, such as
 * `(.ics)`, how an address begins, such as `https://`, and a unit, such
 * as `$gofurs`.
 */
const NO_WORD = /^\(?\.\p{Ll}+\)?$|^\p{Ll}+:\/\/|^\$\p{Ll}+$/u;

/**
 * Whether a word, or a part of one, lacks its capital. A name such as
 * sGOFURS brings its own capitals.
 *
 * @param part - The word.
 * @returns Whether it does.
 */
function lacksCapital(part: string): boolean {
  return /^\p{Ll}/u.test(part) && !/\p{Lu}/u.test(part);
}

/**
 * Finds the words of a title that are not written as in a title: those
 * that lack their capital, and those with one after a hyphen that is not
 * due there.
 *
 * @param title - The title.
 * @returns Those words, in order; none for a question.
 */
export function wordsAtFault(title: string): Array<string> {
  if (title.trimEnd().endsWith("?")) {
    return [];
  }
  const words = title.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word));
  return words
    .filter((word, at) => {
      const leads = at === 0 || words[at - 1]?.endsWith(":") === true;
      const isInside = !leads && at < words.length - 1;
      const bare = word.replace(AROUND, "");
      if ((isInside && SMALL.has(bare)) || NO_WORD.test(word)) {
        return false;
      }
      const [first = "", ...more] = bare.split("-");
      return (
        lacksCapital(first) ||
        more.some((part) =>
          SMALL_AFTER_HYPHEN.has(part.toLowerCase())
            ? /^\p{Lu}/u.test(part)
            : lacksCapital(part),
        )
      );
    })
    .map((word) => word.replace(AROUND, ""));
}
