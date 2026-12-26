/**
 * What the address of an rpc service and a person's key to one look
 * like, and how many a list holds.
 *
 * The files in `config/` are held to these (`schema.ts`,
 * `rpc-settings.ts`), and so is what a person sets in the app's
 * Settings menu (`own-settings.ts`). The menu's part runs in the
 * browser. So this module imports nothing, and the client's bundle
 * carries no more than what is here.
 *
 * @module
 */

/** The most endpoints one list may hold. */
export const MAX_ENDPOINTS = 10;

/** The longest address of a person's own provider, in characters. */
export const LONGEST_ADDRESS = 2_048;

/**
 * The longest name of a provider of the chain's past, in characters. One
 * a person adds is named by its host, with a port and a number.
 */
export const LONGEST_NAME = 300;

/** What a key to an rpc service looks like. */
const PROVIDER_KEY_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

/**
 * Tells whether a text looks like a key to an rpc service: 8 to 64
 * letters, digits, dashes and underscores. A seed phrase does not, and
 * neither does a wallet's secret key, which is longer.
 *
 * @param text - The text.
 * @returns Whether it may be such a key.
 */
export function isProviderKey(text: string): boolean {
  return PROVIDER_KEY_PATTERN.test(text);
}

/**
 * Tells whether a string is an https url.
 *
 * @param value - The string.
 * @returns Whether it parses, as https.
 */
export function isHttpsUrl(value: string): boolean {
  return URL.canParse(value) && new URL(value).protocol === "https:";
}

/**
 * Tells whether a string is the https url of an endpoint, with no slot
 * left in it that a key belongs in.
 *
 * @param value - The string.
 * @returns Whether it is.
 */
export function isEndpointUrl(value: string): boolean {
  return isHttpsUrl(value) && !value.includes("{");
}
