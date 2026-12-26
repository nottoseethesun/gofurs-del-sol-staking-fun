/**
 * The command behind `npm run audit:keys`: what it is for, its help, and
 * its exit codes.
 *
 * `buildCommand` declares the command inside a function. So tests can
 * build it afresh and read its help. `index.ts` attaches the scan.
 *
 * @module
 */
import { Command } from "commander";

/** Exit codes. */
export const EXIT = {
  /** No file holds a Solana keypair or a seed phrase. */
  ok: 0,
  /** Bad arguments. */
  usage: 1,
  /** A file holds a keypair or a seed phrase; each one is named. */
  found: 2,
} as const;

/** Text shown after the generated help. */
const HELP_AFTER = `
Reads every file git tracks or would track, less those it ignores, and
names each Solana keypair written in one: as a JSON array of its 64
bytes, as Solana's CLI writes a keypair file, or as its base58 string,
as a wallet exports one. A candidate counts only when its last 32 bytes
are the public key its first 32 make, so a signature or an address is
passed over. secretlint's preset has no rule for either form. A keypair
is named by its address, never shown.

It names each seed phrase too: 12 or 24 words in a row from BIP-39's
English list whose checksum holds, apart by spaces, numbers or a list's
quotes and commas. A phrase is named by its line and its number of
words, never shown.

A key or phrase found is exposed to anyone with the repository: remove
it, and move what its wallet holds to a new key.

Run it through npm, alone or as part of npm run check:
  npm run audit:keys

Exit codes: 0 none found, 1 bad arguments, 2 a keypair or a seed phrase
found.`;

/**
 * Declares the command. It takes no arguments.
 *
 * @returns A fresh command.
 */
export function buildCommand(): Command {
  return new Command("audit-keys")
    .description(
      "Name each Solana keypair and seed phrase written in the repository.",
    )
    .addHelpText("after", HELP_AFTER);
}
