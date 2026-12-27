/**
 * What the server says of an address that it does not know.
 *
 * The client asks only for addresses that its own server knows. So a
 * refusal in these words says that the two are not of one version: a tab
 * that was opened before the app was updated, or a server that was not
 * started again since the app was built anew. The client tells the two
 * apart from every other refusal by them (`lib/ui/api.ts`).
 *
 * @module
 */

/** What the server answers, with status 404. */
export const UNKNOWN_ADDRESS = "Not found.";
