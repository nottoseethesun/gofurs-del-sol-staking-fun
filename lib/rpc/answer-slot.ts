/**
 * How far an answer shows its rpc endpoint to have got: the newest slot
 * that the endpoint has confirmed for certain.
 *
 * The rpc decider keeps the highest one (`rpc-decider.ts`), and the chain
 * client has each later read answered from it or from a later one. So a
 * node that is behind answers "not yet" in place of old data.
 *
 * - **A read at `confirmed` or `finalized`** says which slot it was
 *   answered from.
 * - **The status of a transaction** says which slot its block is in, and
 *   whether that block is confirmed. A node that says so has confirmed
 *   every block up to it. So whoever is told that a transaction landed
 *   reads nothing afterwards from before it. The slot of the answer
 *   itself does not count: the node may have confirmed less.
 * - **Any other answer** shows nothing.
 *
 * @module
 */

/** What of a JSON-RPC request is looked at here. */
type Payload = {
  readonly method?: unknown;
  readonly params?: unknown;
} | null;

/** What of a JSON-RPC envelope is looked at here. */
type Envelope = {
  readonly result?: {
    readonly context?: { readonly slot?: unknown } | null;
    readonly value?: unknown;
  } | null;
} | null;

/** A transaction's status, as an rpc endpoint gives it. */
type Status = {
  readonly slot?: unknown;
  readonly confirmationStatus?: unknown;
} | null;

/** The method that tells the statuses of transactions. */
const STATUSES = "getSignatureStatuses";

/**
 * Tells whether a commitment is one that a slot counts at.
 *
 * @param commitment - What a request or a status names.
 * @returns Whether it is `confirmed` or `finalized`.
 */
function isConfirmed(commitment: unknown): boolean {
  return commitment === "confirmed" || commitment === "finalized";
}

/** Whether a number is a whole one that JavaScript holds exactly. */
const isWhole = (value: number): boolean => Number.isSafeInteger(value);

/**
 * Reads a slot.
 *
 * @param slot - What stands where a slot is expected.
 * @returns The slot; 0 when it is none.
 */
function slotOf(slot: unknown): bigint {
  const isSlot =
    typeof slot === "bigint" || (typeof slot === "number" && isWhole(slot));
  return isSlot && slot > 0 ? BigInt(slot) : 0n;
}

/**
 * Finds the newest slot an answer shows its endpoint to have confirmed.
 *
 * @param payload - The JSON-RPC request.
 * @param response - The JSON-RPC envelope that answers it.
 * @returns The slot; 0 when the answer shows none.
 */
export function confirmedSlotOf(payload: unknown, response: unknown): bigint {
  const { method, params } = (payload as Payload) ?? {};
  const result = (response as Envelope)?.result;
  const asked: ReadonlyArray<unknown> = Array.isArray(params) ? params : [];
  if (
    asked.some((param) =>
      isConfirmed(
        (param as { readonly commitment?: unknown } | null)?.commitment,
      ),
    )
  ) {
    return slotOf(result?.context?.slot);
  }
  const value = result?.value;
  if (method !== STATUSES || !Array.isArray(value)) {
    return 0n;
  }
  return value
    .map((status: Status) =>
      isConfirmed(status?.confirmationStatus) ? slotOf(status?.slot) : 0n,
    )
    .reduce((newest, slot) => (slot > newest ? slot : newest), 0n);
}
