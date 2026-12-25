/**
 * Test helper: the first bytes of a PNG image, built in code, so no
 * test needs an image file.
 *
 * A PNG file begins with a signature of eight bytes. Its first chunk
 * follows: the header, named `IHDR`, which gives the image's width and
 * height as two unsigned 32-bit numbers, the most significant byte
 * first. A chunk is its data's length (four bytes), its name (four),
 * its data, and a CRC-32 of the name and the data (four). The header's
 * data is thirteen bytes: the width, the height, the bit depth, the
 * color type, and three more bytes that are zero here.
 *
 * @module
 */
import { crc32 } from "node:zlib";

/** The eight bytes every PNG file begins with. */
const SIGNATURE: ReadonlyArray<number> = [
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
];

/** The header chunk's name, `IHDR`, as bytes. */
const HEADER_NAME: ReadonlyArray<number> = [0x49, 0x48, 0x44, 0x52];

/** How many bytes the header chunk's data has. */
const HEADER_DATA_BYTES = 13;

/** How many bytes the signature and the header chunk take together. */
export const PNG_HEADER_BYTES = 33;

/**
 * Builds a PNG's signature and header chunk, which say how large the
 * image is.
 *
 * @param width - The width the header gives, in pixels.
 * @param height - The height the header gives, in pixels.
 * @param padding - How many bytes to add after the header. They are
 *   zeros that stand for the image's data, to make a file of a chosen
 *   length; none when omitted.
 * @returns The bytes: {@link PNG_HEADER_BYTES} of them, and the padding.
 */
export function pngBytes(
  width: number,
  height: number,
  padding: number = 0,
): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(PNG_HEADER_BYTES + padding);
  const view = new DataView(bytes.buffer);
  bytes.set(SIGNATURE, 0);
  view.setUint32(8, HEADER_DATA_BYTES);
  bytes.set(HEADER_NAME, 12);
  view.setUint32(16, width);
  view.setUint32(20, height);
  /*- Eight bits a channel, and color type 6: red, green, blue and
      alpha. Compression, filter and interlace stay zero. */
  bytes.set([8, 6], 24);
  view.setUint32(29, crc32(bytes.subarray(12, 29)));
  return bytes;
}
