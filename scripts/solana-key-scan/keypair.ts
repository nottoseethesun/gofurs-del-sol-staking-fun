/**
 * Whether 64 bytes are a Solana keypair, as Solana's CLI and its
 * wallets keep one. `npm run audit:keys` fails when a file of the
 * repository holds one. The keypair is a 32-byte Ed25519 seed, then the
 * public key that seed makes. A signature, an address twice over, or
 * any other 64 bytes holds no such pair. So a scan that checks for the
 * pair flags real keys alone. Node's own crypto derives the public key.
 * Nothing is signed, and the seed is never shown.
 *
 * @module
 */
import { createPrivateKey, createPublicKey } from "node:crypto";

/**
 * The bytes a PKCS #8 Ed25519 private key holds before its 32-byte seed
 * (RFC 8410). They are in hex.
 */
const PKCS8_ED25519_PREFIX = "302e020100300506032b657004220420";

/** A seed's length, and a public key's, in bytes. */
export const HALF_BYTES = 32;

/** A keypair's length, in bytes. */
export const KEYPAIR_BYTES = 2 * HALF_BYTES;

/**
 * Derives the Ed25519 public key a seed makes.
 *
 * @param seed - The 32-byte seed.
 * @returns The 32-byte public key.
 */
export function publicKeyOf(seed: Uint8Array): Uint8Array {
  const pkcs8 = Buffer.concat([Buffer.from(PKCS8_ED25519_PREFIX, "hex"), seed]);
  const spki = createPublicKey(
    createPrivateKey({ key: pkcs8, format: "der", type: "pkcs8" }),
  ).export({ format: "der", type: "spki" });
  return new Uint8Array(spki.subarray(spki.length - HALF_BYTES));
}

/**
 * Says whether 64 bytes are a Solana keypair. That is whether the last
 * 32 are the public key the first 32 make.
 *
 * @param bytes - The bytes.
 * @returns Whether they are.
 */
export function isKeypair(bytes: Uint8Array): boolean {
  if (bytes.length !== KEYPAIR_BYTES) {
    return false;
  }
  return Buffer.from(publicKeyOf(bytes.subarray(0, HALF_BYTES))).equals(
    bytes.subarray(HALF_BYTES),
  );
}
