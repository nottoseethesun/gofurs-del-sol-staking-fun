/**
 * Reads the transaction a wallet signed, and checks it is the one the
 * app prepared.
 *
 * A wallet may change a transaction before it signs: some add
 * instructions that guard the wallet's balances, and some set their
 * own fee. So the signed bytes, not the prepared ones, are what the
 * app sends. This module takes from them the signature, the blockhash
 * and each instruction's program.
 *
 * The app sends nothing it did not ask for. Each planned instruction
 * must be in the signed transaction as it was planned: the same
 * program, the same accounts in the same order, the same data. And the
 * wallet that pays must be the wallet the transaction was prepared
 * for.
 *
 * The signature is checked here too, against the wallet's address. The
 * network checks it in any case. But a made-up one that the app took for
 * the wallet's would stand in the way of the wallet's own.
 *
 * @module
 */
import { createPublicKey, verify } from "node:crypto";
import {
  getAddressEncoder,
  getBase58Decoder,
  getBase64Decoder,
  getCompiledTransactionMessageDecoder,
  getTransactionDecoder,
  type Address,
  type Base64EncodedWireTransaction,
  type Instruction,
  type ReadonlyUint8Array,
} from "@solana/kit";
import { UserError } from "../user-error.ts";

/** The longest a transaction may be, in bytes. */
export const MAX_TRANSACTION_BYTES = 1232;

/** A transaction a wallet signed. */
export interface SignedTransaction {
  /** The signed bytes, as the network takes them. */
  readonly wire: Base64EncodedWireTransaction;
  /** Its signature, which names it on the chain. */
  readonly signature: string;
  /** Its blockhash. */
  readonly blockhash: string;
  /** Each instruction's program, in the transaction's order. */
  readonly programs: ReadonlyArray<Address>;
}

/** One instruction of a signed transaction, with its accounts named. */
interface ReadInstruction {
  readonly program: Address | undefined;
  readonly accounts: ReadonlyArray<Address | undefined>;
  readonly data: ReadonlyUint8Array;
}

/**
 * Says the wallet's answer cannot be sent.
 *
 * @param why - What is wrong with it.
 * @returns The error; nothing was sent.
 */
function refused(why: string): UserError {
  return new UserError(`${why} Nothing was sent.`, 422);
}

/**
 * Whether two runs of bytes are the same.
 *
 * @param a - One.
 * @param b - The other.
 * @returns `true` when they match byte for byte.
 */
function sameBytes(a: ReadonlyUint8Array, b: ReadonlyUint8Array): boolean {
  return a.length === b.length && a.every((byte, at) => byte === b[at]);
}

/**
 * Whether a signed instruction is a planned one, unchanged.
 *
 * @param signed - The signed transaction's instruction.
 * @param planned - The planned instruction.
 * @returns `true` when program, accounts and data all match.
 */
function isPlanned(signed: ReadInstruction, planned: Instruction): boolean {
  const accounts = planned.accounts ?? [];
  return (
    signed.program === planned.programAddress &&
    signed.accounts.length === accounts.length &&
    accounts.every((account, at) => signed.accounts[at] === account.address) &&
    sameBytes(signed.data, planned.data ?? new Uint8Array())
  );
}

/**
 * Reads a signed transaction, and checks it against what was planned.
 *
 * @param bytes - The signed transaction, as the wallet returned it.
 * @param wallet - The wallet the transaction was prepared for.
 * @param planned - The planned instructions.
 * @returns The signed transaction.
 * @throws {UserError} When the bytes are no transaction, the wallet did
 *   not sign it, or a planned instruction is missing or changed.
 */
export function readSigned(
  bytes: Uint8Array,
  wallet: Address,
  planned: ReadonlyArray<Instruction>,
): SignedTransaction {
  if (bytes.length === 0 || bytes.length > MAX_TRANSACTION_BYTES) {
    throw refused("The wallet returned something that is not a transaction.");
  }
  const { instructions, payer, signature, message, blockhash } = decoded(bytes);
  if (payer !== wallet) {
    throw refused(
      "The wallet signed with another account than the one connected.",
    );
  }
  if (signature === null) {
    throw refused("The wallet returned the transaction unsigned.");
  }
  if (!isSignedBy(wallet, signature, message)) {
    throw refused("The signature on the transaction is not the wallet's.");
  }
  let from = 0;
  for (const instruction of planned) {
    const at = instructions.findIndex(
      (signed, index) => index >= from && isPlanned(signed, instruction),
    );
    if (at < 0) {
      throw refused(
        "The wallet returned a different transaction from the one " +
          "that was prepared.",
      );
    }
    from = at + 1;
  }
  const programs = instructions.map((instruction) => instruction.program);
  if (programs.some((program) => program === undefined)) {
    throw refused("The wallet returned a transaction that cannot be read.");
  }
  return {
    wire: getBase64Decoder().decode(bytes) as Base64EncodedWireTransaction,
    signature: getBase58Decoder().decode(signature),
    blockhash,
    programs: programs.filter((program) => program !== undefined),
  };
}

/**
 * Whether a signature over a message is a wallet's.
 *
 * @param wallet - The wallet: its address is its public key.
 * @param signature - The signature's bytes.
 * @param message - The message's bytes.
 * @returns `true` when the wallet's key made it.
 */
function isSignedBy(
  wallet: Address,
  signature: Uint8Array,
  message: Uint8Array,
): boolean {
  const key = createPublicKey({
    format: "jwk",
    key: {
      kty: "OKP",
      crv: "Ed25519",
      x: Buffer.from(getAddressEncoder().encode(wallet)).toString("base64url"),
    },
  });
  return verify(null, message, key, signature);
}

/**
 * Decodes a signed transaction's bytes.
 *
 * @param bytes - The bytes.
 * @returns Its instructions with their accounts named, the wallet that
 *   pays, that wallet's signature when present, the message it is a
 *   signature of, and the blockhash.
 * @throws {UserError} When the bytes are no transaction, or it names
 *   accounts through a lookup table, which the app cannot check.
 */
function decoded(bytes: Uint8Array): {
  readonly instructions: ReadonlyArray<ReadInstruction>;
  readonly payer: Address | undefined;
  readonly signature: Uint8Array | null;
  readonly message: Uint8Array;
  readonly blockhash: string;
} {
  try {
    const transaction = getTransactionDecoder().decode(bytes);
    const message = getCompiledTransactionMessageDecoder().decode(
      transaction.messageBytes,
    );
    if (
      message.version === 1 ||
      ("addressTableLookups" in message &&
        (message.addressTableLookups?.length ?? 0) > 0)
    ) {
      throw refused(
        "The wallet returned a transaction in a form the app cannot check.",
      );
    }
    const accounts = message.staticAccounts;
    const payer = accounts[0];
    const signed = payer === undefined ? null : transaction.signatures[payer];
    return {
      instructions: message.instructions.map((instruction) => ({
        program: accounts[instruction.programAddressIndex],
        accounts: (instruction.accountIndices ?? []).map(
          (index) => accounts[index],
        ),
        data: instruction.data ?? new Uint8Array(),
      })),
      payer,
      signature:
        signed === null || signed === undefined || signed.every((b) => b === 0)
          ? null
          : Uint8Array.from(signed),
      message: Uint8Array.from(transaction.messageBytes),
      blockhash: message.lifetimeToken,
    };
  } catch (error) {
    if (error instanceof UserError) {
      throw error;
    }
    throw refused("The wallet returned something that is not a transaction.");
  }
}
