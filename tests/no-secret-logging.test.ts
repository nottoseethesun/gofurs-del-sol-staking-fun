/**
 * Tests of the security lint pass's own rule,
 * `gofurs-del-sol/no-secret-logging`
 * (`scripts/eslint-rules/no-secret-logging.ts`): no log call is handed
 * a value whose name says it holds a secret. ESLint's own `RuleTester`
 * runs the rule alone over lines of TypeScript. Each test gives lines
 * the rule passes, and lines it refuses with the name each report
 * carries. That the security pass turns the rule on is tested in
 * `lint-config.test.ts`.
 *
 * @module
 */
import { describe, test } from "node:test";
import { noSecretLogging } from "../scripts/eslint-rules/no-secret-logging.ts";
import {
  holdReports,
  holdRule,
  type NamingRule,
} from "./helpers/scripts-rule-tester.ts";

/** The rule, as the security pass names it. */
const RULE: NamingRule = {
  name: "gofurs-del-sol/no-secret-logging",
  rule: noSecretLogging,
  messageId: "secret",
};

/**
 * Writes the lines that log each name, each refused by that name.
 *
 * @param names - The names.
 * @returns Each line, with the one name its report carries.
 */
function logged(
  names: ReadonlyArray<string>,
): Record<string, ReadonlyArray<string>> {
  return Object.fromEntries(names.map((name) => [`log(${name});`, [name]]));
}

describe("gofurs-del-sol/no-secret-logging", () => {
  test("refuses a value named as a secret in each kind of log call", () => {
    const calls = [
      "log(password)",
      "deps.log(password)",
      "io.log(password)",
      "this.log(password)",
      "page.deps.log(password)",
      'deps["log"](password)',
      "deps?.log(password)",
      "deps.log?.(password)",
      "console.log(password)",
      "console.error(password)",
      "console.debug(password)",
      "console.table(password)",
      'console["warn"](password)',
      "writeLine(password)",
      "log.info(password)",
      "log.warn(password)",
      "log.error(password)",
      "log.verbose(password)",
      'log["info"](password)',
      "deps.log.info(password)",
      "deps?.log.warn(password)",
      "deps.log?.error(password)",
      "this.log.verbose(password)",
      "app.logs.log.error(line, password)",
      "pageLog.info(scope, password)",
    ];
    holdRule(RULE, {
      passes: [
        "log(address);",
        "deps.log(address);",
        "console.error(address);",
        "writeLine(line);",
        "log.info(address);",
        "deps.log.error(line, error);",
        "pageLog.warn(scope, line);",
      ],
      refuses: Object.fromEntries(
        calls.map((call) => [`${call};`, ["password"]]),
      ),
    });
  });

  test("names each kind of secret", () => {
    holdRule(RULE, {
      passes: [
        "log(key);",
        "log(publicKey);",
        "log(address);",
        "log(signature);",
        "log(lockUpSeconds);",
      ],
      refuses: logged([
        "password",
        "walletPassword",
        "passwordAgain",
        "passphrase",
        "secret",
        "secretBytes",
        "clientSecret",
        "mnemonic",
        "seed",
        "seedPhrase",
        "privateKey",
        "private_key",
        "signingKey",
        "signing_key",
        "apiKey",
        "api_key",
        "keypair",
        "keyPair",
        "feePayerKeypair",
        "token",
        "sessionToken",
        "tokens",
        "Password",
      ]),
    });
  });

  test("follows a secret through the code that passes it on", () => {
    const passedOn = [
      "`[wallet] typed ${password}`",
      '"typed " + password',
      'password ?? "none"',
      'shown ? password : "hidden"',
      'shown ? "hidden" : password',
      "String(password)",
      "JSON.stringify({ password })",
      "{ note: password }",
      "[address, password]",
      "[, password]",
      "{ ...{ password } }",
      "new Error(password)",
      "password as string",
      "password satisfies string",
      "<string>password",
      "await password",
    ];
    holdRule(RULE, {
      passes: [
        'log(password ? "set" : "not set");',
        'log({ password: "hidden" });',
        'log("typed " + address);',
        "log(String(count));",
      ],
      refuses: {
        ...Object.fromEntries(
          passedOn.map((argument) => [
            `async function f() { log(${argument}); }`,
            ["password"],
          ]),
        ),
        "log(...secrets);": ["secrets"],
      },
    });
  });

  test("reads a member by the property it ends in", () => {
    holdRule(RULE, {
      passes: [
        "log(`${password.length} characters`);",
        "log(row[password]);",
        "log(secrets.count);",
        "log(wallet.address);",
      ],
      refuses: {
        "log(wallet.password);": ["password"],
        "log(wallet?.password);": ["password"],
        'log(wallet["password"]);': ["password"],
        "log(this.#password);": ["password"],
        "log(account.session.token);": ["token"],
      },
    });
  });

  test("passes a bare name in capitals, a constant written in the code", () => {
    holdRule(RULE, {
      passes: [
        "log(`[wallet] ${TEST_WALLET_PASSWORD} is set`);",
        "log(TOKEN_HASH);",
        "log(SEED);",
        "log(API_KEY);",
      ],
      refuses: {},
    });
  });

  test("counts a property in capitals, which is read as the program runs", () => {
    holdRule(RULE, {
      passes: ["log(process.env.HOME);"],
      refuses: {
        "log(process.env.WALLET_PASSWORD);": ["WALLET_PASSWORD"],
        "log(env.API_KEY);": ["API_KEY"],
      },
    });
  });

  test("takes token for a secret only as a name's last word", () => {
    holdRule(RULE, {
      passes: [
        "log(tokenHash);",
        "log(tokenAccount);",
        "log(appTokenFile);",
        "log(tokensStaked);",
        "log(pool.tokenMint);",
      ],
      refuses: {
        "log(csrfToken);": ["csrfToken"],
        "log(session.tokens);": ["tokens"],
      },
    });
  });

  test("passes what names no secret", () => {
    holdRule(RULE, {
      passes: [
        'log("the password is wrong");',
        "log(`[wallet] unlocked ${address}`);",
        "log(linkMinutes);",
        "log(account.username);",
        "log(error.message);",
        "log();",
      ],
      refuses: {},
    });
  });

  test("passes a call that is no log call", () => {
    holdRule(RULE, {
      passes: [
        "send(password);",
        "hash.update(password);",
        "Math.log(secret);",
        "logger(password);",
        "logs(password);",
        "deps.logs(password);",
        "deps[name](password);",
        "getLog()(password);",
        "log.length(password);",
        "form.error(password);",
        "deps.form.warn(password);",
      ],
      refuses: {},
    });
  });

  test("reports each argument that names a secret, once, with why and where", () => {
    const message = (name: string): string =>
      `Do not log "${name}": its name says it holds a secret, and a log ` +
      "is kept, copied and read.";
    holdReports(RULE, "log(password, address, token);", [
      { message: message("password"), line: 1, column: 5 },
      { message: message("token"), line: 1, column: 24 },
    ]);
    holdReports(RULE, "log(`${password} and ${token}`);", [
      { message: message("password"), line: 1, column: 5 },
    ]);
    holdReports(RULE, 'writeLine(\n  "[wallet] " + wallet.seed,\n);', [
      { message: message("seed"), line: 2, column: 3 },
    ]);
  });
});
