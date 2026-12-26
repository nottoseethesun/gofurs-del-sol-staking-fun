/**
 * A past transaction, as far as the app reads one: which programs it
 * called, with which accounts and data, and which token transfers each
 * call made.
 *
 * An rpc endpoint lists a transaction's instructions in two forms. One
 * it parsed itself, as it does for the token program, comes as a name
 * and its fields. Any other comes as the program, the accounts and the
 * data: that is a call. The instructions a program made on its own
 * behalf are listed apart, under the number of the instruction that
 * caused them, each with how deep it ran. This module puts each call
 * together with the token transfers made beneath it, and reads nothing
 * else.
 *
 * A call may itself be made by another program, as when a wallet acts
 * through a multisig. So a call is read at any depth, and the
 * transfers that are its own are those listed after it at a greater
 * depth, up to the next instruction as shallow as the call.
 *
 * An endpoint can hold a transaction, and not what running it did. Such
 * a record would tell of a claim that paid nothing, or hide one that
 * worked. So it is no answer: the transaction counts as not found.
 *
 * It is a pure function of what the endpoint sent, so tests pass
 * transactions saved from the chain.
 *
 * @module
 */
import { getBase58Encoder } from "@solana/kit";

/** An instruction, as an rpc endpoint lists one. */
export interface ListedInstruction {
  /** The program it called. */
  readonly programId: string;
  /** Its accounts, when the endpoint did not parse it. */
  readonly accounts?: ReadonlyArray<string>;
  /** Its data in base58, when the endpoint did not parse it. */
  readonly data?: string;
  /** Its name and fields, when the endpoint parsed it. */
  readonly parsed?: unknown;
  /** How deep it ran: 1 for an instruction of the transaction itself. */
  readonly stackHeight?: number | null;
}

/** A transaction, as an rpc endpoint lists one in parsed form. */
export interface ListedTransaction {
  /** The slot of its block. */
  readonly slot: bigint;
  /** When its block was made: seconds since 1970; `null` when unknown. */
  readonly blockTime: bigint | null;
  /** What running it did; `null` when the endpoint kept none of it. */
  readonly meta: {
    /** Why it failed; `null` when it did not. */
    readonly err: unknown;
    /**
     * The instructions its programs made, by the instruction that
     * caused them; `null` when the endpoint kept no record of them.
     */
    readonly innerInstructions?: ReadonlyArray<{
      readonly index: number;
      readonly instructions: ReadonlyArray<ListedInstruction>;
    }> | null;
  } | null;
  /** The transaction itself. */
  readonly transaction: {
    readonly message: {
      readonly instructions: ReadonlyArray<ListedInstruction>;
    };
  };
}

/** A token transfer inside a past transaction. */
export interface PastTransfer {
  /** The token account the tokens left. */
  readonly source: string;
  /** The token account they arrived in. */
  readonly destination: string;
  /** How many, in the token's smallest unit. */
  readonly amount: bigint;
}

/** One call of a program in a past transaction. */
export interface PastCall {
  /** The program called. */
  readonly program: string;
  /** Its accounts, in order. */
  readonly accounts: ReadonlyArray<string>;
  /** Its data. */
  readonly data: Uint8Array;
  /** The token transfers made beneath it, in order. */
  readonly transfers: ReadonlyArray<PastTransfer>;
}

/** A past transaction, as far as the app reads one. */
export interface PastTransaction {
  /** Its signature. */
  readonly signature: string;
  /** The slot of its block. */
  readonly slot: bigint;
  /** When its block was made: seconds since 1970; `null` when unknown. */
  readonly blockTime: bigint | null;
  /** Whether it failed. */
  readonly failed: boolean;
  /** Each call in it, at any depth, in order. */
  readonly calls: ReadonlyArray<PastCall>;
}

/** The depth of an instruction the transaction itself lists. */
const TOP_DEPTH = 1;

/** The names the token program's parser gives a transfer. */
const TRANSFER_NAMES: ReadonlySet<string> = new Set([
  "transfer",
  "transferChecked",
]);

/**
 * Reads a field of a value that may be anything.
 *
 * @param value - The value.
 * @param key - The field's name.
 * @returns The field; `undefined` when the value is no object, or has
 *   no such field.
 */
function field(value: unknown, key: string): unknown {
  return typeof value === "object" && value !== null && key in value
    ? (value as Readonly<Record<string, unknown>>)[key]
    : undefined;
}

/**
 * Reads an amount of whole digits.
 *
 * @param value - The digits, as the endpoint gave them.
 * @returns The amount; `null` when the value is not whole digits.
 */
function digits(value: unknown): bigint | null {
  return typeof value === "string" && /^\d{1,39}$/.test(value)
    ? BigInt(value)
    : null;
}

/**
 * Reads a token transfer from an instruction the endpoint parsed.
 *
 * @param instruction - The instruction.
 * @returns The transfer; `null` when the instruction is none.
 */
function transferOf(instruction: ListedInstruction): PastTransfer | null {
  const name = field(instruction.parsed, "type");
  if (typeof name !== "string" || !TRANSFER_NAMES.has(name)) {
    return null;
  }
  const info = field(instruction.parsed, "info");
  const source = field(info, "source");
  const destination = field(info, "destination");
  /*- A plain transfer gives its amount. A checked one gives it with
      the token's decimals, a level down. */
  const amount =
    digits(field(info, "amount")) ??
    digits(field(field(info, "tokenAmount"), "amount"));
  return typeof source === "string" &&
    typeof destination === "string" &&
    amount !== null
    ? { source, destination, amount }
    : null;
}

/**
 * Reads a call's data.
 *
 * @param data - The data in base58, as the endpoint gave it.
 * @returns The bytes; none when there is no data, or it is not base58.
 */
function bytesOf(data: string | undefined): Uint8Array {
  if (data === undefined || data === "") {
    return new Uint8Array();
  }
  try {
    return Uint8Array.from(getBase58Encoder().encode(data));
  } catch {
    return new Uint8Array();
  }
}

/**
 * Reads the calls among one of a transaction's instructions and the
 * instructions made beneath it.
 *
 * @param top - The instruction the transaction lists.
 * @param made - The instructions made beneath it, in order.
 * @returns Each call, with the transfers made beneath it.
 */
function callsOf(
  top: ListedInstruction,
  made: ReadonlyArray<ListedInstruction>,
): ReadonlyArray<PastCall> {
  const row = [
    { instruction: top, depth: TOP_DEPTH },
    ...made.map((instruction) => ({
      instruction,
      /*- An endpoint that does not say how deep an instruction ran
          has it one level down. */
      depth: instruction.stackHeight ?? TOP_DEPTH + 1,
    })),
  ];
  return row.flatMap(({ instruction, depth }, at) => {
    if (instruction.parsed !== undefined) {
      return [];
    }
    const transfers: Array<PastTransfer> = [];
    for (const later of row.slice(at + 1)) {
      if (later.depth <= depth) {
        break;
      }
      const transfer = transferOf(later.instruction);
      if (transfer !== null) {
        transfers.push(transfer);
      }
    }
    return [
      {
        program: instruction.programId,
        accounts: [...(instruction.accounts ?? [])],
        data: bytesOf(instruction.data),
        transfers,
      },
    ];
  });
}

/**
 * Puts a listed transaction's calls and their transfers together.
 *
 * @param signature - The transaction's signature.
 * @param listed - The transaction, as the endpoint listed it.
 * @returns The transaction, as far as the app reads one; `null` when
 *   the endpoint does not say what running it did: whether it failed,
 *   or, of one that worked, which instructions its programs made.
 */
export function pastTransaction(
  signature: string,
  listed: ListedTransaction,
): PastTransaction | null {
  const { meta } = listed;
  if (meta === null) {
    return null;
  }
  const failed = meta.err !== null;
  const made = meta.innerInstructions ?? null;
  if (!failed && made === null) {
    return null;
  }
  const inner = new Map(
    (made ?? []).map((group) => [group.index, group.instructions]),
  );
  return {
    signature,
    slot: listed.slot,
    blockTime: listed.blockTime,
    failed,
    calls: listed.transaction.message.instructions.flatMap((instruction, at) =>
      callsOf(instruction, inner.get(at) ?? []),
    ),
  };
}
