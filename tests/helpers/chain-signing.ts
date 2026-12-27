/**
 * Test helper: a wallet whose key is made while a test runs, and the
 * transactions such a wallet hands back to the app: signed as they
 * were prepared, or changed in the ways a wallet can change one.
 *
 * No key and no signature is written here. A wallet's key is worked
 * out from one repeated byte, and a made-up signature from 64 bytes
 * that are all zero but the last. The repository is scanned for keys,
 * and neither is one.
 *
 * A transaction's bytes are laid out as the network reads them: the
 * number of signatures, each signature of 64 bytes, then the message.
 *
 * @module
 */
import assert from "node:assert/strict";
import {
  appendTransactionMessageInstructions,
  blockhash as toBlockhash,
  compileTransaction,
  createKeyPairFromPrivateKeyBytes,
  createTransactionMessage,
  decompileTransactionMessage,
  getAddressFromPublicKey,
  getBase58Decoder,
  getBase64EncodedWireTransaction,
  getBase64Encoder,
  getCompiledTransactionMessageDecoder,
  getCompiledTransactionMessageEncoder,
  getTransactionDecoder,
  getTransactionEncoder,
  pipe,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
  signBytes,
  signTransaction,
  type Address,
  type Base64EncodedWireTransaction,
  type Instruction,
  type Transaction,
} from "@solana/kit";
import type { TxView } from "../../lib/chain/tx-tracker.ts";
import { dummyAddress } from "./addresses.ts";

/** A key pair, as kit makes one. */
type KeyPair = Awaited<ReturnType<typeof createKeyPairFromPrivateKeyBytes>>;

/** A message, as a transaction's bytes hold it. */
type CompiledMessage = ReturnType<
  ReturnType<typeof getCompiledTransactionMessageDecoder>["decode"]
>;

/** A message, as a test reads it: its payer, blockhash and instructions. */
export type ReadMessage = ReturnType<typeof decompileTransactionMessage>;

/** A wallet that signs in a test. */
export interface TestWallet {
  /** Its address. */
  readonly address: Address;
  /** Its key pair, made while the test runs. */
  readonly keys: KeyPair;
}

/** What a test sets of a transaction's message. */
export interface MessageOptions {
  /** The message's version; `legacy` when omitted. */
  readonly version?: "legacy" | 0 | 1;
  /** Its blockhash; the fake chain's own when omitted. */
  readonly blockhash?: string;
}

/**
 * Makes a wallet. Its key is worked out from one repeated byte, so
 * the same byte gives the same wallet in every run.
 *
 * @param fill - The byte the key's seed repeats; each gives another
 *   wallet.
 * @returns The wallet.
 */
export async function testWallet(fill = 7): Promise<TestWallet> {
  const keys = await createKeyPairFromPrivateKeyBytes(
    new Uint8Array(32).fill(fill),
  );
  return { address: await getAddressFromPublicKey(keys.publicKey), keys };
}

/**
 * A signature that is none: 64 bytes, all zero but the last. It has a
 * signature's form, which is all a status read asks of one.
 *
 * @param n - Which one, 1 to 255.
 * @returns The signature, in base58.
 */
export function dummySignature(n: number): string {
  const bytes = new Uint8Array(64);
  bytes[63] = n;
  return getBase58Decoder().decode(bytes);
}

/**
 * Compiles a transaction, unsigned.
 *
 * @param payer - The wallet that pays.
 * @param instructions - Its instructions, in order.
 * @param options - The message's version and blockhash.
 * @returns The transaction.
 */
function compiled(
  payer: Address,
  instructions: ReadonlyArray<Instruction>,
  options: MessageOptions,
): Transaction {
  const lifetime = {
    blockhash: toBlockhash(options.blockhash ?? dummyAddress(9)),
    lastValidBlockHeight: 1_050n,
  };
  return compileTransaction(
    pipe(
      createTransactionMessage({ version: options.version ?? "legacy" }),
      (m) => setTransactionMessageFeePayer(payer, m),
      (m) => setTransactionMessageLifetimeUsingBlockhash(lifetime, m),
      (m) => appendTransactionMessageInstructions(instructions, m),
    ),
  );
}

/**
 * A transaction no wallet has signed, as bytes.
 *
 * @param payer - The wallet that pays.
 * @param instructions - Its instructions, in order.
 * @param options - The message's version and blockhash.
 * @returns The bytes, with zeros where the signature goes.
 */
export function unsignedBytes(
  payer: Address,
  instructions: ReadonlyArray<Instruction>,
  options: MessageOptions = {},
): Uint8Array {
  return Uint8Array.from(
    getTransactionEncoder().encode(compiled(payer, instructions, options)),
  );
}

/**
 * A transaction no wallet has signed, as the app hands one to a
 * wallet.
 *
 * @param payer - The wallet that pays.
 * @param instructions - Its instructions, in order.
 * @param options - The message's version and blockhash.
 * @returns The transaction, in base64.
 */
export function unsignedWire(
  payer: Address,
  instructions: ReadonlyArray<Instruction>,
  options: MessageOptions = {},
): Base64EncodedWireTransaction {
  return getBase64EncodedWireTransaction(
    compiled(payer, instructions, options),
  );
}

/**
 * A transaction a wallet made and signed, as bytes. The wallet pays.
 *
 * @param wallet - The wallet.
 * @param instructions - Its instructions, in order.
 * @param options - The message's version and blockhash.
 * @returns The signed bytes.
 */
export async function signedBytes(
  wallet: TestWallet,
  instructions: ReadonlyArray<Instruction>,
  options: MessageOptions = {},
): Promise<Uint8Array> {
  const signed = await signTransaction(
    [wallet.keys],
    compiled(wallet.address, instructions, options),
  );
  return Uint8Array.from(getTransactionEncoder().encode(signed));
}

/**
 * Signs a transaction as the app prepared it, changing nothing.
 *
 * @param wallet - The wallet, which the transaction names as its payer.
 * @param view - The transaction, as the page is given it.
 * @returns The signed bytes.
 */
export async function signView(
  wallet: TestWallet,
  { unsigned }: Pick<TxView, "unsigned">,
): Promise<Uint8Array> {
  assert.ok(unsigned !== null, "the transaction waits for no signature");
  const signed = await signTransaction(
    [wallet.keys],
    getTransactionDecoder().decode(getBase64Encoder().encode(unsigned)),
  );
  return Uint8Array.from(getTransactionEncoder().encode(signed));
}

/**
 * Reads the message of a transaction's bytes, as they hold it.
 *
 * @param bytes - The transaction.
 * @returns Its message, with each account named by its place.
 */
function compiledMessageOf(bytes: Uint8Array): CompiledMessage {
  return getCompiledTransactionMessageDecoder().decode(
    getTransactionDecoder().decode(bytes).messageBytes,
  );
}

/**
 * Reads the message of a transaction in base64: who pays, its
 * blockhash, and each instruction with its accounts named.
 *
 * @param wire - The transaction.
 * @returns Its message.
 */
export function messageOfWire(wire: Base64EncodedWireTransaction): ReadMessage {
  return decompileTransactionMessage(
    compiledMessageOf(Uint8Array.from(getBase64Encoder().encode(wire))),
  );
}

/**
 * Signs a message, and lays the transaction out: one signature, then
 * the message.
 *
 * @param wallet - The wallet that signs.
 * @param message - The message.
 * @returns The signed bytes.
 */
async function signedMessage(
  wallet: TestWallet,
  message: CompiledMessage,
): Promise<Uint8Array> {
  const bytes = getCompiledTransactionMessageEncoder().encode(message);
  const signature = await signBytes(wallet.keys.privateKey, bytes);
  return Uint8Array.of(1, ...signature, ...bytes);
}

/**
 * Changes a transaction to ask for no signature, and takes its
 * signature away.
 *
 * @param bytes - A transaction.
 * @returns The bytes: no signature, then the message, whose first
 *   account is the same wallet as before.
 */
export function withNoSigner(bytes: Uint8Array): Uint8Array {
  const message = compiledMessageOf(bytes);
  return Uint8Array.of(
    0,
    ...getCompiledTransactionMessageEncoder().encode({
      ...message,
      header: { ...message.header, numSignerAccounts: 0 },
    }),
  );
}

/**
 * Signs a transaction again after pointing one instruction's program
 * at another place in the list of accounts. A place past the end of
 * the list names no account.
 *
 * @param wallet - The wallet that signs.
 * @param bytes - A transaction of version `legacy` or 0.
 * @param at - Which instruction, from 0.
 * @param place - The place its program is read from.
 * @returns The signed bytes.
 * @throws {Error} When the transaction is of version 1.
 */
export async function withProgramAt(
  wallet: TestWallet,
  bytes: Uint8Array,
  at: number,
  place: number,
): Promise<Uint8Array> {
  const message = compiledMessageOf(bytes);
  if (message.version === 1) {
    throw new Error("a version 1 message lists its instructions otherwise");
  }
  return signedMessage(wallet, {
    ...message,
    instructions: message.instructions.map((instruction, index) =>
      index === at
        ? { ...instruction, programAddressIndex: place }
        : instruction,
    ),
  });
}

/**
 * Signs a transaction again after making it name an account through a
 * lookup table.
 *
 * @param wallet - The wallet that signs.
 * @param bytes - A transaction of version 0.
 * @returns The signed bytes.
 * @throws {Error} When the transaction is of another version.
 */
export async function withLookupTable(
  wallet: TestWallet,
  bytes: Uint8Array,
): Promise<Uint8Array> {
  const message = compiledMessageOf(bytes);
  if (message.version !== 0) {
    throw new Error("only a version 0 message names a lookup table");
  }
  return signedMessage(wallet, {
    ...message,
    addressTableLookups: [
      {
        lookupTableAddress: dummyAddress(40),
        writableIndexes: [0],
        readonlyIndexes: [],
      },
    ],
  });
}
