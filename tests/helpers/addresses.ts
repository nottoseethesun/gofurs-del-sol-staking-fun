/**
 * Test helper: distinct, valid addresses that are not real ones.
 *
 * The secret scanner flags any string with enough entropy, and a real
 * address has plenty. These are 32 bytes, all zero but the last. So
 * they encode as base58 that is almost all `1`s. That is valid for
 * every address check, and low in entropy.
 *
 * @module
 */
import { getAddressDecoder, type Address } from "@solana/kit";

/**
 * Builds a dummy address.
 *
 * @param n - Which one, 0 to 255. 0 is the System Program's address;
 *   1 gives `11111111111111111111111111111112`, and so on.
 * @returns The address, in base58.
 */
export function dummyAddress(n: number): Address {
  const bytes = new Uint8Array(32);
  bytes[31] = n;
  return getAddressDecoder().decode(bytes);
}
