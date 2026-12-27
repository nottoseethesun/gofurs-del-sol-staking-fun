/**
 * Links to other websites, each opened in a new tab. Where they lead is a
 * setting the server passes on.
 *
 * - **The block explorer** (`ClientInfo.explorer`) shows what the network
 *   holds of an account or a transaction.
 * - **The coin's logo** in the top row leads to a page about the token's
 *   pool on a decentralized exchange (`ClientInfo.liquidityPool`).
 *
 * @module
 */
import type { PageLink } from "../../../lib/config/staking-settings.ts";
import type { ClientInfo } from "./client-info.ts";
import { elide } from "./format.ts";

/**
 * The explorer's page of an account.
 *
 * @param info - What the server told the page when it opened.
 * @param address - The account's address.
 * @returns The page's address.
 */
export function addressPage(info: ClientInfo, address: string): string {
  return info.explorer.address.replace(
    "{address}",
    encodeURIComponent(address),
  );
}

/**
 * The explorer's page of a transaction.
 *
 * @param info - What the server told the page when it opened.
 * @param signature - The transaction's signature.
 * @returns The page's address.
 */
export function transactionPage(info: ClientInfo, signature: string): string {
  return info.explorer.transaction.replace(
    "{signature}",
    encodeURIComponent(signature),
  );
}

/**
 * Makes a link show an account, and lead to its page on the explorer.
 *
 * @param link - The link.
 * @param info - What the server told the page when it opened.
 * @param address - The account's address.
 * @param whole - Whether to write the whole address; shortened when
 *   `false`.
 */
export function showAddress(
  link: HTMLAnchorElement,
  info: ClientInfo,
  address: string,
  whole = false,
): void {
  link.href = addressPage(info, address);
  link.textContent = whole ? address : elide(address);
  link.title = `${address}: opens on ${info.explorer.name}, in a new tab`;
}

/**
 * Makes a link show a transaction, and lead to its page on the
 * explorer.
 *
 * @param link - The link.
 * @param info - What the server told the page when it opened.
 * @param signature - The transaction's signature.
 */
export function showTransaction(
  link: HTMLAnchorElement,
  info: ClientInfo,
  signature: string,
): void {
  link.href = transactionPage(info, signature);
  link.textContent = elide(signature);
  link.title = `${signature}: opens on ${info.explorer.name}, in a new tab`;
}

/**
 * Makes a link that has a picture, and no words, lead to a page. Its name,
 * for a pointer and for a screen reader, says what the page is and which
 * website has it.
 *
 * @param link - The link.
 * @param page - What the page is, and its address.
 */
export function leadTo(link: HTMLAnchorElement, page: PageLink): void {
  link.href = page.url;
  link.title = `${page.label}: opens on ${new URL(page.url).host}, in a new tab`;
  link.setAttribute("aria-label", link.title);
}
