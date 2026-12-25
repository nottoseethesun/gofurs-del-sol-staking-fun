/**
 * Tests of the scan for Solana keypairs written in the repository
 * (`scripts/solana-key-scan/`, `npm run audit:keys`). A keypair is told
 * from any other 64 bytes by its public half. It is found in a file's
 * text as a byte array or as a base58 string, and named by its line and
 * its address alone. A signature, an address and a list of another
 * length are passed over. The tests also cover the command's help and
 * exit codes. The seed phrases have tests of their own
 * (`solana-seed-scan.test.ts`).
 *
 * No key is written in this file, which the scan reads too. Each
 * keypair is made as a test runs, from fixed bytes that are no one's
 * key, by Solana's own library.
 *
 * @module
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  createKeyPairFromPrivateKeyBytes,
  getAddressFromPublicKey,
  getBase58Decoder,
  getBase58Encoder,
  signBytes,
  verifySignature,
} from "@solana/kit";
import { EXIT, buildCommand } from "../scripts/solana-key-scan/cli.ts";
import {
  HALF_BYTES,
  KEYPAIR_BYTES,
  isKeypair,
  publicKeyOf,
} from "../scripts/solana-key-scan/keypair.ts";
import { findKeypairs, lineAt } from "../scripts/solana-key-scan/scan.ts";
import { onOneLine, runCommand } from "./helpers/scripts-command.ts";
import { npmScripts } from "./helpers/scripts-repository.ts";

/** A keypair made for a test. */
interface TestKeypair {
  /** Its seed, the first 32 of its bytes. */
  readonly seed: Uint8Array;
  /** Its 64 bytes: the seed, then the public key. */
  readonly bytes: Uint8Array;
  /** Its address, the public key in base58. */
  readonly address: string;
  /** Its 64 bytes in base58, as a wallet exports a key. */
  readonly secret: string;
  /** Signs with it. */
  readonly privateKey: CryptoKey;
}

/** What a test signs. */
const MESSAGE = new Uint8Array([1, 2, 3]);

/**
 * Fixed bytes for a test, each worked out from its place.
 *
 * @param length - How many.
 * @param n - Which of the fixed runs of bytes.
 * @returns The bytes, the same every time.
 */
function fixedBytes(length: number, n: number): Uint8Array {
  return Uint8Array.from(
    { length },
    (_, index) => (index * 7 + n * 31 + 3) % 256,
  );
}

/**
 * Makes a Solana keypair from fixed bytes, as Solana's CLI keeps one:
 * the seed, then its public key. Solana's own library derives the
 * public key, so the scan's own derivation is checked against another.
 *
 * @param n - Which of the fixed keypairs.
 * @returns The keypair.
 */
async function keypairOf(n: number): Promise<TestKeypair> {
  const seed = fixedBytes(32, n);
  const keys = await createKeyPairFromPrivateKeyBytes(seed);
  const address = await getAddressFromPublicKey(keys.publicKey);
  const bytes = new Uint8Array([
    ...seed,
    ...getBase58Encoder().encode(address),
  ]);
  return {
    seed,
    bytes,
    address,
    secret: getBase58Decoder().decode(bytes),
    privateKey: keys.privateKey,
  };
}

/**
 * Writes bytes as a list of numbers.
 *
 * @param bytes - The bytes.
 * @param between - What stands between two numbers.
 * @returns The list, in its brackets.
 */
function listed(bytes: Iterable<number>, between = ","): string {
  return `[${[...bytes].join(between)}]`;
}

describe("a Solana keypair", () => {
  test("is 64 bytes: a seed of 32, then a public key of 32", () => {
    assert.equal(HALF_BYTES, 32);
    assert.equal(KEYPAIR_BYTES, 64);
  });

  test("has the public key Solana's own library derives from its seed", async () => {
    for (const n of [1, 2, 3]) {
      const { seed, bytes } = await keypairOf(n);
      const derived = publicKeyOf(seed);
      assert.equal(derived.length, 32);
      assert.deepEqual([...derived], [...bytes.subarray(32)]);
    }
  });

  test("has the public key that a signature made with its seed verifies under", async () => {
    const one = await keypairOf(1);
    const other = await keypairOf(2);
    const signature = await signBytes(one.privateKey, MESSAGE);
    const verifier = (seed: Uint8Array): Promise<CryptoKey> =>
      crypto.subtle.importKey(
        "raw",
        new Uint8Array(publicKeyOf(seed)),
        "Ed25519",
        true,
        ["verify"],
      );
    assert.equal(
      await verifySignature(await verifier(one.seed), signature, MESSAGE),
      true,
    );
    assert.equal(
      await verifySignature(await verifier(other.seed), signature, MESSAGE),
      false,
    );
  });

  test("is told by its last 32 bytes being the public key of its first 32", async () => {
    for (const n of [1, 2, 3, 4]) {
      assert.equal(isKeypair((await keypairOf(n)).bytes), true);
    }
  });

  test("is not 64 bytes with one bit changed, in either half", async () => {
    const { bytes } = await keypairOf(1);
    for (const at of [0, 31, 32, 63]) {
      const changed = Uint8Array.from(bytes);
      changed[at] = (changed[at] ?? 0) ^ 1;
      assert.equal(isKeypair(changed), false, `byte ${at}`);
    }
  });

  test("is not a signature, an address twice over, a seed twice over, or 64 other bytes", async () => {
    const { seed, bytes, privateKey } = await keypairOf(1);
    const signature = await signBytes(privateKey, MESSAGE);
    const publicKey = bytes.subarray(32);
    assert.equal(signature.length, 64);
    assert.equal(isKeypair(new Uint8Array(signature)), false);
    assert.equal(
      isKeypair(new Uint8Array([...publicKey, ...publicKey])),
      false,
    );
    assert.equal(isKeypair(new Uint8Array([...seed, ...seed])), false);
    assert.equal(isKeypair(new Uint8Array([...publicKey, ...seed])), false);
    assert.equal(isKeypair(fixedBytes(64, 9)), false);
    assert.equal(isKeypair(new Uint8Array(64)), false);
  });

  test("is not bytes of another length", async () => {
    const { seed, bytes } = await keypairOf(1);
    assert.equal(isKeypair(bytes.subarray(0, 63)), false);
    assert.equal(isKeypair(new Uint8Array([...bytes, 0])), false);
    assert.equal(isKeypair(seed), false);
    assert.equal(isKeypair(new Uint8Array(0)), false);
  });
});

describe("the line of a place in a text", () => {
  test("counts from 1, and a line break belongs to the line it ends", () => {
    const text = "ab\ncd\nef";
    assert.equal(lineAt(text, 0), 1);
    assert.equal(lineAt(text, 2), 1);
    assert.equal(lineAt(text, 3), 2);
    assert.equal(lineAt(text, 5), 2);
    assert.equal(lineAt(text, 6), 3);
    assert.equal(lineAt(text, 7), 3);
  });

  test("counts an empty line, and reads Windows line breaks", () => {
    assert.equal(lineAt("\n\nx", 2), 3);
    assert.equal(lineAt("a\r\nb\r\nc", 3), 2);
    assert.equal(lineAt("a\r\nb\r\nc", 6), 3);
  });

  test("is 1 in a text of one line, and in an empty text", () => {
    assert.equal(lineAt("no line break", 5), 1);
    assert.equal(lineAt("", 0), 1);
  });
});

describe("a keypair written as a byte array", () => {
  test("is found in a keypair file as Solana's CLI writes one", async () => {
    const { bytes, address } = await keypairOf(1);
    assert.deepEqual(findKeypairs(listed(bytes)), [
      { line: 1, form: "byte array", address },
    ]);
  });

  test("is found in a JSON file, by its line and its address", async () => {
    const { bytes, address } = await keypairOf(2);
    const text = `{\n  "note": "a file",\n  "key": ${listed(bytes, ", ")}\n}\n`;
    assert.deepEqual(findKeypairs(text), [
      { line: 3, form: "byte array", address },
    ]);
  });

  test("is found spread over lines, a number to a line, by the line it opens on", async () => {
    const { bytes, address } = await keypairOf(3);
    const text = `// a key\nconst key = [\n${[...bytes].join(",\n")}\n];\n`;
    assert.deepEqual(findKeypairs(text), [
      { line: 2, form: "byte array", address },
    ]);
  });

  test("is found with spaces, tabs and line breaks about its numbers and commas", async () => {
    const { bytes, address } = await keypairOf(1);
    const text = `[ \t${[...bytes].join(" ,\r\n\t ")}\n ]`;
    assert.deepEqual(findKeypairs(text), [
      { line: 1, form: "byte array", address },
    ]);
  });

  test("is found inside another list", async () => {
    const { bytes, address } = await keypairOf(2);
    const text = `{ "keys": [\n  ${listed(bytes)}\n] }`;
    assert.deepEqual(findKeypairs(text), [
      { line: 2, form: "byte array", address },
    ]);
  });

  test("is found as this project's formatter writes one in TypeScript, a comma after its last number", async () => {
    const { bytes, address } = await keypairOf(3);
    const rows = [0, 16, 32, 48].map(
      (from) => `  ${[...bytes.subarray(from, from + 16)].join(", ")},`,
    );
    const text = `const key = new Uint8Array([\n${rows.join("\n")}\n]);\n`;
    assert.deepEqual(findKeypairs(text), [
      { line: 1, form: "byte array", address },
    ]);
  });

  test("is passed over when the 64 numbers are no keypair: a signature, an address twice over", async () => {
    const { bytes, privateKey } = await keypairOf(1);
    const signature = await signBytes(privateKey, MESSAGE);
    const publicKey = bytes.subarray(32);
    const text = [
      listed(signature),
      listed([...publicKey, ...publicKey]),
      listed(fixedBytes(64, 9)),
    ].join("\n");
    assert.deepEqual(findKeypairs(text), []);
  });

  test("is passed over when the list is one number short, or one long", async () => {
    const { bytes } = await keypairOf(1);
    assert.deepEqual(findKeypairs(listed(bytes.subarray(0, 63))), []);
    assert.deepEqual(findKeypairs(listed([...bytes, 1])), []);
    assert.deepEqual(findKeypairs(listed([1, ...bytes])), []);
  });

  test("is passed over when one of the numbers is no byte", async () => {
    const { bytes } = await keypairOf(1);
    const rest = [...bytes.subarray(1)].join(",");
    for (const first of [
      "256",
      "1000",
      "-1",
      "1.5",
      "0x1f",
      "one",
      '"1"',
      "",
    ]) {
      assert.deepEqual(findKeypairs(`[${first},${rest}]`), [], first);
    }
  });

  test("is passed over when the list never closes", async () => {
    const { bytes } = await keypairOf(1);
    assert.deepEqual(findKeypairs(`[${[...bytes].join(",")}`), []);
    assert.deepEqual(findKeypairs(`[${[...bytes].join(",")})`), []);
    assert.deepEqual(findKeypairs("[1, 2, 3"), []);
    assert.deepEqual(findKeypairs("[] [ ] ["), []);
  });
});

describe("a keypair written as a base58 string", () => {
  test("is found as a wallet exports one, by its line and its address", async () => {
    const { secret, address } = await keypairOf(1);
    assert.deepEqual(findKeypairs(`// pasted\nconst key = "${secret}";\n`), [
      { line: 2, form: "base58 string", address },
    ]);
  });

  test("is found alone in a file, and between marks that are no base58", async () => {
    for (const n of [2, 3, 4]) {
      const { secret, address } = await keypairOf(n);
      const found = [{ line: 1, form: "base58 string", address }];
      assert.deepEqual(findKeypairs(secret), found);
      assert.deepEqual(findKeypairs(`KEY=${secret}`), found);
      assert.deepEqual(findKeypairs(`<${secret}>;`), found);
    }
  });

  test("is never shown: what is found holds the address, not the key", async () => {
    const { seed, bytes, secret, address } = await keypairOf(1);
    const found = findKeypairs(`${secret}\n${listed(bytes)}`);
    const shown = JSON.stringify(found);
    assert.equal(found.length, 2);
    assert.equal(shown.includes(address), true);
    assert.equal(shown.includes(secret), false);
    assert.equal(shown.includes(getBase58Decoder().decode(seed)), false);
    assert.equal(shown.includes([...seed].join(",")), false);
  });

  test("is passed over when the string is a signature", async () => {
    const { privateKey } = await keypairOf(1);
    const signature = getBase58Decoder().decode(
      await signBytes(privateKey, MESSAGE),
    );
    assert.ok(signature.length >= 86 && signature.length <= 88);
    assert.deepEqual(findKeypairs(`signature= ${signature}`), []);
  });

  test("is passed over when the string is cut short, or runs on into more letters", async () => {
    const { secret, address } = await keypairOf(1);
    assert.deepEqual(findKeypairs(secret.slice(0, 80)), []);
    assert.deepEqual(findKeypairs(secret.slice(0, -1)), []);
    assert.deepEqual(findKeypairs(`${secret}abcd`), []);
    assert.deepEqual(findKeypairs(`abcd${secret}`), []);
    assert.deepEqual(findKeypairs(address), []);
    assert.deepEqual(findKeypairs(`${address}${address}`), []);
  });

  test("is passed over when the string is as long as a key, and is not 64 bytes", () => {
    assert.deepEqual(findKeypairs("1".repeat(86)), []);
    assert.deepEqual(findKeypairs("z".repeat(88)), []);
  });
});

describe("the keypairs of a file", () => {
  test("are each named, in the order of their lines, whatever their forms", async () => {
    const [one, two, three] = [
      await keypairOf(1),
      await keypairOf(2),
      await keypairOf(3),
    ];
    const text = [
      "# keys",
      `first: ${one.secret}`,
      "",
      "second:",
      listed(two.bytes),
      "",
      `third: ${three.secret}`,
    ].join("\n");
    assert.deepEqual(findKeypairs(text), [
      { line: 2, form: "base58 string", address: one.address },
      { line: 5, form: "byte array", address: two.address },
      { line: 7, form: "base58 string", address: three.address },
    ]);
  });

  test("are named once for each place a key is written", async () => {
    const { bytes, secret, address } = await keypairOf(4);
    const text = `${listed(bytes)}\n${secret}\n${listed(bytes)}\n`;
    assert.deepEqual(findKeypairs(text), [
      { line: 1, form: "byte array", address },
      { line: 2, form: "base58 string", address },
      { line: 3, form: "byte array", address },
    ]);
  });

  test("are none in prose, in code, in a list of numbers, or in an empty file", () => {
    for (const text of [
      "",
      "The app never takes, holds or stores a private key or a seed phrase.",
      "const sizes: ReadonlyArray<number> = [24, 12];\nexport { sizes };\n",
      listed(Array.from({ length: 200 }, (_, index) => index % 256)),
    ]) {
      assert.deepEqual(findKeypairs(text), []);
    }
  });
});

describe("the command of npm run audit:keys", () => {
  test("has an exit code for none found, for bad arguments, and for a key or phrase found", () => {
    assert.deepEqual(EXIT, { ok: 0, usage: 1, found: 2 });
  });

  test("its help names both forms of a key, seed phrases, what to do, and its exit codes", async () => {
    const run = await runCommand(buildCommand(), ["--help"]);
    assert.equal(run.exitCode, 0);
    assert.equal(run.stderr, "");
    const help = onOneLine(run.stdout);
    for (const phrase of [
      "Usage: audit-keys [options]",
      "Name each Solana keypair and seed phrase written in the repository.",
      "Reads every file git tracks or would track, less those it ignores",
      "as a JSON array of its 64 bytes, as Solana's CLI writes a keypair file, or as its base58 string, as a wallet exports one.",
      "A candidate counts only when its last 32 bytes are the public key its first 32 make, so a signature or an address is passed over.",
      "A keypair is named by its address, never shown.",
      "12 or 24 words in a row from BIP-39's English list whose checksum holds, apart by spaces, numbers or a list's quotes and commas.",
      "A phrase is named by its line and its number of words, never shown.",
      "remove it, and move what its wallet holds to a new key.",
      "npm run audit:keys",
      "Exit codes: 0 none found, 1 bad arguments, 2 a keypair or a seed phrase found.",
    ]) {
      assert.ok(help.includes(phrase), `the help says: ${phrase}`);
    }
  });

  test("takes no option and no argument of its own", async () => {
    for (const args of [["--fix"], ["tests"]]) {
      let scanned = 0;
      const command = buildCommand().action(() => {
        scanned += 1;
      });
      const run = await runCommand(command, args);
      assert.equal(run.exitCode, EXIT.usage, args.join(" "));
      assert.equal(scanned, 0);
      assert.match(run.stderr, /^error: /);
    }
  });

  test("is run by the gate, among its audits", () => {
    const scripts = npmScripts();
    assert.equal(scripts["audit:keys"], "tsx scripts/solana-key-scan/index.ts");
    assert.ok((scripts.audit ?? "").split(" ").includes("audit:keys"));
    assert.ok((scripts["check:ci"] ?? "").split(" ").includes("audit"));
  });
});
