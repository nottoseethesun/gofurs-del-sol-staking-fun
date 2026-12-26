/**
 * Reads the list of the transactions that named an address, newest
 * first, back to where an earlier reading stopped (`edge.ts`).
 *
 * An endpoint gives the list a page at a time, and does not say which
 * page is the last. A page that is not full is no proof: see
 * `FEWEST_PER_READ` in `chain-client.ts`. So this is the one place
 * that decides when a list has been read to its end:
 *
 * - **At the edge.** A transaction below the edge shows that the list
 *   has passed it. An endpoint that stops at the edge by itself gives a
 *   page that is far from full.
 * - **At the address's first transaction**, where the reader names it.
 *   A list that is read whole then ends there and nowhere before. One
 *   that ends sooner is a fault of the endpoint's, and no answer.
 * - **At a page that is far from full**, for a list of which neither is
 *   known.
 *
 * @module
 */
import type { Address } from "@solana/kit";
import {
  FEWEST_PER_READ,
  type ChainClient,
  type SignatureInfo,
} from "./chain-client.ts";
import { isBelow, isTaken, nextPage, type Edge } from "./edge.ts";

/** One reading of an address's list. */
export interface ListAsk {
  /** The address. */
  readonly address: Address;
  /** How far the list was taken before; `null` for the whole list. */
  readonly edge: Edge | null;
  /** The address's first transaction; `null` when it is not known. */
  readonly first: string | null;
  /** The most pages that are read. */
  readonly maxPages: number;
  /** Ends the reading early. */
  readonly signal?: AbortSignal;
}

/** What a reading of an address's list found. */
export interface PastList {
  /** The transactions the edge does not cover, newest first. */
  readonly entries: ReadonlyArray<SignatureInfo>;
  /**
   * Whether the list was read to its end: back to the edge, or to the
   * address's first transaction. It was not when the pages allowed ran
   * out.
   */
  readonly whole: boolean;
}

/**
 * Tells whether a page is the last of a list.
 *
 * @param page - The page, newest first.
 * @param ask - The reading.
 * @returns Whether the list ends with it.
 */
function isLast(
  page: ReadonlyArray<SignatureInfo>,
  { edge, first }: ListAsk,
): boolean {
  const reached = page.some(
    (entry) => isBelow(edge, entry) || entry.signature === first,
  );
  const isStartKnown = edge === null && first !== null;
  return reached || (!isStartKnown && page.length < FEWEST_PER_READ);
}

/**
 * Lists the transactions that named an address, back to an edge.
 *
 * @param chain - Lists one page.
 * @param ask - The address, the edge, and the limits.
 * @returns The transactions, each once, and whether they are all there
 *   are.
 * @throws When the endpoint's list ends before the address's first
 *   transaction, where that one is known.
 */
export async function listNewer(
  chain: Pick<ChainClient, "signatures">,
  ask: ListAsk,
): Promise<PastList> {
  const { address, edge, maxPages, signal } = ask;
  /*- By signature, so that a transaction two pages both hold is taken
      once. */
  const listed = new Map<string, SignatureInfo>();
  let before: string | null = null;
  for (let read = 0; read < maxPages; read += 1) {
    const page = await chain.signatures(
      address,
      { before, until: edge?.signatures[0] ?? null },
      signal,
    );
    for (const entry of page) {
      if (!isTaken(edge, entry) && !listed.has(entry.signature)) {
        listed.set(entry.signature, entry);
      }
    }
    if (isLast(page, ask)) {
      return { entries: [...listed.values()], whole: true };
    }
    if (page.length === 0) {
      throw new Error(
        `the list of ${address} ended after ${listed.size} transactions, ` +
          "and does not hold its first",
      );
    }
    before = nextPage(page);
  }
  return { entries: [...listed.values()], whole: false };
}
