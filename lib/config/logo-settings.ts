/**
 * The settings about the logos of the two tokens, the coin and the
 * staking token: `config/defaults/token-logo.json`, with this machine's
 * override merged, checked and typed.
 *
 * The file says where the build fetches each logo from, what a logo must
 * keep within, and the text the page writes in front of an amount of the
 * coin when it has no logo.
 *
 * @module
 */
import type { SchemaObject } from "ajv/dist/2020.js";
import type { ReadConfigText } from "./load.ts";
import {
  ADDRESS_SLOT,
  ADDRESS_URL_TEMPLATE,
  HTTPS_URL,
  loadChecked,
  strictObject,
  whole,
} from "./schema.ts";

/** The logos' settings. */
export interface LogoSettings {
  /** Where the coin's logo is fetched from, with its mint filled in. */
  readonly url: string;
  /** What the page writes in front of an amount without that logo. */
  readonly text: string;
  /** Where the staking token's logo is fetched from. */
  readonly stakingTokenUrl: string;
  /** The most bytes a logo's file may have. */
  readonly maxBytes: number;
  /** The most pixels its width, or its height, may have. */
  readonly maxPixels: number;
  /** How long the fetch of one logo may take, in milliseconds. */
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
      pattern: "^\\S+$",
      description: "text without spaces",
    },
    stakingTokenUrl: HTTPS_URL,
    maxKilobytes: whole(1, 4_096),
    maxPixels: whole(16, 4_096),
    timeoutSeconds: whole(1, 120),
  });
}

/**
 * Loads the logos' settings.
 *
 * @param mint - The coin's mint, which the address of its logo names.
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
    readonly stakingTokenUrl: string;
    readonly maxKilobytes: number;
    readonly maxPixels: number;
    readonly timeoutSeconds: number;
  }>("token-logo.json", tokenLogoFileSchema(), read);
  return {
    url: file.url.replace(ADDRESS_SLOT, mint),
    text: file.text,
    stakingTokenUrl: file.stakingTokenUrl,
    maxBytes: file.maxKilobytes * 1_024,
    maxPixels: file.maxPixels,
    timeoutMs: file.timeoutSeconds * 1_000,
  };
}
