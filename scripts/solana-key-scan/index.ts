/**
 * Entry point for `npm run audit:keys`, part of `npm run check`. It
 * fails when a file of the repository holds a Solana keypair
 * (`scan.ts`). It also fails when one holds a seed phrase (`seed.ts`).
 * It reads the files git tracks or would track, through
 * `lib/storage/repository-files.ts`. It passes over a binary file, one
 * whose start holds a zero byte. The help and the exit codes are in
 * `cli.ts`.
 *
 * secretlint, `npm run audit:secrets`, catches service tokens and PEM
 * keys. It catches no Solana keypair in either form: a byte array or a
 * base58 string. ESLint's `no-secrets` rule, in
 * `npm run audit:security`, catches a keypair's base58 string in
 * TypeScript alone. This command catches both forms, and a seed phrase
 * (`seed.ts`), in any text file (`docs/claude/CLAUDE-SECURITY.md`,
 * "Private key exposure").
 *
 * @module
 */
import { fileURLToPath } from "node:url";
import { writeLine } from "../../lib/log/log-line.ts";
import { repositoryFiles } from "../../lib/storage/repository-files.ts";
import { EXIT, buildCommand } from "./cli.ts";
import { findKeypairs } from "./scan.ts";
import { findSeedPhrases } from "./seed.ts";

/** The repository's root directory. */
const ROOT = fileURLToPath(new URL("../../", import.meta.url));

/**
 * How much of a file's start is read for a zero byte. A zero byte there
 * marks the file binary.
 */
const BINARY_PROBE_BYTES = 8000;

/**
 * Scans every text file of the repository, naming each keypair and seed
 * phrase found.
 *
 * @returns An {@link EXIT} code.
 */
function scan(): number {
  const repository = repositoryFiles(ROOT);
  const files = repository.list();
  const decoder = new TextDecoder();
  let found = 0;
  for (const file of files) {
    const bytes = repository.read(file);
    if (bytes.subarray(0, BINARY_PROBE_BYTES).includes(0)) {
      continue;
    }
    const text = decoder.decode(bytes);
    for (const keypair of findKeypairs(text)) {
      found += 1;
      writeLine(
        `[keys] ${file}:${keypair.line}: a Solana keypair, as a ` +
          `${keypair.form}, address= ${keypair.address}. Remove it: the ` +
          "key is exposed to anyone with the repository, so move what its " +
          "address holds to a new one.",
      );
    }
    for (const phrase of findSeedPhrases(text)) {
      found += 1;
      writeLine(
        `[keys] ${file}:${phrase.line}: a seed phrase of ${phrase.words} ` +
          "words. Remove it: the wallet it makes is exposed to anyone with " +
          "the repository, so move what it holds to a new one.",
      );
    }
  }
  writeLine(
    `[keys] ${files.length} files; ` +
      (found === 0
        ? "no Solana keypair or seed phrase in any"
        : `${found} keypairs and seed phrases`),
  );
  return found === 0 ? EXIT.ok : EXIT.found;
}

await buildCommand()
  .action(() => {
    process.exitCode = scan();
  })
  .parseAsync(process.argv);
