/**
 * The ESLint rule `gofurs-del-sol/no-secret-logging`, which the security pass
 * runs (`npm run audit:security`). No log call is handed a value whose
 * name says it holds a secret. A log is kept, copied and read. It is LP
 * Ranger's rule of that name. Its log calls and its secret names are
 * this project's.
 *
 * A log call is a call to `console`, or to anything named `log`. So
 * `log(…)`, `deps.log(…)` and `io.log(…)` each count. So does a call at
 * one of the levels of a log (`lib/log/log.ts`), such as
 * `deps.log.warn(…)`, and one of the page's own log
 * (`lib/ui/page-log.ts`), such as `pageLog.info(…)`. A call to
 * `writeLine`, which a tool logs through (`lib/log/log-line.ts`),
 * counts too.
 *
 * A value is read by its name: an identifier's, or a member's last
 * property. The rule follows a value through the code that passes it
 * on. That is a template literal, a `+`, a `??`, a `?:` and a call's
 * arguments. It is also an array, an object's values and a cast. A
 * string written in the code is no secret.
 *
 * A bare name in capitals is a constant written in the code. A log
 * cannot leak what the code already shows. `npm run audit:secrets`,
 * `npm run audit:keys` and the `no-secrets` rule read the code. So such
 * a name passes, as `TEST_WALLET_PASSWORD` does: it holds a flag's
 * name. A member's property in capitals still counts:
 * `process.env.WALLET_PASSWORD` is read as the program runs.
 *
 * The rule reads names alone. It cannot tell that a value named `key`
 * is a private key. So it catches the slip, never the intent.
 *
 * @module
 */
import type { Rule } from "eslint";
import {
  nodesIn,
  propertyName,
  textIn,
  type SyntaxNode,
} from "./syntax-nodes.ts";

/**
 * The names of values that are secrets, in any letter case.
 *
 * `token` counts only as a name's last word, as in `sessionToken`. A
 * Solana token's names, such as `tokenAccount`, are public. So is what
 * is kept about a secret token, such as `tokenHash`.
 */
const SECRET_NAME =
  /password|passphrase|secret|mnemonic|seed|private.?key|signing.?key|api.?key|keypair|tokens?$/i;

/** A name in capitals: a constant written in the code. */
const CONSTANT_NAME = /^[A-Z][A-Z0-9_]*$/;

/** What a log call is named, besides a call to `console`. */
const LOG_CALLS: ReadonlySet<string> = new Set(["log", "writeLine"]);

/** What a log with levels is named. */
const LOGS: ReadonlySet<string> = new Set(["log", "pageLog"]);

/** The levels of such a log, each a call of its own. */
const LEVELS: ReadonlySet<string> = new Set([
  "info",
  "warn",
  "error",
  "verbose",
]);

/** For each kind of node that passes a value on, the fields holding it. */
const PASSES_ON: ReadonlyMap<string, ReadonlyArray<string>> = new Map<
  string,
  ReadonlyArray<string>
>([
  ["TemplateLiteral", ["expressions"]],
  ["BinaryExpression", ["left", "right"]],
  ["LogicalExpression", ["left", "right"]],
  ["ConditionalExpression", ["consequent", "alternate"]],
  ["CallExpression", ["arguments"]],
  ["NewExpression", ["arguments"]],
  ["ArrayExpression", ["elements"]],
  ["ObjectExpression", ["properties"]],
  ["Property", ["value"]],
  ["SpreadElement", ["argument"]],
  ["AwaitExpression", ["argument"]],
  ["ChainExpression", ["expression"]],
  ["TSAsExpression", ["expression"]],
  ["TSNonNullExpression", ["expression"]],
  ["TSSatisfiesExpression", ["expression"]],
  ["TSTypeAssertion", ["expression"]],
]);

/**
 * Tells whether a call is a log call.
 *
 * @param callee - What the call calls.
 * @returns Whether its arguments reach a log.
 */
function isLogCall(callee: SyntaxNode): boolean {
  if (callee.type === "Identifier") {
    return LOG_CALLS.has(textIn(callee, "name") ?? "");
  }
  if (callee.type !== "MemberExpression") {
    return false;
  }
  const [object] = nodesIn(callee, "object");
  const called = propertyName(callee) ?? "";
  if (object?.type === "Identifier") {
    const owner = textIn(object, "name") ?? "";
    /*- `Math.log` is arithmetic. */
    return (
      owner === "console" ||
      (called === "log" && owner !== "Math") ||
      (LEVELS.has(called) && LOGS.has(owner))
    );
  }
  const owner =
    object?.type === "MemberExpression" ? (propertyName(object) ?? "") : "";
  return called === "log" || (LEVELS.has(called) && LOGS.has(owner));
}

/**
 * Finds a secret's name in what a log call is handed.
 *
 * @param node - An argument, or a part of one.
 * @returns The first name that says it holds a secret, or `null`.
 */
function secretNameIn(node: SyntaxNode): string | null {
  if (node.type === "Identifier") {
    const name = textIn(node, "name") ?? "";
    return SECRET_NAME.test(name) && !CONSTANT_NAME.test(name) ? name : null;
  }
  if (node.type === "MemberExpression") {
    const name = propertyName(node) ?? "";
    return SECRET_NAME.test(name) ? name : null;
  }
  const fields = PASSES_ON.get(node.type) ?? [];
  for (const part of fields.flatMap((field) => nodesIn(node, field))) {
    const name = secretNameIn(part);
    if (name !== null) {
      return name;
    }
  }
  return null;
}

/** The rule: no log call is handed a value named as a secret. */
export const noSecretLogging: Rule.RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description: "Disallow handing a log call a value named as a secret",
    },
    schema: [],
    messages: {
      secret:
        'Do not log "{{name}}": its name says it holds a secret, and a log is kept, copied and read.',
    },
  },
  create(context) {
    return {
      CallExpression(node) {
        if (!isLogCall(node.callee)) {
          return;
        }
        for (const argument of node.arguments) {
          const name = secretNameIn(argument);
          if (name !== null) {
            context.report({
              node: argument,
              messageId: "secret",
              data: { name },
            });
          }
        }
      },
    };
  },
};
