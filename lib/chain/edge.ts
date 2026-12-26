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
 *   the place to stop. An endpoint that does not know it lists on, and
 *   the reader stops at the first transaction below the edge. Whatever
 *   the list then holds of the edge's slot, a transaction the edge
 *   names is passed over.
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
