/**
 * The rule by which two readings of one past are joined.
 *
 * What is kept of the chain's past comes in parts: one for the pool,
 * and one for each stake number of a wallet (`kept-past.ts`). A part
 * tells only what is final, and says how far it reaches: its edge
 * (`lib/chain/edge.ts`). So of two parts of the same thing, the one
 * that reaches further tells all that the other does, and more.
 *
 * When a reading was made does not say that. A provider may lack the
 * record of one old transaction, and a later reading then lacks the
 * part it belongs to. So readings are joined part by part, and never
 * by their age:
 *
 * - by the app, which adds what a browser hands over to what it holds
 *   itself (`wallet-pasts.ts`, `history.ts`);
 * - by the page, which adds what the app gives it to what its storage
 *   holds (`app/staking/ui/kept-past.ts`).
 *
 * This module is part of the page's bundle too, so it imports nothing.
 *
 * @module
 */

/**
 * The last moment a kept past may name, in milliseconds since 1970: in
 * the year 5138. A later one is damage, on the page's side as on the
 * app's.
 */
export const LAST_MOMENT = 100_000_000_000_000;

/** A part of a past, as far as the join looks at it. */
export interface Reaching {
  /** How far it reaches: a slot, and the transactions taken in it. */
  readonly edge: {
    readonly slot: number | bigint;
    readonly signatures: ReadonlyArray<unknown>;
  };
}

/**
 * Tells which of two parts of the same thing stays.
 *
 * @param one - A part; `null` for none.
 * @param other - Another part of the same thing; `null` for none.
 * @returns The one that reaches further: to a later slot, or to more
 *   transactions of the same one. When both reach as far, it is the
 *   first.
 */
export function further<T extends Reaching>(
  one: T | null,
  other: T | null,
): T | null {
  if (one === null || other === null) {
    return one ?? other;
  }
  const { slot, signatures } = one.edge;
  const isFurther =
    other.edge.slot === slot
      ? other.edge.signatures.length > signatures.length
      : other.edge.slot > slot;
  return isFurther ? other : one;
}

/**
 * Tells when a joined past was brought up to date.
 *
 * @param one - When one of the two readings was made, in ms since 1970.
 * @param other - When the other was.
 * @param now - The present moment.
 * @returns The later of the two. A moment still to come was written by
 *   a clock that was wrong, and counts as the present one.
 */
export function laterOf(one: number, other: number, now: number): number {
  return Math.min(Math.max(one, other), now);
}
