/**
 * The settings about the coin's logo: `config/defaults/token-logo.json`,
 * with this machine's override merged, checked and typed.
 *
 * The file says where the build fetches the logo from, what the file
 * must keep within, and the text the page writes in front of an amount
 * when no logo is saved.
 *
 * @module
 */
import type { SchemaObject } from "ajv/dist/2020.js";
import type { ReadConfigText } from "./load.ts";
import {
  ADDRESS_SLOT,
  ADDRESS_URL_TEMPLATE,
  loadChecked,
  strictObject,
  whole,
} from "./schema.ts";

/** The coin logo's settings. */
export interface LogoSettings {
  /** Where the logo is fetched from, with the token's mint filled in. */
  readonly url: string;
  /** What the page writes in front of an amount without a logo. */
  readonly text: string;
  /** The most bytes the logo's file may have. */
  readonly maxBytes: number;
  /** The most pixels its width, or its height, may have. */
  readonly maxPixels: number;
  /** How long the fetch may take, in milliseconds. */
  readonly timeoutMs: number;
}

/**
 * `token-logo.json`'s schema.
 *
 * @returns The schema.
 */
export function tokenLogoFileSchema(): SchemaObject {
  return strictObject({
    url: ADDRESS_URL_TEMPLATE,
    text: {
      type: "string",
      minLength: 1,
      maxLength: 16,
      pattern: "^[^/\\s][^\\s]*$",
      description: "text without spaces that does not begin with a slash",
    },
    maxKilobytes: whole(1, 4_096),
    maxPixels: whole(16, 4_096),
    timeoutSeconds: whole(1, 120),
  });
}

/**
 * Loads the coin logo's settings.
 *
 * @param mint - The staked token's mint, which the address names.
 * @param read - Reads a config file's text.
 * @returns The settings.
 * @throws {ConfigError} When `token-logo.json` breaks its schema.
 */
export function loadLogoSettings(
  mint: string,
  read: ReadConfigText,
): LogoSettings {
  const file = loadChecked<{
    readonly url: string;
    readonly text: string;
    readonly maxKilobytes: number;
    readonly maxPixels: number;
    readonly timeoutSeconds: number;
  }>("token-logo.json", tokenLogoFileSchema(), read);
  return {
    url: file.url.replace(ADDRESS_SLOT, mint),
    text: file.text,
    maxBytes: file.maxKilobytes * 1_024,
    maxPixels: file.maxPixels,
    timeoutMs: file.timeoutSeconds * 1_000,
  };
}
