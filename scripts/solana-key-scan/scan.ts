/**
 * `npm run audit:keys` fails when a file of the repository holds a
 * Solana keypair. This module finds the Solana keypairs written in a
 * file's text. A key is found in either form it is kept or pasted.
 * Solana's CLI writes a keypair file as a JSON array of the key's 64
 * bytes. A wallet exports a key as the base58 string of those bytes.
 * Each candidate is checked with `keypair.ts`. So a signature, an
 * address, or any other 64 bytes is passed over. What is found names
 * the line and the keypair's address, its public half. It never names
 * the key.
 *
 * A seed phrase is the words a key can be made again from. It is found
 * by `seed.ts`.
 *
 * @module
 */
import { getBase58Decoder, getBase58Encoder } from "@solana/kit";
import { HALF_BYTES, KEYPAIR_BYTES, isKeypair } from "./keypair.ts";

/** How a keypair was written. */
export type KeypairForm = "byte array" | "base58 string";

/** A keypair found in a file's text. */
export interface FoundKeypair {
  /** The line it starts on, from 1. */
  readonly line: number;
  /** How it is written. */
  readonly form: KeypairForm;
  /** Its address, the public half, in base58. */
  readonly address: string;
}

/** The fewest characters a 64-byte value's base58 string has. */
const BASE58_SHORTEST = 86;

/** The most characters a 64-byte value's base58 string has. */
const BASE58_LONGEST = 90;

/** A run of base58's characters. */
const BASE58_RUN = /[1-9A-HJ-NP-Za-km-z]+/g;

/** The most digits a byte holds. */
const BYTE_DIGITS = 3;

/** The largest value a byte holds. */
const BYTE_MAX = 255;

/**
 * Says which line a place in the text is on.
 *
 * @param text - The text.
 * @param index - The place.
 * @returns The line, from 1.
 */
export function lineAt(text: string, index: number): number {
  let line = 1;
  for (let at = text.indexOf("\n"); at !== -1 && at < index;) {
    line += 1;
    at = text.indexOf("\n", at + 1);
  }
  return line;
}

/**
 * Skips spaces, tabs and line breaks.
 *
 * @param text - The text.
 * @param at - Where to start.
 * @returns The first place that is not one.
 */
function pastSpace(text: string, at: number): number {
  let next = at;
  while (next < text.length && /\s/.test(text.charAt(next))) {
    next += 1;
  }
  return next;
}

/**
 * Reads a byte array that opens at a `[`. It reads the array's numbers,
 * each 0 to 255, between commas. It reads to the `]` that closes the
 * array.
 *
 * @param text - The text.
 * @param open - Where the `[` is.
 * @returns Its bytes; `null` when no 64-byte array opens there.
 */
function byteArrayAt(text: string, open: number): Uint8Array | null {
  const bytes: Array<number> = [];
  let at = open + 1;
  while (bytes.length < KEYPAIR_BYTES) {
    const start = pastSpace(text, at);
    const digits = /^\d{1,3}/.exec(text.slice(start, start + BYTE_DIGITS));
    const value = digits === null ? Number.NaN : Number(digits[0]);
    if (!(value <= BYTE_MAX)) {
      return null;
    }
    bytes.push(value);
    at = pastSpace(text, start + (digits?.[0].length ?? 0));
    const separator = text.charAt(at);
    if (separator === "]") {
      return bytes.length === KEYPAIR_BYTES ? Uint8Array.from(bytes) : null;
    }
    if (separator !== ",") {
      return null;
    }
    at += 1;
  }
  /*- Every number is read, and a comma follows the last. That is how
      a formatter writes a list it breaks over lines. The array is a
      keypair only when its bracket closes next. */
  return text.charAt(pastSpace(text, at)) === "]"
    ? Uint8Array.from(bytes)
    : null;
}

/**
 * Finds the Solana keypairs in a file's text.
 *
 * @param text - The text.
 * @returns Each keypair found, by where it starts.
 */
export function findKeypairs(text: string): Array<FoundKeypair> {
  const found: Array<FoundKeypair> = [];
  const decoder = getBase58Decoder();
  const record = (bytes: Uint8Array, index: number, form: KeypairForm) => {
    if (isKeypair(bytes)) {
      found.push({
        line: lineAt(text, index),
        form,
        address: decoder.decode(bytes.subarray(HALF_BYTES)),
      });
    }
  };
  for (let open = text.indexOf("["); open !== -1;) {
    const bytes = byteArrayAt(text, open);
    if (bytes !== null) {
      record(bytes, open, "byte array");
    }
    open = text.indexOf("[", open + 1);
  }
  const encoder = getBase58Encoder();
  for (const run of text.matchAll(BASE58_RUN)) {
    const [chars] = run;
    if (chars.length >= BASE58_SHORTEST && chars.length <= BASE58_LONGEST) {
      const bytes = new Uint8Array(encoder.encode(chars));
      if (bytes.length === KEYPAIR_BYTES) {
        record(bytes, run.index, "base58 string");
      }
    }
  }
  return found.sort((a, b) => a.line - b.line);
}
