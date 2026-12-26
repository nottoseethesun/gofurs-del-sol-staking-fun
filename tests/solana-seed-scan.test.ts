/**
 * Tests of the scan for seed phrases written in the repository
 * (`scripts/solana-key-scan/seed.ts`, `npm run audit:keys`). A seed
 * phrase is 12 or 24 words in a row from BIP-39's English list whose
 * checksum holds. It is found on a line, numbered, or kept as a list,
 * and named by its line and its number of words alone. Eleven words, a
 * failed checksum, words apart by another mark, and prose are passed
 * over.
 *
 * No phrase is written in this file, which the scan reads too. Each is
 * made as a test runs, from fixed bytes and the word list.
 *
 * @module
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { entropyToMnemonic, validateMnemonic } from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english.js";
import { findSeedPhrases } from "../scripts/solana-key-scan/seed.ts";

/** A word BIP-39's list does not hold. */
const UNLISTED = "xyzzy";

/**
 * Makes a seed phrase from fixed bytes, never one anyone uses. Twelve
 * words carry 16 bytes, and 24 words carry 32.
 *
 * @param words - How many words.
 * @param n - Which of the fixed phrases.
 * @returns Its words.
 */
function phraseOf(words: 12 | 24, n: number): Array<string> {
  const entropy = Uint8Array.from(
    { length: (words / 3) * 4 },
    (_, index) => (index * 11 + n * 29 + 5) % 256,
  );
  return entropyToMnemonic(entropy, wordlist).split(" ");
}

/**
 * Says whether words are a seed phrase, by BIP-39's own checksum.
 *
 * @param words - The words.
 * @returns Whether their checksum holds.
 */
function holds(words: ReadonlyArray<string>): boolean {
  return validateMnemonic(words.join(" "), wordlist);
}

/**
 * Finds a last word that completes a phrase, or one that does not.
 *
 * @param first - Every word but the last.
 * @param valid - Whether the phrase is to hold.
 * @returns The words with such a last word.
 */
function completed(
  first: ReadonlyArray<string>,
  valid: boolean,
): Array<string> {
  const last = wordlist.find((word) => holds([...first, word]) === valid);
  assert.ok(last !== undefined);
  return [...first, last];
}

describe("the phrases this file makes", () => {
  test("are phrases by BIP-39's checksum, of 12 words and of 24", () => {
    for (const n of [1, 2, 3]) {
      assert.equal(phraseOf(12, n).length, 12);
      assert.equal(phraseOf(24, n).length, 24);
      assert.equal(holds(phraseOf(12, n)), true);
      assert.equal(holds(phraseOf(24, n)), true);
    }
    assert.notDeepEqual(phraseOf(12, 1), phraseOf(12, 2));
    assert.equal(wordlist.includes(UNLISTED), false);
  });
});

describe("a seed phrase in a file's text", () => {
  test("is found on its line, of 12 words or of 24, by its line and its number of words alone", () => {
    const twelve = phraseOf(12, 1).join(" ");
    const twentyFour = phraseOf(24, 1).join(" ");
    assert.deepEqual(
      findSeedPhrases(
        `# ${UNLISTED}\n${twelve}\n\n${UNLISTED}: ${twentyFour}\n`,
      ),
      [
        { line: 2, words: 12 },
        { line: 4, words: 24 },
      ],
    );
  });

  test("is found alone in a file, with nothing before or after it", () => {
    assert.deepEqual(findSeedPhrases(phraseOf(12, 2).join(" ")), [
      { line: 1, words: 12 },
    ]);
    assert.deepEqual(findSeedPhrases(phraseOf(24, 2).join(" ")), [
      { line: 1, words: 24 },
    ]);
  });

  test("is found numbered, a word to a line, by the line of its first word", () => {
    const numbered = phraseOf(12, 1)
      .map((word, at) => `${at + 1}. ${word}`)
      .join("\n");
    assert.deepEqual(findSeedPhrases(`# ${UNLISTED}\n\n${numbered}\n`), [
      { line: 3, words: 12 },
    ]);
  });

  test("is found kept as a JSON list, and spread over lines as a formatter writes one", () => {
    const words = phraseOf(24, 3);
    const flat = `{ "${UNLISTED}": ${JSON.stringify(words)} }`;
    const spread = `{\n"${UNLISTED}": ${JSON.stringify(words, null, 2)}\n}\n`;
    assert.deepEqual(findSeedPhrases(flat), [{ line: 1, words: 24 }]);
    assert.deepEqual(findSeedPhrases(spread), [{ line: 3, words: 24 }]);
  });

  test("is found in capitals, and in mixed case", () => {
    const words = phraseOf(12, 3);
    const capitals = words.map((word) => word.toUpperCase()).join(" ");
    const mixed = words
      .map((word) => `${word.charAt(0).toUpperCase()}${word.slice(1)}`)
      .join(" ");
    assert.deepEqual(findSeedPhrases(`${capitals}\n#\n${mixed}\n`), [
      { line: 1, words: 12 },
      { line: 3, words: 12 },
    ]);
  });

  test("is found whatever marks of a list stand between its words", () => {
    const marks = [
      " ",
      "\n",
      "\r\n",
      "\t",
      ", ",
      "; ",
      ": ",
      " - ",
      '", "',
      "', '",
      ") (",
      "] [",
      ". 12. ",
    ];
    const words = phraseOf(12, 2);
    for (const mark of marks) {
      assert.deepEqual(
        findSeedPhrases(words.join(mark)),
        [{ line: 1, words: 12 }],
        `apart by ${JSON.stringify(mark)}`,
      );
    }
  });

  test("is passed over when another mark stands between two of its words", () => {
    const words = phraseOf(12, 2);
    for (const mark of [
      "/",
      "_",
      "=",
      "#",
      "*",
      "|",
      "{",
      "<",
      "!",
      "?",
      "+",
    ]) {
      const text = `${words.slice(0, 6).join(" ")} ${mark} ${words.slice(6).join(" ")}`;
      assert.deepEqual(findSeedPhrases(text), [], `apart by ${mark}`);
    }
  });

  test("is passed over when a word that is not listed stands among its words", () => {
    const words = phraseOf(24, 2);
    const text = [...words.slice(0, 12), UNLISTED, ...words.slice(12)].join(
      " ",
    );
    assert.equal(holds(words.slice(0, 12)), false);
    assert.equal(holds(words.slice(12)), false);
    assert.deepEqual(findSeedPhrases(text), []);
  });
});

describe("words that are no seed phrase", () => {
  test("are 11 words of a phrase, with no twelfth", () => {
    const eleven = phraseOf(12, 1).slice(0, 11);
    assert.deepEqual(findSeedPhrases(eleven.join(" ")), []);
    assert.deepEqual(findSeedPhrases(`${eleven.join(" ")} ${UNLISTED}\n`), []);
  });

  test("are 12 listed words whose checksum fails", () => {
    const failing = completed(phraseOf(12, 1).slice(0, 11), false);
    assert.equal(failing.length, 12);
    assert.deepEqual(findSeedPhrases(failing.join(" ")), []);
  });

  test("are 12 words of a phrase in another order, when their checksum fails", () => {
    const words = phraseOf(12, 1);
    const turned = [...words.slice(1), ...words.slice(0, 1)];
    assert.equal(holds(turned), false);
    assert.deepEqual(findSeedPhrases(turned.join(" ")), []);
  });

  test("are prose, code and an empty file", () => {
    for (const text of [
      "",
      "The app never takes, holds or stores a private key or a seed phrase.",
      "A browser wallet signs each transaction, and the server sends it.",
      'export const LENGTHS: ReadonlyArray<number> = [24, 12];\nimport "./x.ts";\n',
    ]) {
      assert.deepEqual(findSeedPhrases(text), []);
    }
  });
});

describe("a seed phrase among other listed words", () => {
  test("is found after listed words that stand before it, by its own first word's line", () => {
    const phrase = phraseOf(12, 1);
    const before = phraseOf(12, 2).slice(0, 3);
    const run = [...before, ...phrase];
    for (const start of [0, 1, 2]) {
      assert.equal(holds(run.slice(start, start + 12)), false);
    }
    assert.deepEqual(
      findSeedPhrases(`${before.join(" ")}\n${phrase.join(" ")}\n`),
      [{ line: 2, words: 12 }],
    );
  });

  test("is found before listed words that stand after it", () => {
    const phrase = phraseOf(12, 3);
    const after = phraseOf(12, 2).slice(0, 5);
    assert.deepEqual(
      findSeedPhrases(`${phrase.join(" ")} ${after.join(" ")}`),
      [{ line: 1, words: 12 }],
    );
  });

  test("is found kept under a name that is a listed word itself", () => {
    const words = phraseOf(24, 1);
    const name = "seed";
    assert.equal(wordlist.includes(name), true);
    assert.equal(holds([name, ...words.slice(0, 23)]), false);
    assert.equal(holds([name, ...words.slice(0, 11)]), false);
    assert.deepEqual(
      findSeedPhrases(`{\n  "${name}": ${JSON.stringify(words)}\n}\n`),
      [{ line: 2, words: 24 }],
    );
  });

  test("of 24 words is named once, as 24, though its first 12 hold as a phrase too", () => {
    const first = phraseOf(12, 1);
    const whole = completed([...first, ...phraseOf(12, 2).slice(0, 11)], true);
    assert.equal(whole.length, 24);
    assert.equal(holds(whole.slice(0, 12)), true);
    assert.deepEqual(findSeedPhrases(whole.join(" ")), [
      { line: 1, words: 24 },
    ]);
  });

  test("is named beside another that follows it at once: two phrases of 12 are two", () => {
    const one = phraseOf(12, 1);
    const two = phraseOf(12, 2);
    assert.equal(holds([...one, ...two]), false);
    assert.deepEqual(findSeedPhrases(`${one.join(" ")} ${two.join(" ")}`), [
      { line: 1, words: 12 },
      { line: 1, words: 12 },
    ]);
    assert.deepEqual(findSeedPhrases(`${one.join(" ")}\n${two.join(" ")}`), [
      { line: 1, words: 12 },
      { line: 2, words: 12 },
    ]);
  });

  test("counts each word in one phrase at most: a phrase written twice is two, not more", () => {
    const words = phraseOf(12, 3);
    const twice = [...words, ...words];
    assert.equal(holds(twice), false);
    assert.deepEqual(findSeedPhrases(twice.join(" ")), [
      { line: 1, words: 12 },
      { line: 1, words: 12 },
    ]);
  });

  test("is named in every part of a file, each by its line", () => {
    const text = [
      phraseOf(12, 1).join(" "),
      `# ${UNLISTED}`,
      phraseOf(24, 2).join("\n"),
      `# ${UNLISTED}`,
      JSON.stringify(phraseOf(12, 3)),
    ].join("\n");
    assert.deepEqual(findSeedPhrases(text), [
      { line: 1, words: 12 },
      { line: 3, words: 24 },
      { line: 28, words: 12 },
    ]);
  });
});
