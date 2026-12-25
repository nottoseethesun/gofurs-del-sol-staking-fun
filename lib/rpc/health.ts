/**
 * The health check an rpc endpoint must pass. It comes before selection
 * moves to the endpoint, or returns to the first endpoint. It also
 * comes before the decider holds every request.
 *
 * Three questions, each one request:
 *
 * 1. **Is it the right network?** `getGenesisHash` must answer the
 *    network's hash. An endpoint serving another chain is never used.
 *    Its answers would describe accounts that do not exist here.
 * 2. **Does the node call itself healthy?** `getHealth` must answer
 *    "ok". A node behind the cluster answers -32005. A gateway that
 *    does not serve the method answers -32601. Such a gateway says
 *    nothing about the node, and passes.
 * 3. **Is it current?** Its confirmed slot comes from `getSlot`. It
 *    must be within `maxSlotLag` of the highest confirmed slot the
 *    decider has seen. It must have moved when read a second or more
 *    after the endpoint's last check.
 *
 * A request that fails outright makes the endpoint unreachable. Probes
 * are never retried and never counted toward the failure rate. They ask
 * about the endpoint. They are not work a caller asked for.
 *
 * @module
 */

/** What a check found. */
export type Health =
  | { readonly kind: "healthy"; readonly slot: bigint }
  | { readonly kind: "wrong-network"; readonly genesis: string }
  | { readonly kind: "unhealthy"; readonly reason: string }
  | { readonly kind: "unreachable"; readonly reason: string };

/** An endpoint's slot at its last check, and when. */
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

/** What a check compares against. */
export interface HealthExpectations {
  /** The network's genesis hash. */
  readonly genesisHash: string;
  /** How far behind the highest slot seen an endpoint may be. */
  readonly maxSlotLag: number;
  /** The highest confirmed slot the decider has seen. */
  readonly floor: bigint;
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

/** The code a gateway answers for a method it does not serve. */
const METHOD_NOT_FOUND = -32601;

/**
 * Describes a thrown value.
 *
 * @param error - Anything thrown.
 * @returns Its message.
 */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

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
      : { kind: "unhealthy", reason: `getHealth answered ${String(answer)}` };
  } catch (error) {
    if (error instanceof RpcAnswerError) {
      return error.code === METHOD_NOT_FOUND
        ? null
        : { kind: "unhealthy", reason: error.message };
    }
    return { kind: "unreachable", reason: messageOf(error) };
  }
}

/**
 * Checks an endpoint.
 *
 * @param ask - Sends one request to it.
 * @param expect - The genesis hash, the slot floor, the lag allowed.
 * @param previous - Its slot at its last check, if any.
 * @returns What the check found, and its slot now, when it read one.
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
    return {
      health: { kind: "wrong-network", genesis: String(genesis) },
      reading: null,
    };
  }
  const node = await nodeHealth(ask);
  if (node !== null) {
    return { health: node, reading: null };
  }
  let slot: bigint;
  try {
    slot = BigInt(String(await ask("getSlot", [{ commitment: "confirmed" }])));
  } catch (error) {
    return {
      health: { kind: "unreachable", reason: messageOf(error) },
      reading: null,
    };
  }
  const reading = { slot, atMs: expect.now() };
  const behind = expect.floor - slot;
  if (behind > BigInt(expect.maxSlotLag)) {
    return {
      health: { kind: "unhealthy", reason: `${behind} slots behind` },
      reading,
    };
  }
  if (
    previous !== null &&
    reading.atMs - previous.atMs >= 1_000 &&
    slot <= previous.slot
  ) {
    return {
      health: { kind: "unhealthy", reason: `slot stuck at ${slot}` },
      reading,
    };
  }
  return { health: { kind: "healthy", slot }, reading };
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
