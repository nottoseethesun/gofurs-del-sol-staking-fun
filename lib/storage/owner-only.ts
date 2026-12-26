/**
 * Who may use what the app writes while it runs: the account that runs
 * it, and no other. What a person set can hold a key to an rpc service,
 * and a log can name their wallets.
 *
 * Windows has no such modes. There a file has the rights of the folder
 * it is in, which is the person's own.
 *
 * @module
 */

/** What only a file's owner may do with it: read it and write it. */
export const OWNER_FILE = 0o600;

/** What only a folder's owner may do with it. */
export const OWNER_FOLDER = 0o700;
