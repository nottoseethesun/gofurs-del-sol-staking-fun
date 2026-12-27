/**
 * The health check an rpc endpoint must pass. It comes before selection
 * moves to the endpoint, or returns to the first endpoint. It also
 * comes before the decider holds every request.
 *
 * Three questions, each one request, and two more for a provider of the
 * chain's past:
 *
 * 1. **Is it the right network?** `getGenesisHash` must answer the
 *    network's hash. An endpoint serving another chain is never used.
 *    Its answers would describe accounts that do not exist here. Only
 *    another hash says so. An answer that is no hash comes from
 *    something that is no rpc service, which may be there for a moment
 *    only.
 * 2. **Does the node call itself healthy?** `getHealth` must answer
 *    "ok". A node behind the cluster answers -32005. A gateway that
 *    does not serve the method answers -32601. Such a gateway says
 *    nothing about the node, and passes.
 * 3. **Is it current?** Its confirmed slot comes from `getSlot`. It
 *    must be within `maxSlotLag` of the highest confirmed slot the
 *    app has seen. And it must go on: an endpoint that has shown no
 *    newer slot for a minute is stuck. In less time that says nothing.
 *    There can be several nodes behind one address, some slots apart.
 * 4. **Does it keep the whole past?** Many endpoints keep only its last
 *    days. Asked for more, one may answer with nothing and no error, so
 *    what is missing would never show. So the endpoint must list an
 *    address's first transaction, with its time, and hold that
 *    transaction with what it did ({@link PastCheck}).
 * 5. **Does it list enough at a time?** The app takes a list for ended
 *    when a page is far from full (`lib/chain/past-list.ts`). An
 *    endpoint that gives short pages always, and does not say so, would
 *    hide the rest of each long list. So one page of the address's list
 *    is asked for as the app asks for it.
 *
 * A request that fails outright makes the endpoint unreachable. Probes
 * are never retried and never counted toward the failure rate. They ask
 * about the endpoint. They are not work a caller asked for.
 *
 * What an endpoint answers in place of an "ok" or of a slot is never
 * repeated: it can be of any length, and can hold the endpoint's key.
 *
 * @module
 */
import { isAddress } from "@solana/kit";
import { messageOf } from "../error-message.ts";
import { slotOf } from "./answer-slot.ts";
import { NOT_RPC } from "./rpc-errors.ts";

/** What a check found. */
export type Health =
  | { readonly kind: "healthy"; readonly slot: bigint }
  | { readonly kind: "wrong-network"; readonly genesis: string }
  | { readonly kind: "unhealthy"; readonly reason: string }
  | { readonly kind: "unreachable"; readonly reason: string };

/** The highest slot an endpoint has shown a check, and when it first did. */
export interface SlotReading {
  readonly slot: bigint;
  readonly atMs: number;
}

/**
 * Sends one request to the endpoint being checked.
 *
 * @returns The answer's `result`.
 * @throws When the request fails, or the answer is a JSON-RPC error.
 *   The error thrown carries the JSON-RPC error's `code`.
 */
export type Ask = (
  method: string,
  params: ReadonlyArray<unknown>,
) => Promise<unknown>;

/** What shows that an endpoint can answer for the chain's whole past. */
export interface PastCheck {
  /** An address the app reads the past of. */
  readonly address: string;
  /** The address's first two transactions, by signature, oldest first. */
  readonly firstTransactions: readonly [string, string];
  /** How the app reads a list. */
  readonly page: {
    /** How many transactions it asks for at a time. */
    readonly asked: number;
    /** The fewest it must get while the list goes on. */
    readonly fewest: number;
  };
}

/** What a check compares against. */
export interface HealthExpectations {
  /** The network's genesis hash. */
  readonly genesisHash: string;
  /** How far behind the highest slot seen an endpoint may be. */
  readonly maxSlotLag: number;
  /** The highest confirmed slot the app has seen. */
  readonly floor: bigint;
  /** What the endpoint must keep of the past; `null` to ask nothing. */
  readonly past: PastCheck | null;
  /** The clock, in milliseconds. */
  readonly now: () => number;
}

/** A JSON-RPC error's code, kept on the error an {@link Ask} throws. */
export class RpcAnswerError extends Error {
  override readonly name = "RpcAnswerError";
  constructor(
    message: string,
    readonly code: number,
  ) {
    super(message);
  }
}

/** How long an endpoint's slot may stand still, in milliseconds. */
const STUCK_AFTER_MS = 60_000;

/** The code a gateway answers for a method it does not serve. */
const METHOD_NOT_FOUND = -32601;

/**
 * Asks whether the node calls itself healthy.
 *
 * @param ask - Sends one request.
 * @returns `null` when it does, or why not.
 */
async function nodeHealth(ask: Ask): Promise<Health | null> {
  try {
    const answer = await ask("getHealth", []);
    return answer === "ok"
      ? null
      : { kind: "unhealthy", reason: "it does not call itself healthy" };
  } catch (error) {
    if (error instanceof RpcAnswerError) {
      return error.code === METHOD_NOT_FOUND
        ? null
        : { kind: "unhealthy", reason: error.message };
    }
    return { kind: "unreachable", reason: messageOf(error) };
  }
}

/** What is said of an endpoint that keeps only a part of the past. */
const PARTLY = "it does not keep the pool's whole past";

/** What is said of one that lists transactions without their time. */
const NO_TIME = "it does not say when the pool's transactions were";

/** What is said of one that gives transactions without their outcome. */
const NO_OUTCOME = "it does not say what the pool's transactions did";

/** What is said before the error an endpoint answered the question with. */
const ASKED_FOR_PAST = "asked for the pool's first transaction, it answered";

/**
 * The codes a node answers with when it no longer holds what it was
 * asked for: a transaction's history, or the transaction to list from.
 */
const NOT_HELD: ReadonlySet<number> = new Set([-32011, -32020]);

/** An answer's fields, as far as the check of the past reads them. */
interface PastAnswer {
  readonly signature?: unknown;
  readonly blockTime?: unknown;
  readonly meta?: unknown;
}

/**
 * Reads the entries of a list an endpoint gave.
 *
 * @param listed - The answer.
 * @returns The entries; none when the answer is no list.
 */
function entriesOf(listed: unknown): ReadonlyArray<PastAnswer | null> {
  return Array.isArray(listed)
    ? (listed as ReadonlyArray<PastAnswer | null>)
    : [];
}

/**
 * Finds what an endpoint lacks of an address's past. It is asked for
 * what is older than the address's second transaction. It must list the
 * first, with its time, and hold it, with what it did. Then it is asked
 * for a page of the whole list, as the app asks for one.
 *
 * @param ask - Sends one request.
 * @param past - The address, its first two transactions, and the page.
 * @returns What it lacks, for a person; `null` when nothing.
 */
async function lackOf(ask: Ask, past: PastCheck): Promise<string | null> {
  const { address, page } = past;
  const [oldest, second] = past.firstTransactions;
  const isOldest = (entry: PastAnswer | null): boolean =>
    entry?.signature === oldest;
  const first = entriesOf(
    await ask("getSignaturesForAddress", [
      address,
      { before: second, limit: 1, commitment: "finalized" },
    ]),
  ).find(isOldest);
  if (first === undefined) {
    return PARTLY;
  }
  if ((first?.blockTime ?? null) === null) {
    return NO_TIME;
  }
  const held = (await ask("getTransaction", [
    oldest,
    { commitment: "finalized", maxSupportedTransactionVersion: 0 },
  ])) as PastAnswer | null;
  if (held === null) {
    return PARTLY;
  }
  if ((held.meta ?? null) === null) {
    return NO_OUTCOME;
  }
  const listed = entriesOf(
    await ask("getSignaturesForAddress", [
      address,
      { limit: page.asked, commitment: "finalized" },
    ]),
  );
  return listed.length >= page.fewest || listed.some(isOldest)
    ? null
    : `it lists ${listed.length} transactions at a time, and the app ` +
        `needs ${page.fewest} or more`;
}

/**
 * Asks whether an endpoint can answer for an address's whole past.
 *
 * @param ask - Sends one request.
 * @param past - The address, and what the endpoint must have of it.
 * @returns `null` when it can, or why not.
 */
async function keepsPast(ask: Ask, past: PastCheck): Promise<Health | null> {
  try {
    const reason = await lackOf(ask, past);
    return reason === null ? null : { kind: "unhealthy", reason };
  } catch (error) {
    if (!(error instanceof RpcAnswerError)) {
      return { kind: "unreachable", reason: messageOf(error) };
    }
    return {
      kind: "unhealthy",
      reason: NOT_HELD.has(error.code)
        ? PARTLY
        : `${ASKED_FOR_PAST}: ${error.message}`,
    };
  }
}

/**
 * Checks an endpoint.
 *
 * @param ask - Sends one request to it.
 * @param expect - The genesis hash, the slot floor, the lag allowed,
 *   and what it must keep of the past.
 * @param previous - The highest slot its checks have read so far, if
 *   any.
 * @returns What the check found, and the highest slot read now; `null`
 *   when this check read none.
 */
export async function checkHealth(
  ask: Ask,
  expect: HealthExpectations,
  previous: SlotReading | null,
): Promise<{ readonly health: Health; readonly reading: SlotReading | null }> {
  let genesis: unknown;
  try {
    genesis = await ask("getGenesisHash", []);
  } catch (error) {
    return {
      health: { kind: "unreachable", reason: messageOf(error) },
      reading: null,
    };
  }
  if (genesis !== expect.genesisHash) {
    /*- A genesis hash is written as an address is: base58, 32 bytes. */
    return {
      health:
        typeof genesis === "string" && isAddress(genesis)
          ? { kind: "wrong-network", genesis }
          : { kind: "unreachable", reason: NOT_RPC },
      reading: null,
    };
  }
  const node = await nodeHealth(ask);
  if (node !== null) {
    return { health: node, reading: null };
  }
  let slot: bigint;
  try {
    slot = slotOf(await ask("getSlot", [{ commitment: "confirmed" }]));
  } catch (error) {
    return {
      health: { kind: "unreachable", reason: messageOf(error) },
      reading: null,
    };
  }
  if (slot === 0n) {
    return {
      health: {
        kind: "unhealthy",
        reason: "it does not say which slot it has got to",
      },
      reading: null,
    };
  }
  const atMs = expect.now();
  const reading =
    previous !== null && slot <= previous.slot ? previous : { slot, atMs };
  const behind = expect.floor - slot;
  if (behind > BigInt(expect.maxSlotLag)) {
    return {
      health: { kind: "unhealthy", reason: `${behind} slots behind` },
      reading,
    };
  }
  if (atMs - reading.atMs >= STUCK_AFTER_MS) {
    return {
      health: { kind: "unhealthy", reason: `slot stuck at ${reading.slot}` },
      reading,
    };
  }
  const forgets =
    expect.past === null ? null : await keepsPast(ask, expect.past);
  return { health: forgets ?? { kind: "healthy", slot }, reading };
}

/**
 * Describes a check's finding for the log.
 *
 * @param health - What it found.
 * @returns Such as `healthy, slot 193579786`.
 */
export function describeHealth(health: Health): string {
  switch (health.kind) {
    case "healthy":
      return `healthy, slot ${health.slot}`;
    case "wrong-network":
      return `serves another network (genesis ${health.genesis})`;
    case "unhealthy":
      return `unhealthy: ${health.reason}`;
    case "unreachable":
      return `unreachable: ${health.reason}`;
  }
}
