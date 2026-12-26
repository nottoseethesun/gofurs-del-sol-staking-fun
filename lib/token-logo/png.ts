/**
 * Tells whether bytes are a PNG image, and how large the image is.
 *
 * The coin's logo is fetched from the internet (`fetch-logo.ts`), so
 * its bytes are checked before they are saved, and again before they
 * are served (`saved-logo.ts`). Only the file's first bytes are read:
 * the signature every PNG begins with, and the header that follows it.
 *
 * @module
 */

/** The eight bytes every PNG file begins with. */
const PNG_SIGNATURE: ReadonlyArray<number> = [
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
];

/** The name of a PNG's first chunk, its header: `IHDR`. */
const HEADER_NAME: ReadonlyArray<number> = [0x49, 0x48, 0x44, 0x52];

/** Where the header's name starts, after the signature and a length. */
const HEADER_NAME_AT = 12;

/** Where the image's width starts; its height follows it. */
const WIDTH_AT = 16;

/** The fewest bytes that hold the signature and the two sizes. */
const HEADER_END = 24;

/** An image's size, in pixels. */
export interface ImageSize {
  /** Its width. */
  readonly width: number;
  /** Its height. */
  readonly height: number;
}

/** What a logo must keep within. */
export interface LogoLimits {
  /** The most bytes the file may have. */
  readonly maxBytes: number;
  /** The most pixels its width, or its height, may have. */
  readonly maxPixels: number;
}

/**
 * Reads a PNG's size from its header.
 *
 * @param bytes - A file's bytes.
 * @returns The image's size; `null` when the bytes are not a PNG.
 */
export function pngSize(bytes: Uint8Array): ImageSize | null {
  const begins = (at: number, expected: ReadonlyArray<number>): boolean =>
    expected.every((byte, index) => bytes[at + index] === byte);
  if (
    bytes.length < HEADER_END ||
    !begins(0, PNG_SIGNATURE) ||
    !begins(HEADER_NAME_AT, HEADER_NAME)
  ) {
    return null;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return {
    width: view.getUint32(WIDTH_AT),
    height: view.getUint32(WIDTH_AT + 4),
  };
}

/**
 * Says what is wrong with a logo's bytes.
 *
 * @param bytes - The file's bytes.
 * @param limits - What a logo must keep within.
 * @returns What is wrong, as the end of a sentence; `null` when the
 *   bytes are a PNG within the limits.
 */
export function logoProblem(
  bytes: Uint8Array,
  limits: LogoLimits,
): string | null {
  if (bytes.length > limits.maxBytes) {
    return `it is larger than ${limits.maxBytes} bytes`;
  }
  const size = pngSize(bytes);
  if (size === null) {
    return "it is not a PNG image";
  }
  const { width, height } = size;
  if (width < 1 || height < 1) {
    return "its header gives it no size";
  }
  if (width > limits.maxPixels || height > limits.maxPixels) {
    return (
      `it is ${width} by ${height} pixels, and the most allowed is ` +
      `${limits.maxPixels} each way`
    );
  }
  return null;
}
