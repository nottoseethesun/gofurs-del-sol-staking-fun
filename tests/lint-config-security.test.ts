/**
 * Tests of what ESLint's security pass refuses, through its own
 * configuration (`eslint-security.config.ts`, `npm run audit:security`):
 * a secret handed to a log, a key written in a string, a path or a
 * pattern held in a variable, and code that runs a string. The pass
 * reports each as a warning, and the gate counts a warning as a
 * failure. Each test lints a few lines as if they were a file at a
 * path.
 *
 * A few modules are exempt from one rule each. The tests hold each to
 * every other rule, to a file that is there, and to its row in the
 * table of docs/claude/CLAUDE-SECURITY.md.
 *
 * No key is written in this file. The one a test lints is made as the
 * test runs, from fixed bytes that are no one's key.
 *
 * @module
 */
import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  createKeyPairFromPrivateKeyBytes,
  getAddressFromPublicKey,
  getBase58Decoder,
  getBase58Encoder,
} from "@solana/kit";
import type { ESLint } from "eslint";
import securityConfig from "../eslint-security.config.ts";
import { passOf, reportsOf, rulesBroken } from "./helpers/scripts-lint.ts";
import {
  repositoryList,
  repositoryText,
} from "./helpers/scripts-repository.ts";

/** A file of the app's own code, exempt from no rule. */
const LIB_FILE = "lib/sample.ts";

/** A file of each kind the pass lints. */
const EVERY_KIND: ReadonlyArray<string> = [
  LIB_FILE,
  "lib/ui/sample-ui.ts",
  "app/staking/ui/sample-ui.ts",
  "app/staking/server/sample.ts",
  "scripts/sample/index.ts",
  "tests/sample.test.ts",
];

/** The rule on a path held in a variable. */
const FS_RULE = "security/detect-non-literal-fs-filename";

/** The rule on a pattern held in a variable. */
const REGEXP_RULE = "security/detect-non-literal-regexp";

/** Code that breaks each rule a module can be exempt from, and no other. */
const BREAKS: Readonly<Record<string, string>> = {
  [FS_RULE]:
    'import { readFileSync } from "node:fs";\n' +
    'export const read = (path: string): string => readFileSync(path, "utf8");',
  [REGEXP_RULE]:
    "export const made = (text: string): RegExp => new RegExp(text);",
};

/** A module the pass exempts from a rule. */
interface Exemption {
  readonly file: string;
  readonly rule: string;
}

/**
 * Reads the exemptions the pass's configuration declares: each rule it
 * switches off for a file it names.
 *
 * @returns Each exemption, sorted.
 */
function exemptions(): Array<Exemption> {
  return securityConfig
    .flatMap((entry) => {
      const files = (entry.files ?? [])
        .flat()
        .filter((file) => !file.includes("*"));
      const off = Object.entries(entry.rules ?? {})
        .filter(([, level]) => level === "off" || level === 0)
        .map(([rule]) => rule);
      return files.flatMap((file) => off.map((rule) => ({ file, rule })));
    })
    .sort(byFileThenRule);
}

/**
 * Orders two exemptions, by file and then by rule.
 *
 * @param a - One exemption.
 * @param b - Another.
 * @returns A negative number when `a` comes first.
 */
function byFileThenRule(a: Exemption, b: Exemption): number {
  return a.file.localeCompare(b.file) || a.rule.localeCompare(b.rule);
}

/**
 * Reads the exemptions the security rules' document lists, in the table
 * under "Per-line exceptions": each row's files, and its rule.
 *
 * @returns Each exemption, sorted.
 */
function documented(): Array<Exemption> {
  const text = repositoryText("docs/claude/CLAUDE-SECURITY.md");
  const section = text.split("\n### Per-line exceptions\n")[1] ?? "";
  const table = section.split("\n### ")[0] ?? "";
  return table
    .split("\n")
    .filter((line) => line.startsWith("| `"))
    .flatMap((row) => {
      const cells = row.split("|").map((cell) => cell.trim());
      const files = [...(cells[1] ?? "").matchAll(/`([^`]+)`/g)];
      const rule = /`([^`]+)`/.exec(cells[3] ?? "")?.[1] ?? "";
      return files.map((found) => ({ file: found[1] ?? "", rule }));
    })
    .sort(byFileThenRule);
}

/**
 * Makes a Solana keypair's base58 string, as a wallet exports a key,
 * from fixed bytes. Solana's own library derives the public half.
 *
 * @returns The 64 bytes, in base58.
 */
async function exportedKey(): Promise<string> {
  const seed = Uint8Array.from(
    { length: 32 },
    (_, index) => (index * 7 + 34) % 256,
  );
  const { publicKey } = await createKeyPairFromPrivateKeyBytes(seed);
  const address = await getAddressFromPublicKey(publicKey);
  return getBase58Decoder().decode(
    new Uint8Array([...seed, ...getBase58Encoder().encode(address)]),
  );
}

describe("the security pass (eslint-security.config.ts)", () => {
  let pass: ESLint;
  before(() => {
    pass = passOf("eslint-security.config.ts");
  });

  test("refuses a secret handed to a log, in every kind of file", async () => {
    for (const [type, call] of [
      ["(line: string) => void", "log"],
      ["{ warn: (line: string) => void }", "log.warn"],
    ]) {
      const code =
        `export function tell(log: ${type}, password: string): void {\n` +
        `  ${call}(\`[wallet] typed \${password}\`);\n}`;
      for (const path of EVERY_KIND) {
        assert.deepEqual(
          await rulesBroken(pass, path, code),
          ["gofurs-del-sol/no-secret-logging"],
          `${path}, ${call}`,
        );
      }
    }
  });

  test("passes a log line that names no secret", async () => {
    const code =
      "export function tell(log: (line: string) => void, address: string): void {\n" +
      "  log(`[wallet] connected ${address}`);\n}";
    assert.deepEqual(await rulesBroken(pass, LIB_FILE, code), []);
  });

  test("reports as a warning, which the gate counts as a failure", async () => {
    const [report, ...rest] = await reportsOf(
      pass,
      LIB_FILE,
      BREAKS[FS_RULE] ?? "",
    );
    assert.deepEqual(rest, []);
    assert.equal(report?.rule, FS_RULE);
    assert.equal(report?.error, false);
  });

  test("refuses a key written in a string, in the app's code and in a test", async () => {
    const key = await exportedKey();
    assert.ok(key.length >= 86 && key.length <= 88);
    for (const path of EVERY_KIND) {
      assert.deepEqual(
        await rulesBroken(pass, path, `export const key = "${key}";`),
        ["no-secrets/no-secrets"],
        path,
      );
    }
  });

  test("passes a sentence, a path and a name written in a string", async () => {
    for (const text of [
      "The app never takes, holds or stores a private key or a seed phrase.",
      "config/defaults/token-logo.json",
      "gofurs-del-sol-staking-fun",
    ]) {
      assert.deepEqual(
        await rulesBroken(pass, LIB_FILE, `export const text = "${text}";`),
        [],
        text,
      );
    }
  });

  test("refuses a path held in a variable where a file is opened, in every kind of file", async () => {
    for (const path of EVERY_KIND) {
      assert.deepEqual(
        await rulesBroken(pass, path, BREAKS[FS_RULE] ?? ""),
        [FS_RULE],
        path,
      );
    }
  });

  test("passes a path written in the code", async () => {
    const code =
      'import { readFileSync } from "node:fs";\n' +
      'export const read = (): string => readFileSync("package.json", "utf8");';
    assert.deepEqual(await rulesBroken(pass, LIB_FILE, code), []);
  });

  test("refuses a pattern held in a variable, and one that can take too long", async () => {
    assert.deepEqual(
      await rulesBroken(pass, LIB_FILE, BREAKS[REGEXP_RULE] ?? ""),
      [REGEXP_RULE],
    );
    assert.deepEqual(
      await rulesBroken(pass, LIB_FILE, "export const slow = /(a+)+$/;"),
      ["security/detect-unsafe-regex"],
    );
    assert.deepEqual(
      await rulesBroken(pass, LIB_FILE, "export const quick = /^a+$/;"),
      [],
    );
  });

  test("refuses code that runs a string: eval, and a command held in a variable", async () => {
    assert.deepEqual(
      await rulesBroken(
        pass,
        LIB_FILE,
        "export const run = (code: string): unknown => eval(code);",
      ),
      ["security/detect-eval-with-expression"],
    );
    assert.deepEqual(
      await rulesBroken(
        pass,
        LIB_FILE,
        'import { exec } from "node:child_process";\n' +
          "export const run = (command: string): unknown => exec(command);",
      ),
      ["security/detect-child-process"],
    );
  });

  test("passes a program started by a name written in the code", async () => {
    const code =
      'import { spawnSync } from "node:child_process";\n' +
      'export const run = (): unknown => spawnSync("git", ["ls-files"]);';
    assert.deepEqual(await rulesBroken(pass, LIB_FILE, code), []);
  });

  test("refuses a buffer made the old way, and random bytes that are not secure", async () => {
    assert.deepEqual(
      await rulesBroken(
        pass,
        LIB_FILE,
        "export const made = (size: number): Buffer => new Buffer(size);",
      ),
      ["security/detect-new-buffer"],
    );
    assert.deepEqual(
      await rulesBroken(
        pass,
        LIB_FILE,
        'import crypto from "node:crypto";\n' +
          "export const made = (): Buffer => crypto.pseudoRandomBytes(8);",
      ),
      ["security/detect-pseudoRandomBytes"],
    );
  });

  test("refuses a comment that switches off a rule nothing broke, as an error", async () => {
    const directive = ["eslint", "disable", "next", "line"].join("-");
    const code = `// ${directive} security/detect-unsafe-regex\nexport const x = 1;`;
    const [report, ...rest] = await reportsOf(pass, LIB_FILE, code);
    assert.deepEqual(rest, []);
    assert.equal(report?.rule, null);
    assert.equal(report?.error, true);
    assert.match(report?.message ?? "", /^Unused eslint-disable directive/);
  });
});

describe("the modules the security pass exempts from a rule", () => {
  let pass: ESLint;
  before(() => {
    pass = passOf("eslint-security.config.ts");
  });

  test("are exempt from a rule on a path or a pattern held in a variable, and no other", () => {
    const found = exemptions();
    assert.ok(found.length > 0);
    for (const { file, rule } of found) {
      assert.ok(Object.hasOwn(BREAKS, rule), `${file} is exempt from ${rule}`);
    }
    assert.ok(
      found.some(
        ({ file, rule }) =>
          file === "lib/storage/repository-files.ts" && rule === FS_RULE,
      ),
    );
  });

  test("are each a file that is there", () => {
    const files = repositoryList();
    assert.deepEqual(
      exemptions().filter(({ file }) => !files.includes(file)),
      [],
    );
  });

  test("pass the one rule each is exempt from, and are held to the other", async () => {
    for (const { file, rule } of exemptions()) {
      for (const [broken, code] of Object.entries(BREAKS)) {
        assert.deepEqual(
          await rulesBroken(pass, file, code),
          broken === rule ? [] : [broken],
          `${file}, under ${broken}`,
        );
      }
    }
  });

  test("are held to the rule on a secret handed to a log", async () => {
    const code =
      "export function tell(log: (line: string) => void, seed: string): void {\n" +
      "  log(seed);\n}";
    for (const file of new Set(exemptions().map(({ file }) => file))) {
      assert.deepEqual(
        await rulesBroken(pass, file, code),
        ["gofurs-del-sol/no-secret-logging"],
        file,
      );
    }
  });

  test("leave the file beside each of them held to every rule", async () => {
    for (const { file, rule } of exemptions()) {
      const beside = file.replace(/[^/]+$/, "sample-beside.ts");
      assert.deepEqual(
        await rulesBroken(pass, beside, BREAKS[rule] ?? ""),
        [rule],
        beside,
      );
    }
  });

  test("are each listed in the security rules' table, with its rule, and the table lists no other", () => {
    assert.deepEqual(documented(), exemptions());
  });
});
