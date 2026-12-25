/**
 * Bytes as base64 text, and back, with what both a browser and Node
 * have built in. The page carries a transaction's bytes to and from
 * its server this way.
 *
 * @module
 */

/**
 * Reads base64 text.
 *
 * @param text - The text.
 * @returns The bytes.
 * @throws When the text is not base64.
 */
export function bytesOfBase64(text: string): Uint8Array {
  return Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0));
}

/**
 * Writes bytes as base64 text.
 *
 * @param bytes - The bytes.
 * @returns The text.
 */
export function base64Of(bytes: Uint8Array): string {
  let letters = "";
  for (const byte of bytes) {
    letters += String.fromCharCode(byte);
  }
  return btoa(letters);
}
