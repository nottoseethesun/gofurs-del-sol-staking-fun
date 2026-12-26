/**
 * How far an address's past transactions have been taken, for good.
 *
 * The chain lists the transactions that named an address newest first
 * (`ChainClient.signatures`). A reader that has taken the list once
 * need only ask for what is newer. The edge is its place in the list:
 * the newest slot it has taken, and the transactions it took in that
 * slot.
 *
 * - **An edge stands only on what is final.** A slot the network has
 *   made final can no longer change, so what was read of it can be
 *   kept for as long as anyone likes. A newer transaction is read
 *   again at each visit, until its slot is final too.
 * - **The edge is a slot, and not one transaction.** Two transactions
 *   of one slot have no order that every endpoint agrees on. So the
 *   edge names each transaction taken in its slot. A listed
 *   transaction is new when its slot is above the edge's, or is the
 *   edge's and the edge does not name it.
 * - **A list is read back to the edge, wherever the endpoint stops.**
 *   The first transaction the edge names is given to the endpoint as
 *   the place to stop. An endpoint that has no record of it is asked
 *   again with no such place (`chain-client.ts`), and lists on. The
 *   reader then stops at the first transaction below the edge
 *   (`past-list.ts`). Whatever the list holds of the edge's slot, a
 *   transaction the edge names is passed over.
 * - **A long list is read a whole slot at a time.** A page may end in
 *   the middle of a slot, and another endpoint, with another order,
 *   may answer the next one. So the next page begins above the slot
 *   the last one ended in ({@link nextPage}). It lists that slot
 *   again, whole, and the reader passes over what it has.
 *
 * @module
 */
import type { SignatureInfo } from "./chain-client.ts";

/** How far an address's past transactions have been taken, for good. */
export interface Edge {
  /** The newest final slot taken. */
  readonly slot: bigint;
  /**
   * The transactions taken in that slot: those of the reading that
   * first reached the slot, the newest listed first, and after them
   * any that a later reading found there.
   */
  readonly signatures: ReadonlyArray<string>;
}

/** A listed transaction, as far as an edge looks at it. */
export type Listed = Pick<SignatureInfo, "slot" | "signature">;

/**
 * Tells whether a listed transaction is older than everything in the
 * edge's slot, so that the list has been read back far enough.
 *
 * @param edge - The edge; `null` when nothing has been taken.
 * @param entry - The listed transaction.
 * @returns Whether it lies below the edge.
 */
export function isBelow(edge: Edge | null, entry: Listed): boolean {
  return edge !== null && entry.slot < edge.slot;
}

/**
 * Tells whether a listed transaction has been taken already.
 *
 * @param edge - The edge; `null` when nothing has been taken.
 * @param entry - The listed transaction.
 * @returns Whether it lies below the edge, or is one the edge names.
 */
export function isTaken(edge: Edge | null, entry: Listed): boolean {
  return (
    edge !== null &&
    (entry.slot < edge.slot ||
      (entry.slot === edge.slot && edge.signatures.includes(entry.signature)))
  );
}

/**
 * Finds where the page of a list after this one begins, so that no
 * slot is ever read in two halves.
 *
 * @param page - The page, newest first.
 * @returns The transaction the next page is to begin after: the last
 *   one above the slot this page ends in. It is the page's own last
 *   when the whole page is of one slot, and `null` for an empty page.
 */
export function nextPage(page: ReadonlyArray<Listed>): string | null {
  const last = page.at(-1);
  const above = page.findLast((entry) => entry.slot !== last?.slot);
  return (above ?? last)?.signature ?? null;
}

/**
 * Moves an edge over the listed transactions that are final.
 *
 * @param edge - The edge so far; `null` when nothing has been taken.
 * @param entries - The listed transactions, newest first.
 * @param finalSlot - The newest slot the network has made final.
 * @returns The edge after them; the same edge when none of them is
 *   final and new.
 */
export function edgeAfter(
  edge: Edge | null,
  entries: ReadonlyArray<Listed>,
  finalSlot: bigint,
): Edge | null {
  let reached = edge;
  for (const entry of entries) {
    if (entry.slot > finalSlot || isTaken(reached, entry)) {
      continue;
    }
    reached =
      reached === null || entry.slot > reached.slot
        ? { slot: entry.slot, signatures: [entry.signature] }
        : {
            slot: reached.slot,
            signatures: [...reached.signatures, entry.signature],
          };
  }
  return reached;
}
