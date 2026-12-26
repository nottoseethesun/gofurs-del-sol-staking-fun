/**
 * `npm run audit:keys` fails when a file of the repository holds a seed
 * phrase. This module finds the seed phrases written in a file's text.
 * A seed phrase is 12 or 24 words in a row from BIP-39's English list.
 * A wallet writes its key's seed as those words. The last word carries
 * a checksum of the rest. A phrase is written down, or kept in JSON. So
 * its words may stand apart by spaces and line breaks, or by numbers.
 * They may also stand apart by the quotes and commas of a list. A run
 * of listed words may be no phrase. The checksum passes such a run only
 * one time in 16 for 12 words. For 24 words, it passes one in 256. So
 * plain text seldom trips it. What is found names the line and the
 * number of words, never the words.
 *
 * @module
 */
import { validateMnemonic } from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english.js";
import { lineAt } from "./scan.ts";

/** A seed phrase found in a file's text. */
export interface FoundSeedPhrase {
  /** The line its first word is on, from 1. */
  readonly line: number;
  /** How many words it has. */
  readonly words: number;
}

/** A word, as a phrase's words are written. */
const WORD = /[A-Za-z]+/g;

/**
 * What may stand between two words of a phrase. It is spaces and line
 * breaks, the number before a word, and a list's punctuation.
 */
const BETWEEN = /^[\s\d.,;:"'()[\]-]*$/;

/** The phrase lengths looked for, the longer first. */
const LENGTHS: ReadonlyArray<number> = [24, 12];

/** A listed word, and where it starts in the text. */
interface PlacedWord {
  readonly word: string;
  readonly index: number;
}

/**
 * Finds the phrases in a run of listed words that stand together. Each
 * word is in at most one phrase.
 *
 * @param run - The run.
 * @returns Each phrase's first word's place, and its length.
 */
function phrasesIn(
  run: ReadonlyArray<PlacedWord>,
): Array<{ readonly index: number; readonly words: number }> {
  const phrases: Array<{ readonly index: number; readonly words: number }> = [];
  let start = 0;
  while (start < run.length) {
    const words = LENGTHS.find((length) => {
      const window = run.slice(start, start + length).map(({ word }) => word);
      return (
        window.length === length && validateMnemonic(window.join(" "), wordlist)
      );
    });
    const first = run[start];
    if (words === undefined || first === undefined) {
      start += 1;
      continue;
    }
    phrases.push({ index: first.index, words });
    start += words;
  }
  return phrases;
}

/**
 * Finds the seed phrases in a file's text.
 *
 * @param text - The text.
 * @returns Each phrase found, by where it starts.
 */
export function findSeedPhrases(text: string): Array<FoundSeedPhrase> {
  const listed: ReadonlySet<string> = new Set(wordlist);
  const found: Array<FoundSeedPhrase> = [];
  let run: Array<PlacedWord> = [];
  const close = (): void => {
    for (const { index, words } of phrasesIn(run)) {
      found.push({ line: lineAt(text, index), words });
    }
    run = [];
  };
  let end = 0;
  for (const match of text.matchAll(WORD)) {
    const word = match[0].toLowerCase();
    const gap = text.slice(end, match.index);
    end = match.index + match[0].length;
    if (!listed.has(word)) {
      close();
    } else {
      if (run.length > 0 && !BETWEEN.test(gap)) {
        close();
      }
      run.push({ word, index: match.index });
    }
  }
  close();
  return found;
}
